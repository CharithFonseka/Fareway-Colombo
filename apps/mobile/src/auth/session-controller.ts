import { ApiError, type ApiClient, type RequestOptions } from '../api/client.ts';
import { isProfile, type LoginResponse, type StaffProfile, type StaffRole, type StaffSession } from './types.ts';

export interface SessionStorage {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  remove(): Promise<void>;
}
export type SessionState =
  | { status: 'restoring' | 'checking' | 'signing-in' | 'expired' }
  | { status: 'signed-out'; error?: string; retryAt?: number }
  | { status: 'signed-in'; profile: StaffProfile }
  | { status: 'unsupported'; role: StaffRole }
  | { status: 'unavailable' | 'storage-error'; message: string };

// Platform-independent session lifecycle, also exercised with fake time/storage/API.
export class SessionController {
  private state: SessionState = { status: 'restoring' };
  private session: StaffSession | null = null;
  private revision = 0;
  private storageQueue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private pending = new Set<AbortController>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  private validation: Promise<void> | null = null;
  private api: ApiClient;
  private storage: SessionStorage;
  private now: () => number;

  constructor(api: ApiClient, storage: SessionStorage, now = Date.now) {
    this.api = api;
    this.storage = storage;
    this.now = now;
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(state: SessionState) {
    this.state = state;
    this.listeners.forEach(listener => listener());
  }
  private store(task: () => Promise<void>) {
    const next = this.storageQueue.then(task);
    this.storageQueue = next.catch(() => {});
    return next;
  }
  private invalidate() {
    this.revision++;
    clearTimeout(this.timer);
    this.pending.forEach(controller => controller.abort());
    this.pending.clear();
    this.session = null;
  }
  private async call<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (options.signal?.aborted) abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    this.pending.add(controller);
    try { return await this.api.request<T>(path, { ...options, signal: controller.signal }); }
    finally {
      this.pending.delete(controller);
      options.signal?.removeEventListener('abort', abort);
    }
  }
  private armExpiry() {
    clearTimeout(this.timer);
    if (!this.session) return;
    const remaining = this.session.expiresAt - this.now();
    if (remaining <= 0) { void this.end(true); return; }
    this.timer = setTimeout(() => { void this.end(true); }, Math.min(remaining, 2_147_483_647));
  }
  async start() {
    if (this.started) return;
    this.started = true;
    const revision = this.revision;
    try {
      const raw = await this.storage.read();
      if (revision !== this.revision) return;
      if (!raw) { this.publish({ status: 'signed-out' }); return; }
      let parsed: Partial<StaffSession> | null = null;
      try { parsed = JSON.parse(raw) as Partial<StaffSession>; } catch { /* Clear malformed saved sessions. */ }
      if (!parsed || typeof parsed.accessToken !== 'string' || !parsed.accessToken ||
          typeof parsed.expiresAt !== 'number' || !Number.isFinite(parsed.expiresAt)) {
        await this.end(); return;
      }
      if (parsed.expiresAt <= this.now()) { await this.end(true); return; }
      this.session = parsed as StaffSession;
      this.armExpiry();
      await this.revalidate();
    } catch {
      if (revision === this.revision) this.publish({ status: 'storage-error', message: 'Cannot read the secure session. Retry secure storage to continue.' });
    }
  }
  async signIn(username: string, password: string) {
    if (this.state.status !== 'signed-out' || (this.state.retryAt ?? 0) > this.now()) return;
    this.invalidate();
    const revision = this.revision;
    this.publish({ status: 'signing-in' });
    const began = this.now();
    try {
      const token = await this.call<LoginResponse>('/auth/token', {
        method: 'POST', body: JSON.stringify({ username: username.trim().toLowerCase(), password }),
      });
      if (revision !== this.revision) return;
      if (typeof token?.accessToken !== 'string' || !token.accessToken ||
          !Number.isFinite(token.expiresIn) || token.expiresIn <= 0) throw new Error('The sign-in response was invalid. Please contact Admin.');
      const session = { accessToken: token.accessToken, expiresAt: began + token.expiresIn * 1000 };
      const profile: unknown = await this.call('/staff/me', { accessToken: session.accessToken });
      if (revision !== this.revision) return;
      if (!isProfile(profile)) throw new Error('The staff profile was invalid. Please contact Admin.');
      if (session.expiresAt <= this.now()) { await this.end(true); return; }
      if (profile.role !== 'ROOM_BOY') {
        await this.end(false, profile.role); return;
      }
      try { await this.store(() => this.storage.write(JSON.stringify(session))); }
      catch { if (revision === this.revision) await this.storageFailure(); return; }
      if (revision !== this.revision) return;
      if (session.expiresAt <= this.now()) { await this.end(true); return; }
      this.session = session;
      this.armExpiry();
      this.publish({ status: 'signed-in', profile });
    } catch (error) {
      if (revision !== this.revision) return;
      this.publish({ status: 'signed-out', error: error instanceof ApiError && [401, 403].includes(error.status)
        ? 'Username or password is incorrect, or this account is unavailable.'
        : error instanceof Error ? error.message : 'Sign-in failed. Please try again.',
      ...(error instanceof ApiError && error.status === 429 ? {
        error: 'Too many sign-in attempts. Wait a moment before trying again.',
        retryAt: this.now() + Math.min(error.retryAfterSeconds ?? 60, 3600) * 1000,
      } : {}) });
    }
  }
  private async storageFailure() {
    this.invalidate();
    const revision = this.revision;
    try { await this.store(() => this.storage.remove()); } catch { /* Block access until cleanup succeeds. */ }
    if (revision === this.revision) this.publish({ status: 'storage-error', message: 'Cannot save or clear the secure session. Retry secure storage before signing in again.' });
  }
  async end(expired = false, unsupportedRole?: StaffRole) {
    this.invalidate();
    const revision = this.revision;
    this.publish({ status: 'checking' });
    try {
      await this.store(() => this.storage.remove());
      if (revision !== this.revision) return;
      this.publish(unsupportedRole ? { status: 'unsupported', role: unsupportedRole } :
        expired ? { status: 'expired' } : { status: 'signed-out' });
    } catch {
      if (revision === this.revision) this.publish({ status: 'storage-error', message: 'Cannot clear the secure session. Access is locked. Retry secure storage.' });
    }
  }
  retry = async () => {
    if (this.state.status === 'storage-error') await this.end();
    else if (this.state.status === 'unavailable') await this.revalidate();
  };
  revalidate = async () => {
    if (this.validation) return this.validation;
    const work = this.validate();
    this.validation = work;
    try { await work; } finally { if (this.validation === work) this.validation = null; }
  };
  private async validate() {
    const session = this.session;
    if (!session) return;
    if (session.expiresAt <= this.now()) { await this.end(true); return; }
    const revision = this.revision;
    this.publish({ status: 'checking' });
    try {
      const profile: unknown = await this.call('/staff/me', { accessToken: session.accessToken });
      if (revision !== this.revision) return;
      if (!isProfile(profile)) throw new Error('The staff profile could not be verified.');
      if (session.expiresAt <= this.now()) { await this.end(true); return; }
      if (profile.role !== 'ROOM_BOY') { await this.end(false, profile.role); return; }
      this.publish({ status: 'signed-in', profile });
    } catch (error) {
      if (revision !== this.revision) return;
      if (error instanceof ApiError && [401, 403].includes(error.status)) await this.end(true);
      else this.publish({ status: 'unavailable', message: 'Cannot verify your session. Check your connection, then retry or sign out.' });
    }
  }
  request = async <T>(path: string, options: RequestOptions = {}): Promise<T> => {
    const session = this.session;
    const revision = this.revision;
    if (!session || this.state.status !== 'signed-in') throw new ApiError(401, 'Sign in required.');
    if (session.expiresAt <= this.now()) { await this.end(true); throw new ApiError(401, 'Session expired.'); }
    try {
      const result = await this.call<T>(path, { ...options, accessToken: session.accessToken });
      if (revision !== this.revision) throw new ApiError(401, 'Session changed.');
      if (session.expiresAt <= this.now()) { await this.end(true); throw new ApiError(401, 'Session expired.'); }
      return result;
    } catch (error) {
      if (revision === this.revision && error instanceof ApiError && error.status === 401) await this.end(true);
      // 403 on an individual operation is permission denial, not token expiry.
      throw error;
    }
  };
  dispose() { this.invalidate(); this.listeners.clear(); }
}
