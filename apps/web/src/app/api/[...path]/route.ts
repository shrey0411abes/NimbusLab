import { NextRequest, NextResponse } from 'next/server';
import { proxyToBackend } from '@/lib/bffProxy';

type RouteContext = { params: Promise<{ path: string[] }> };

const ALLOWED_API_PATTERNS: RegExp[] = [
  /^auth\/(csrf|register|login|me|logout)$/,
  /^tenants$/,
  /^tenants\/[a-fA-F0-9]{24}$/,
  /^tenants\/[a-fA-F0-9]{24}\/(members|bill)$/,
  /^hosts$/,
  /^hosts\/host-0[1-4]$/,
  /^vms$/,
  /^vms\/[a-fA-F0-9]{24}$/,
  /^config\/scheduler$/,
  /^events$/,
  /^images$/,
];

async function handle(req: NextRequest, context: RouteContext) {
  const { path } = await context.params;

  if (path.some((seg) => !seg || seg === '.' || seg === '..')) {
    return NextResponse.json(
      {
        success: false,
        error: { code: 'BFF_INVALID_PATH', message: 'Invalid API path.' },
      },
      { status: 400 }
    );
  }

  const normalizedPath = path.join('/');
  const isAllowed = ALLOWED_API_PATTERNS.some((pattern) => pattern.test(normalizedPath));

  if (!isAllowed) {
    return NextResponse.json(
      {
        success: false,
        error: { code: 'BFF_ROUTE_NOT_ALLOWED', message: 'API route is not exposed via BFF.' },
      },
      { status: 404 }
    );
  }

  const joined = path.map((seg) => encodeURIComponent(seg)).join('/');
  const search = req.nextUrl.search || '';
  return proxyToBackend(req, `/api/${joined}${search}`);
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
