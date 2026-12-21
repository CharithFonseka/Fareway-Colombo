import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from 'react'

import type { ReactNode } from 'react'

import { ApiError, apiRequest, type ApiRequestOptions } from '../api/client'

import type {
    LoginResponse,
    StaffProfile,
    StaffSession,
} from './types'

const STORAGE_KEY = 'fareway.staff.session'

type AuthState =
    | { status: 'signed-out' }
    | { status: 'checking'; session: StaffSession }
    | { status: 'unavailable'; session: StaffSession }
    | {
        status: 'signed-in'
        session: StaffSession
        user: StaffProfile
    }

interface AuthContextValue {
    state: AuthState
    signIn: (
        username: string,
        password: string,
    ) => Promise<void>
    signOut: () => void
    retry: () => void
    refreshProfile: () => Promise<void>
    request: <T>(
        path: string,
        options?: Omit<ApiRequestOptions, 'accessToken'>,
    ) => Promise<T>
}

const AuthContext = createContext<AuthContextValue | null>(
    null,
)

function readSession(): StaffSession | null {
    try {
        const stored = sessionStorage.getItem(STORAGE_KEY)

        if (!stored) return null

        const session = JSON.parse(stored) as StaffSession

        if (
            typeof session.accessToken !== 'string' ||
            !Number.isFinite(session.expiresAt) ||
            session.expiresAt <= Date.now()
        ) {
            return null
        }

        return session
    } catch {
        return null
    }
}

function storeSession(session: StaffSession | null) {
    try {
        if (session) {
            sessionStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(session),
            )
        } else {
            sessionStorage.removeItem(STORAGE_KEY)
        }
    } catch {
        // The in-memory session remains usable when
        // browser storage is unavailable.
    }
}

function initialState(): AuthState {
    const session = readSession()

    return session
        ? { status: 'checking', session }
        : { status: 'signed-out' }
}

export function AuthProvider({
    children,
}: {
    children: ReactNode
}) {
    const [state, setState] =
        useState<AuthState>(initialState)

    const activeSession = useRef<StaffSession | null>(
        state.status === 'signed-out'
            ? null
            : state.session,
    )

    const loginAttempt = useRef(0)

    const endSession = useCallback(
        (expectedToken?: string) => {
            if (
                expectedToken &&
                activeSession.current?.accessToken !==
                expectedToken
            ) {
                return
            }

            loginAttempt.current += 1
            activeSession.current = null

            storeSession(null)
            setState({ status: 'signed-out' })
        },
        [],
    )

    const signIn = useCallback(
        async (username: string, password: string) => {
            const attempt = ++loginAttempt.current
            const startedAt = Date.now()

            const response = await apiRequest<LoginResponse>(
                '/auth/token',
                {
                    method: 'POST',
                    body: JSON.stringify({
                        username,
                        password,
                    }),
                },
            )

            if (
                typeof response.accessToken !== 'string' ||
                !Number.isFinite(response.expiresIn) ||
                response.expiresIn <= 0
            ) {
                throw new Error('Invalid authentication response')
            }

            const session: StaffSession = {
                accessToken: response.accessToken,
                expiresAt:
                    startedAt + response.expiresIn * 1000,
            }

            const user = await apiRequest<StaffProfile>(
                '/staff/me',
                {
                    accessToken: session.accessToken,
                },
            )

            if (attempt !== loginAttempt.current) {
                return
            }

            if (session.expiresAt <= Date.now()) {
                throw new ApiError(401, 'Session expired')
            }

            activeSession.current = session
            storeSession(session)

            setState({
                status: 'signed-in',
                session,
                user,
            })
        },
        [],
    )

    // Restore the session when the browser is refreshed.
    useEffect(() => {
        if (state.status !== 'checking') return

        const controller = new AbortController()
        const session = state.session

        apiRequest<StaffProfile>('/staff/me', {
            accessToken: session.accessToken,
            signal: controller.signal,
        })
            .then((user) => {
                if (
                    controller.signal.aborted ||
                    activeSession.current?.accessToken !==
                    session.accessToken
                ) {
                    return
                }

                setState({
                    status: 'signed-in',
                    session,
                    user,
                })
            })
            .catch((error: unknown) => {
                if (
                    controller.signal.aborted ||
                    activeSession.current?.accessToken !==
                    session.accessToken
                ) {
                    return
                }

                if (
                    error instanceof ApiError &&
                    [401, 403].includes(error.status)
                ) {
                    endSession(session.accessToken)
                } else {
                    setState({
                        status: 'unavailable',
                        session,
                    })
                }
            })

        return () => controller.abort()
    }, [state, endSession])

    // Automatically end expired sessions.
    useEffect(() => {
        if (state.status === 'signed-out') return

        const session = state.session

        const checkExpiry = () => {
            if (session.expiresAt <= Date.now()) {
                endSession(session.accessToken)
            }
        }

        const timer = window.setTimeout(
            checkExpiry,
            Math.max(0, session.expiresAt - Date.now()),
        )

        window.addEventListener('focus', checkExpiry)

        return () => {
            window.clearTimeout(timer)
            window.removeEventListener('focus', checkExpiry)
        }
    }, [state, endSession])

    const request = useCallback(
        async <T,>(
            path: string,
            options: Omit<ApiRequestOptions, 'accessToken'> = {},
        ): Promise<T> => {
            const session = activeSession.current

            if (!session || state.status !== 'signed-in') {
                throw new ApiError(401, 'Authentication required')
            }

            if (session.expiresAt <= Date.now()) {
                endSession(session.accessToken)
                throw new ApiError(401, 'Session expired')
            }

            try {
                return await apiRequest<T>(path, {
                    ...options,
                    accessToken: session.accessToken,
                })
            } catch (error) {
                if (
                    error instanceof ApiError &&
                    error.status === 401
                ) {
                    endSession(session.accessToken)
                }

                throw error
            }
        },
        [state.status, endSession],
    )

    const refreshProfile = useCallback(async () => {
        const session = activeSession.current
        if (!session) return
        const user = await request<StaffProfile>('/staff/me')
        if (activeSession.current?.accessToken === session.accessToken) {
            setState(current => current.status === 'signed-in' &&
                current.session.accessToken === session.accessToken ? { ...current, user } : current)
        }
    }, [request])

    function retry() {
        setState((current) =>
            current.status === 'unavailable'
                ? {
                    status: 'checking',
                    session: current.session,
                }
                : current,
        )
    }

    return (
        <AuthContext.Provider
            value={{
                state,
                signIn,
                signOut: () => endSession(),
                retry,
                refreshProfile,
                request,
            }}
        >
            {children}
        </AuthContext.Provider>
    )
}

export function useAuth() {
    const context = useContext(AuthContext)

    if (!context) {
        throw new Error(
            'useAuth must be used inside AuthProvider',
        )
    }

    return context
}
