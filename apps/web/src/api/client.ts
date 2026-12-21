const API_BASE_URL = (
    import.meta.env.VITE_API_BASE_URL || '/api'
).replace(/\/+$/, '')

export class ApiError extends Error {
    readonly status: number

    constructor(status: number, message: string) {
        super(message)
        this.name = 'ApiError'
        this.status = status
    }
}

export type ApiRequestOptions = RequestInit & {
    responseType?: 'blob'
    accessToken?: string
}

export async function apiRequest<T>(
    path: string,
    options: ApiRequestOptions = {},
): Promise<T> {
    const { accessToken, responseType, ...requestOptions } = options
    const headers = new Headers(requestOptions.headers)

    if (typeof requestOptions.body === 'string') {
        headers.set('Content-Type', 'application/json')
    }

    if (accessToken) {
        headers.set('Authorization', `Bearer ${accessToken}`)
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...requestOptions,
        headers,
    })

    if (!response.ok) {
        const data = await response.json().catch(() => null)

        const message = Array.isArray(data?.message)
            ? data.message.join(', ')
            : data?.message || `Request failed (${response.status})`

        throw new ApiError(response.status, message)
    }

    if (response.status === 204) {
        return undefined as T
    }

    if (responseType === 'blob') return (await response.blob()) as T

    return (await response.json()) as T
}

export function getApiHealth(signal?: AbortSignal) {
    return apiRequest<{ status: string }>('/health', {
        signal,
    })
}
