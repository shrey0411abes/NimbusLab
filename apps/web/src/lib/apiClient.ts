export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let memoryCsrfToken: string | null = null;

export function setInMemoryCsrfToken(token: string | null): void {
  memoryCsrfToken = token;
}

export async function ensureCsrfToken(): Promise<string> {
  if (memoryCsrfToken) return memoryCsrfToken;
  const res = await fetch('/api/auth/csrf', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  const body = await res.json();
  if (!res.ok || !body?.data?.csrfToken) {
    throw new ApiRequestError(res.status, 'CSRF_BOOTSTRAP_FAILED', 'Unable to initialize CSRF protection.');
  }
  memoryCsrfToken = body.data.csrfToken;
  return body.data.csrfToken;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
  } = {}
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {};

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (method !== 'GET') {
    headers['X-CSRF-Token'] = await ensureCsrfToken();
  }

  const res = await fetch(path, {
    method,
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
  });

  const payload = await res.json().catch(() => null);

  if (!res.ok || !payload?.success) {
    // If CSRF cookie expired/rotated, refresh token once and retry mutation
    if (
      res.status === 403 &&
      method !== 'GET' &&
      (payload?.error?.code === 'CSRF_TOKEN_MISSING' || payload?.error?.code === 'CSRF_TOKEN_INVALID')
    ) {
      memoryCsrfToken = null;
      headers['X-CSRF-Token'] = await ensureCsrfToken();
      const retryRes = await fetch(path, {
        method,
        credentials: 'include',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        cache: 'no-store',
      });
      const retryPayload = await retryRes.json().catch(() => null);
      if (retryRes.ok && retryPayload?.success) {
        if (retryPayload.data?.csrfToken) {
          memoryCsrfToken = retryPayload.data.csrfToken;
        }
        return retryPayload.data as T;
      }
      throw new ApiRequestError(
        retryRes.status,
        retryPayload?.error?.code || 'REQUEST_FAILED',
        retryPayload?.error?.message || 'Request failed.',
        retryPayload?.error?.details
      );
    }

    throw new ApiRequestError(
      res.status,
      payload?.error?.code || 'REQUEST_FAILED',
      payload?.error?.message || `Request failed with status ${res.status}.`,
      payload?.error?.details
    );
  }

  if (payload.data?.csrfToken) {
    memoryCsrfToken = payload.data.csrfToken;
  }

  return payload.data as T;
}
