export class ApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds?: number;
  constructor(status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function validateApiUrl(value: string | undefined, development: boolean): string {
  if (!value?.trim()) throw new Error('Set EXPO_PUBLIC_API_URL to the laundry API address.');
  const url = new URL(value.trim());
  if (url.username || url.password || url.search || url.hash ||
      !['https:', ...(development ? ['http:'] : [])].includes(url.protocol)) {
    throw new Error('The API address must use HTTPS (HTTP is allowed only in development), without credentials, a query or a fragment.');
  }
  return url.toString().replace(/\/+$/, '');
}

export interface RequestOptions extends RequestInit { accessToken?: string }
export interface ApiClient {
  request<T>(path: string, options?: RequestOptions): Promise<T>;
}

export function createApiClient(baseUrl: () => string, fetcher: typeof fetch = fetch): ApiClient {
  return {
    async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
      // Never forward a staff credential to an absolute URL supplied by a caller.
      if (!path.startsWith('/') || path.startsWith('//') || path.includes('://')) {
        throw new Error('An API-relative path is required.');
      }
      const { accessToken, signal, ...init } = options;
      const headers = new Headers(init.headers);
      headers.set('Accept', 'application/json');
      if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');
      if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
      const controller = new AbortController();
      let timedOut = false;
      const abort = () => controller.abort();
      if (signal?.aborted) abort();
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 15_000);
      try {
        const response = await fetcher(`${baseUrl()}${path}`, {
          ...init, headers, signal: controller.signal, redirect: 'error',
        });
        if (!response.ok) {
          const data: unknown = await response.json().catch(() => null);
          const message = data && typeof data === 'object' && 'message' in data ? data.message : null;
          const retry = Number(response.headers.get('Retry-After'));
          throw new ApiError(response.status,
            typeof message === 'string' ? message : Array.isArray(message) ? message.join(', ') : `Request failed (${response.status}).`,
            Number.isFinite(retry) && retry > 0 ? retry : undefined);
        }
        if (response.status === 204) return undefined as T;
        return await response.json() as T;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (signal?.aborted) throw error;
        throw new Error(timedOut ? 'The connection timed out. Please try again.' : 'Cannot reach the laundry service. Check your connection and try again.');
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
    },
  };
}
