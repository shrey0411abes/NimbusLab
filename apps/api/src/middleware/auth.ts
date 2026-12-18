import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { AUTH_COOKIE_NAME, GlobalRole, TenantRole } from '../config/constants.js';
import { getEnv } from '../config/env.js';
import { TenantMembership } from '../models/TenantMembership.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/errors.js';

export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  globalRole: GlobalRole;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface JwtPayload {
  sub: string;
  globalRole: GlobalRole;
  tokenVersion: number;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (typeof token !== 'string' || !token) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication cookie is missing.'));
      return;
    }

    const env = getEnv();
    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    } catch {
      next(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired authentication session.'));
      return;
    }

    if (!decoded.sub || !mongoose.isValidObjectId(decoded.sub)) {
      next(new AppError(401, 'UNAUTHORIZED', 'Malformed authentication subject.'));
      return;
    }

    const user = await User.findById(decoded.sub).lean();
    if (!user || user.tokenVersion !== decoded.tokenVersion) {
      next(new AppError(401, 'SESSION_REVOKED', 'Session is no longer valid. Please sign in again.'));
      return;
    }

    req.auth = {
      userId: user._id.toString(),
      email: user.email,
      name: user.name,
      globalRole: user.globalRole,
      tokenVersion: user.tokenVersion,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireGlobalAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
    return;
  }
  if (req.auth.globalRole !== 'GLOBAL_ADMIN') {
    next(
      new AppError(
        403,
        'GLOBAL_ADMIN_REQUIRED',
        'This operation requires cluster-wide GLOBAL_ADMIN privileges.'
      )
    );
    return;
  }
  next();
}

export async function assertTenantAccess(
  userId: string,
  globalRole: GlobalRole,
  tenantId: string,
  allowedTenantRoles: readonly TenantRole[]
): Promise<TenantRole | 'GLOBAL_ADMIN'> {
  if (!mongoose.isValidObjectId(tenantId)) {
    throw new AppError(400, 'INVALID_TENANT_ID', 'Invalid tenant identifier format.');
  }

  if (globalRole === 'GLOBAL_ADMIN') {
    return 'GLOBAL_ADMIN';
  }

  const membership = await TenantMembership.findOne({
    tenantId,
    userId,
  }).lean();

  if (!membership) {
    throw new AppError(
      403,
      'TENANT_ACCESS_DENIED',
      'You do not have permission to access this tenant.'
    );
  }

  if (!allowedTenantRoles.includes(membership.role)) {
    throw new AppError(
      403,
      'INSUFFICIENT_TENANT_ROLE',
      `Your tenant role (${membership.role}) cannot perform this action.`
    );
  }

  return membership.role;
}
