import { useState } from 'react'
import type { FormEvent } from 'react'

import { Navigate } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/AuthProvider'
import { SessionStatus } from '../../auth/RequireStaff'
import { Button } from '../../components/Button'

export function LoginPage() {
    const { state, signIn } = useAuth()

    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)

    if (state.status === 'signed-in') {
        return <Navigate to="/staff" replace />
    }

    if (state.status !== 'signed-out') {
        return <SessionStatus />
    }

    async function handleSubmit(
        event: FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault()

        if (loading) return

        setError('')
        setLoading(true)

        try {
            await signIn(username, password)
        } catch (error) {
            if (
                error instanceof ApiError &&
                error.status === 401
            ) {
                setError('Invalid username or password.')
            } else if (
                error instanceof ApiError &&
                error.status === 429
            ) {
                setError(
                    'Too many login attempts. Try again in one minute.',
                )
            } else if (
                error instanceof ApiError &&
                error.status === 400
            ) {
                setError('Please check your login details.')
            } else {
                setError(
                    'Unable to sign in. Check the server connection.',
                )
            }
        } finally {
            setPassword('')
            setLoading(false)
        }
    }

    return (
        <div className="login-page">
            <section className="card login-card">
                <h1>Staff Login</h1>

                <p>
                    Sign in to your Fareway staff account.
                </p>

                <form onSubmit={handleSubmit}>
                    <div className="form-field">
                        <label htmlFor="username">
                            Username
                        </label>

                        <input
                            id="username"
                            name="username"
                            type="text"
                            autoComplete="username"
                            value={username}
                            onChange={(event) =>
                                setUsername(event.target.value)
                            }
                            required
                            minLength={3}
                            maxLength={80}
                            disabled={loading}
                        />
                    </div>

                    <div className="form-field">
                        <label htmlFor="password">
                            Password
                        </label>

                        <input
                            id="password"
                            name="password"
                            type="password"
                            autoComplete="current-password"
                            value={password}
                            onChange={(event) =>
                                setPassword(event.target.value)
                            }
                            required
                            maxLength={128}
                            disabled={loading}
                        />
                    </div>

                    {error && (
                        <div className="error-message" role="alert">
                            {error}
                        </div>
                    )}

                    <Button
                        type="submit"
                        disabled={loading}
                        className="full-width"
                    >
                        {loading ? 'Signing in...' : 'Sign In'}
                    </Button>
                </form>
            </section>
        </div>
    )
}
