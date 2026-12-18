import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { CSRF_COOKIE_NAME } from '../config/constants.js';
import { getEnv } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import {
  getUserTenants,
  loginUser,
  logoutUser,
  registerUser,
} from '../services/authService.js';
import {
  clearAuthCookies,
  generateSignedCsrfToken,
  setAuthCookies,
  setCsrfCookie,
  verifySignedCsrfToken,
} from '../utils/cookies.js';
import { sendSuccess } from '../utils/errors.js';

export const authRouter = Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

const registerSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(2).max(80),
  workspaceName: z.string().trim().min(2).max(60).optional(),
});

const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(1).max(128),
});

authRouter.get('/csrf', (req, res) => {
  const existing = req.cookies?.[CSRF_COOKIE_NAME];
  if (typeof existing === 'string' && existing && verifySignedCsrfToken(existing)) {
    return sendSuccess(res, 200, { csrfToken: existing });
  }
  const csrfToken = generateSignedCsrfToken();
  setCsrfCookie(res, csrfToken);
  return sendSuccess(res, 200, { csrfToken });
});

authRouter.post(
  '/register',
  (req, res, next) => (getEnv().NODE_ENV === 'test' ? next() : authRateLimiter(req, res, next)),
  requireCsrf,
  async (req, res, next) => {
    try {
      const parsed = registerSchema.parse(req.body);
      const { jwtToken, payload } = await registerUser(parsed);
      const csrfToken = generateSignedCsrfToken();
      setAuthCookies(res, jwtToken, csrfToken);
      return sendSuccess(res, 201, { ...payload, csrfToken });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  '/login',
  (req, res, next) => (getEnv().NODE_ENV === 'test' ? next() : authRateLimiter(req, res, next)),
  requireCsrf,
  async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const { jwtToken, payload } = await loginUser(parsed);
      const csrfToken = generateSignedCsrfToken();
      setAuthCookies(res, jwtToken, csrfToken);
      return sendSuccess(res, 200, { ...payload, csrfToken });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const auth = req.auth!;
    const tenants = await getUserTenants(auth.userId);
    return sendSuccess(res, 200, {
      user: {
        id: auth.userId,
        email: auth.email,
        name: auth.name,
        globalRole: auth.globalRole,
      },
      tenants,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    await logoutUser(req.auth!.userId);
    clearAuthCookies(res);
    return sendSuccess(res, 200, { loggedOut: true });
  } catch (err) {
    next(err);
  }
});
