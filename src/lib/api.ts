const BASE_URL = '';

interface FetchOptions extends RequestInit {
  token?: string;
}

export interface RefreshedSessionPayload {
  token: string;
  username: string;
  role: string;
  permissions?: Record<string, unknown>;
  mfaEnabled?: boolean;
  mfaSetupRequired?: boolean;
  passwordChangeRequired?: boolean;
  passwordExpired?: boolean;
  idleTimeoutSeconds?: number;
  persistentSession?: boolean;
  sessionTtlSeconds?: number;
}

export type RefreshSessionResult =
  | { status: 'ok'; data: RefreshedSessionPayload }
  | { status: 'unauthorized' }
  | { status: 'error' };

let inFlightRefresh: Promise<RefreshSessionResult> | null = null;

function decodeJwtPayload(token: string | null | undefined): { exp?: number } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json) as { exp?: number };
  } catch {
    return null;
  }
}

/** Returns true only when `token` is a JWT carrying an `exp` claim that is already in the past. */
export function isJwtKnownExpired(token: string | null | undefined): boolean {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number') return false;
  return Date.now() >= payload.exp * 1000;
}

/** Remaining milliseconds before JWT `exp`, or Infinity if not a dated JWT. */
export function jwtRemainingMs(token: string | null | undefined): number {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number') return Infinity;
  return payload.exp * 1000 - Date.now();
}

/** Single-flight silent session refresh using the HttpOnly 30-day refresh cookie. */
export function refreshSessionToken(): Promise<RefreshSessionResult> {
  if (typeof window === 'undefined') return Promise.resolve({ status: 'unauthorized' });
  if (inFlightRefresh) return inFlightRefresh;
  inFlightRefresh = (async (): Promise<RefreshSessionResult> => {
    try {
      const res = await fetch(`${BASE_URL}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.status === 401 || res.status === 403) {
        return { status: 'unauthorized' };
      }
      if (!res.ok) {
        return { status: 'error' };
      }
      const body = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: RefreshedSessionPayload;
      } | null;
      if (!body?.success || !body.data?.token) {
        return { status: 'unauthorized' };
      }
      try {
        window.localStorage?.setItem?.('token', body.data.token);
        if (body.data.username) window.localStorage?.setItem?.('username', body.data.username);
      } catch {}
      try {
        if (typeof CustomEvent !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new CustomEvent('auth:refreshed', { detail: body.data }));
        }
      } catch {}
      return { status: 'ok', data: body.data };
    } catch {
      return { status: 'error' };
    } finally {
      inFlightRefresh = null;
    }
  })();
  return inFlightRefresh;
}

function clearClientSession() {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage?.removeItem?.('token');
    window.localStorage?.removeItem?.('username');
  } catch {}
  try {
    if (typeof Event !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('auth:unauthorized'));
    }
  } catch {}
}

/** Shared transport for JSON APIs and network pages, including HTTP LAN sessions and transparent 401 refresh. */
export async function authenticatedFetch(input: string | URL, init: RequestInit = {}, token?: string): Promise<Response> {
  const headers = new Headers(init.headers);
  let sessionToken = token;
  let isSameOriginApi = false;
  let pathname = '';

  if (typeof window !== 'undefined') {
    try {
      const url = new URL(input, window.location.origin);
      pathname = url.pathname;
      isSameOriginApi = url.origin === window.location.origin && pathname.startsWith('/api/');
    } catch {}
  }

  const isAuthLifecyclePath =
    pathname === '/api/auth/login' ||
    pathname === '/api/auth/logout' ||
    pathname === '/api/auth/refresh';

  if (!sessionToken && !headers.has('Authorization') && isSameOriginApi && pathname !== '/api/auth/login') {
    try {
      sessionToken = window.localStorage.getItem('token') || undefined;
    } catch {}
  }

  const bearerFromHeader = headers.get('Authorization')?.startsWith('Bearer ')
    ? headers.get('Authorization')!.slice(7)
    : undefined;
  const effectiveToken = sessionToken ?? bearerFromHeader;

  if (isSameOriginApi && !isAuthLifecyclePath && isJwtKnownExpired(effectiveToken)) {
    const refreshed = await refreshSessionToken();
    if (refreshed.status === 'ok') {
      sessionToken = refreshed.data.token;
      headers.set('Authorization', `Bearer ${sessionToken}`);
    } else if (refreshed.status === 'unauthorized') {
      clearClientSession();
      return new Response(
        JSON.stringify({ success: false, error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }
  } else if (sessionToken) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }

  const credentials = init.credentials || 'same-origin';
  const res = await fetch(input, { ...init, headers, credentials });

  if (res.status === 401 && isSameOriginApi && !isAuthLifecyclePath) {
    const canRetryBody = typeof ReadableStream === 'undefined' || !(init.body instanceof ReadableStream);
    let errorCode: string | undefined;
    let errorMessage = '';
    try {
      const peek = (await res.clone().json()) as { code?: string; error?: string };
      errorCode = peek?.code;
      errorMessage = typeof peek?.error === 'string' ? peek.error : '';
    } catch {}
    if (errorCode === 'SESSION_IDLE_TIMEOUT') {
      clearClientSession();
      return res;
    }
    // Wrong current password on /api/auth/mfa or /api/auth/password is not a stale access token.
    if ((pathname === '/api/auth/mfa' || pathname === '/api/auth/password') && errorMessage.includes('Mật khẩu')) {
      return res;
    }
    const refreshed = await refreshSessionToken();
    if (refreshed.status === 'ok' && canRetryBody) {
      const retryHeaders = new Headers(init.headers);
      retryHeaders.set('Authorization', `Bearer ${refreshed.data.token}`);
      return fetch(input, { ...init, headers: retryHeaders, credentials });
    }
    if (refreshed.status === 'unauthorized') {
      clearClientSession();
    } else if (refreshed.status === 'error') {
      return new Response(
        JSON.stringify({ success: false, error: 'Không thể kết nối máy chủ để gia hạn phiên. Vui lòng thử lại.' }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      );
    }
  }

  return res;
}

export function templateRequestError(status: number) {
  const reason = status === 413 ? 'Bản thiết kế vượt giới hạn dung lượng.' :
    status === 400 || status === 403 ? 'Yêu cầu bị từ chối. Kiểm tra quyền và giới hạn bộ lọc máy chủ.' :
    status === 429 ? 'Thao tác quá nhanh. Vui lòng đợi rồi thử lại.' :
    'Máy chủ chưa xác nhận lưu mẫu. Vui lòng thử lại.';
  return reason + ' (HTTP ' + status + ')';
}

async function fetchApi<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const { token, ...init } = options;

  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string>),
  };

  if (!(init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await authenticatedFetch(`${BASE_URL}${url}`, {
    ...init,
    headers,
    credentials: 'include',
  }, token);

  let data: any = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (url.startsWith('/api/templates') && !data?.success && !data?.data && !data?.error && res.status !== 401) {
    throw new Error(templateRequestError(res.status));
  }
  if (!res.ok) {
    if (res.status === 401) {
      if (url.includes('/api/auth/login')) {
        throw new Error(data.error === 'Invalid credentials' ? 'Tên đăng nhập hoặc mật khẩu không chính xác.' : (data.error || 'Đăng nhập thất bại.'));
      }
      clearClientSession();
      throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    }

    throw new Error(data.error || data.message || `Request failed with status ${res.status}`);
  }

  return data;
}

export const api = {
  get: <T>(url: string, token?: string) =>
    fetchApi<T>(url, { method: 'GET', token }),

  post: <T>(url: string, body?: unknown, token?: string) =>
    fetchApi<T>(url, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
      token,
    }),

  put: <T>(url: string, body?: unknown, token?: string) =>
    fetchApi<T>(url, {
      method: 'PUT',
      body: JSON.stringify(body),
      token,
    }),

  delete: <T>(url: string, token?: string) =>
    fetchApi<T>(url, { method: 'DELETE', token }),

  upload: <T>(url: string, formData: FormData, token?: string) =>
    fetchApi<T>(url, {
      method: 'POST',
      body: formData,
      token,
    }),
};
