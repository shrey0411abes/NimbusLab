import { NextRequest, NextResponse } from 'next/server';

const UPSTREAM_TIMEOUT_MS = 45_000;

function resolveBackendBaseUrl(): { url: string } | { error: string } {
  const configured = process.env.BACKEND_API_URL?.trim();
  if (process.env.NODE_ENV === 'production') {
    if (!configured) {
      return { error: 'BACKEND_API_URL is not configured in production.' };
    }
    try {
      const parsed = new URL(configured);
      if (parsed.protocol !== 'https:' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
        return { error: 'BACKEND_API_URL must use HTTPS in production.' };
      }
    } catch {
      return { error: 'BACKEND_API_URL is not a valid URL.' };
    }
  }
  return { url: (configured || 'http://127.0.0.1:4000').replace(/\/+$/, '') };
}

function isHttpsRequest(req: NextRequest): boolean {
  const fwdProto = req.headers.get('x-forwarded-proto');
  if (fwdProto) return fwdProto.split(',')[0]?.trim() === 'https';
  return req.nextUrl.protocol === 'https:';
}

/**
 * Normalizes Set-Cookie headers returned by the backend so cookies become
 * strictly first-party same-origin cookies on the Next.js/Vercel host.
 */
function normalizeSetCookieForSameOrigin(rawCookie: string, isHttps: boolean): string {
  const parts = rawCookie.split(';').map((p) => p.trim());
  const nameValue = parts[0] ?? '';
  const attrs: string[] = [nameValue];

  let hasSameSite = false;
  let hasPath = false;

  for (let i = 1; i < parts.length; i++) {
    const attr = parts[i];
    if (!attr) continue;
    const lower = attr.toLowerCase();

    // Strip Domain so cookie binds strictly to the exact Next.js/Vercel host
    if (lower.startsWith('domain=')) continue;
    if (lower === 'secure') continue;
    if (lower.startsWith('samesite=')) {
      hasSameSite = true;
      attrs.push('SameSite=Lax');
      continue;
    }
    if (lower.startsWith('path=')) {
      hasPath = true;
    }
    attrs.push(attr);
  }

  if (!hasPath) attrs.push('Path=/');
  if (!hasSameSite) attrs.push('SameSite=Lax');
  if (isHttps) attrs.push('Secure');

  return attrs.join('; ');
}

function validateMutatingRequestOrigin(req: NextRequest): NextResponse | null {
  const secFetchSite = req.headers.get('sec-fetch-site');
  if (secFetchSite === 'cross-site') {
    return NextResponse.json(
      {
        success: false,
        error: { code: 'BFF_CROSS_SITE_BLOCKED', message: 'Cross-site mutation blocked.' },
      },
      { status: 403 }
    );
  }

  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');

  if (origin && host) {
    try {
      if (new URL(origin).host !== host) {
        return NextResponse.json(
          {
            success: false,
            error: { code: 'BFF_ORIGIN_MISMATCH', message: 'Cross-origin mutation blocked.' },
          },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: { code: 'BFF_INVALID_ORIGIN', message: 'Invalid Origin header.' },
        },
        { status: 403 }
      );
    }
  } else if (!origin && referer && host) {
    try {
      if (new URL(referer).host !== host) {
        return NextResponse.json(
          {
            success: false,
            error: { code: 'BFF_REFERER_MISMATCH', message: 'Cross-origin mutation blocked.' },
          },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: { code: 'BFF_INVALID_REFERER', message: 'Invalid Referer header.' },
        },
        { status: 403 }
      );
    }
  }

  return null;
}

export async function proxyToBackend(
  req: NextRequest,
  targetPathWithSearch: string
): Promise<NextResponse> {
  const resolved = resolveBackendBaseUrl();
  if ('error' in resolved) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'BFF_MISCONFIGURED',
          message: 'Control plane backend configuration is invalid.',
        },
        meta: { simulated: true, timestamp: new Date().toISOString() },
      },
      { status: 500 }
    );
  }

  const backendUrl = `${resolved.url}${targetPathWithSearch}`;
  const method = req.method.toUpperCase();

  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const originErr = validateMutatingRequestOrigin(req);
    if (originErr) return originErr;
  }

  // Strict header allowlist forwarded to backend
  const forwardHeaders = new Headers();
  const contentType = req.headers.get('content-type');
  if (contentType) forwardHeaders.set('content-type', contentType);

  const cookieHeader = req.headers.get('cookie');
  if (cookieHeader) forwardHeaders.set('cookie', cookieHeader);

  const csrfHeader = req.headers.get('x-csrf-token');
  if (csrfHeader) forwardHeaders.set('x-csrf-token', csrfHeader);

  const originHeader = req.headers.get('origin');
  if (originHeader) forwardHeaders.set('origin', originHeader);

  const xff = req.headers.get('x-forwarded-for');
  if (xff) forwardHeaders.set('x-forwarded-for', xff);

  const body =
    method === 'GET' || method === 'HEAD' ? undefined : await req.arrayBuffer();

  try {
    const upstreamRes = await fetch(backendUrl, {
      method,
      headers: forwardHeaders,
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    const responseBody = await upstreamRes.arrayBuffer();
    const nextRes = new NextResponse(responseBody, {
      status: upstreamRes.status,
    });

    const upstreamContentType = upstreamRes.headers.get('content-type');
    if (upstreamContentType) {
      nextRes.headers.set('content-type', upstreamContentType);
    }
    nextRes.headers.set('cache-control', 'no-store, no-cache, must-revalidate');

    const https = isHttpsRequest(req);
    const setCookies =
      typeof upstreamRes.headers.getSetCookie === 'function'
        ? upstreamRes.headers.getSetCookie()
        : [];

    for (const cookie of setCookies) {
      nextRes.headers.append('set-cookie', normalizeSetCookieForSameOrigin(cookie, https));
    }

    return nextRes;
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'CONTROL_PLANE_UNREACHABLE',
          message: 'Control plane backend is waking up or unreachable.',
        },
        meta: { simulated: true, timestamp: new Date().toISOString() },
      },
      { status: 503 }
    );
  }
}
