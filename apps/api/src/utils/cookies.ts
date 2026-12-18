import crypto from 'crypto';
import { CookieOptions, Response } from 'express';
import { AUTH_COOKIE_NAME, CSRF_COOKIE_NAME } from '../config/constants.js';
import { getEnv } from '../config/env.js';

function baseCookieOptions(): CookieOptions {
  const env = getEnv();
  const isProd = env.NODE_ENV === 'production';
  const secure = env.COOKIE_SECURE || isProd;
  const sameSite = env.COOKIE_SAME_SITE;

  // SameSite=None requires Secure=true per modern browser specs
  const effectiveSecure = sameSite === 'none' ? true : secure;

  return {
    httpOnly: true,
    secure: effectiveSecure,
    sameSite,
    path: '/',
  };
}

export function generateSignedCsrfToken(): string {
  const env = getEnv();
  const nonce = crypto.randomBytes(24).toString('hex');
  const sig = crypto.createHmac('sha256', env.CSRF_SECRET).update(nonce).digest('hex');
  return `${nonce}.${sig}`;
}

export function verifySignedCsrfToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [nonce, providedSig] = parts;
  if (!nonce || !providedSig) return false;

  const env = getEnv();
  const expectedSig = crypto.createHmac('sha256', env.CSRF_SECRET).update(nonce).digest('hex');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function setAuthCookies(res: Response, jwtToken: string, csrfToken: string): void {
  const opts = baseCookieOptions();
  res.cookie(AUTH_COOKIE_NAME, jwtToken, {
    ...opts,
    maxAge: 2 * 60 * 60 * 1000, // 2 hours
  });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...opts,
    maxAge: 2 * 60 * 60 * 1000,
  });
}

export function setCsrfCookie(res: Response, csrfToken: string): void {
  const opts = baseCookieOptions();
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...opts,
    maxAge: 2 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  const opts = baseCookieOptions();
  res.clearCookie(AUTH_COOKIE_NAME, opts);
  res.clearCookie(CSRF_COOKIE_NAME, opts);
}
