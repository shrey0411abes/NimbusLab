import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { CSRF_COOKIE_NAME } from '../config/constants.js';
import { getAllowedOrigins } from '../config/env.js';
import { verifySignedCsrfToken } from '../utils/cookies.js';
import { AppError } from '../utils/errors.js';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/**
 * Enforces signed double-submit CSRF protection + Origin validation on mutating requests.
 */
export function requireCsrf(req: Request, _res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const origin = req.header('origin');
  if (origin) {
    const normalizedOrigin = origin.replace(/\/+$/, '');
    const allowedOrigins = getAllowedOrigins();
    if (!allowedOrigins.includes(normalizedOrigin)) {
      next(new AppError(403, 'CSRF_ORIGIN_DENIED', 'Request origin is not permitted.'));
      return;
    }
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.header('x-csrf-token');

  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    !cookieToken ||
    !headerToken
  ) {
    next(new AppError(403, 'CSRF_TOKEN_MISSING', 'Missing CSRF protection token.'));
    return;
  }

  const a = Buffer.from(cookieToken, 'utf8');
  const b = Buffer.from(headerToken, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b) || !verifySignedCsrfToken(cookieToken)) {
    next(new AppError(403, 'CSRF_TOKEN_INVALID', 'Invalid CSRF protection token.'));
    return;
  }

  next();
}
