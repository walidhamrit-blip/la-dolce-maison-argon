/**
 * Client d'API du panneau. URL relatives uniquement : aucune référence à
 * localhost, aucune origine en dur. Les cookies HttpOnly sont envoyés par le
 * navigateur ; le jeton anti-CSRF est lu dans son cookie lisible et renvoyé
 * dans l'en-tête X-CSRF-Token.
 */

export interface ApiError extends Error {
  status: number;
  code: string;
}

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');

  const method = (init.method ?? 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = readCookie('ldm_admin_csrf');
    if (csrf) headers.set('X-CSRF-Token', csrf);
  }

  const response = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const text = await response.text();
  const data = text.length > 0 ? JSON.parse(text) : undefined;

  if (!response.ok) {
    const error = new Error(data?.message ?? `Erreur ${response.status}`) as ApiError;
    error.status = response.status;
    error.code = data?.error ?? 'unknown';
    throw error;
  }
  return data as T;
}

export const api = {
  status: () => request<{ setupRequired: boolean; lockout: { maxFailures: number; minutes: number } }>('/api/auth/status'),
  login: (email: string, password: string) =>
    request<{ step: string; csrf: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  totp: (code: string) =>
    request<{ step: string }>('/api/auth/totp', { method: 'POST', body: JSON.stringify({ code }) }),
  recovery: (email: string, code: string) =>
    request<{ remainingCodes: number }>('/api/auth/recovery', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    }),
  session: () =>
    request<{ admin: { email: string; displayName: string; roles: string[] }; permissions: string[] }>(
      '/api/auth/session',
    ),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
  dashboard: () =>
    request<{
      admin: { email: string; displayName: string; roles: string[] };
      totp: string;
      recoveryCodesRemaining: number;
      system: { engine: string; migrations: string[]; ordersEnabled: boolean; demo: boolean; currency: { code: string; scale: number } };
      counters: { auditEvents: number };
    }>('/api/admin/dashboard'),
  sessions: () =>
    request<{
      current: string;
      sessions: Array<{
        id: string;
        state: string;
        created_at: string;
        last_seen_at: string;
        expires_at: string;
        revoked_at: string | null;
        current: boolean;
        user_agent: string | null;
      }>;
      recoveryCodesRemaining: number;
    }>('/api/admin/security/sessions'),
  revokeSession: (sessionId: string) =>
    request<{ ok: true }>('/api/admin/security/sessions/revoke', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    }),
  revokeOthers: () =>
    request<{ ok: true; revoked: number }>('/api/admin/security/sessions/revoke', {
      method: 'POST',
      body: JSON.stringify({ all: true }),
    }),
  regenerateRecovery: () =>
    request<{ codes: string[] }>('/api/admin/security/recovery-codes', { method: 'POST', body: '{}' }),
  changePassword: (currentPassword: string, newPassword: string, confirmPassword: string) =>
    request<{ ok: true }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    }),
  audit: (before?: number) =>
    request<{ entries: Array<AuditEntry> }>(`/api/admin/audit?limit=50${before ? `&before=${before}` : ''}`),
};

export interface AuditEntry {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_label: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
}
