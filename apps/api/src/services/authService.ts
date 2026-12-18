import bcrypt from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import { getEnv } from '../config/env.js';
import { withRetryableTransaction } from '../db/transactions.js';
import { Tenant } from '../models/Tenant.js';
import { TenantMembership } from '../models/TenantMembership.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/errors.js';

export interface TenantSummary {
  tenantId: string;
  name: string;
  slug: string;
  role: string;
  status: string;
}

export interface AuthUserResponse {
  user: {
    id: string;
    email: string;
    name: string;
    globalRole: string;
  };
  tenants: TenantSummary[];
}

function signSessionToken(userId: string, globalRole: string, tokenVersion: number): string {
  const env = getEnv();
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign({ sub: userId, globalRole, tokenVersion }, env.JWT_SECRET, options);
}

function slugifyTenantName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'workspace'}-${suffix}`;
}

export async function getUserTenants(userId: string): Promise<TenantSummary[]> {
  const memberships = await TenantMembership.find({ userId })
    .populate<{ tenantId: { _id: string; name: string; slug: string; status: string } }>('tenantId')
    .lean();

  return memberships
    .filter((m) => m.tenantId && typeof m.tenantId === 'object')
    .map((m) => ({
      tenantId: m.tenantId._id.toString(),
      name: m.tenantId.name,
      slug: m.tenantId.slug,
      role: m.role,
      status: m.tenantId.status,
    }));
}

export async function registerUser(input: {
  email: string;
  password: string;
  name: string;
  workspaceName?: string;
}): Promise<{ jwtToken: string; payload: AuthUserResponse }> {
  const normalizedEmail = input.email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail }).lean();
  if (existing) {
    throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(input.password, 10);
  const tenantName = input.workspaceName?.trim() || `${input.name.trim()}'s Workspace`;

  const created = await withRetryableTransaction(async (session) => {
    const [user] = await User.create(
      [
        {
          email: normalizedEmail,
          name: input.name.trim(),
          passwordHash,
          globalRole: 'USER',
          tokenVersion: 0,
        },
      ],
      { session }
    );

    if (!user) {
      throw new AppError(500, 'USER_CREATION_FAILED', 'Unable to create user record.');
    }

    const [tenant] = await Tenant.create(
      [
        {
          name: tenantName,
          slug: slugifyTenantName(tenantName),
          status: 'ACTIVE',
          createdBy: user._id,
        },
      ],
      { session }
    );

    if (!tenant) {
      throw new AppError(500, 'TENANT_CREATION_FAILED', 'Unable to create default workspace.');
    }

    await TenantMembership.create(
      [
        {
          userId: user._id,
          tenantId: tenant._id,
          role: 'TENANT_ADMIN',
        },
      ],
      { session }
    );

    return { user, tenant };
  });

  const jwtToken = signSessionToken(
    created.user._id.toString(),
    created.user.globalRole,
    created.user.tokenVersion
  );

  return {
    jwtToken,
    payload: {
      user: {
        id: created.user._id.toString(),
        email: created.user.email,
        name: created.user.name,
        globalRole: created.user.globalRole,
      },
      tenants: [
        {
          tenantId: created.tenant._id.toString(),
          name: created.tenant.name,
          slug: created.tenant.slug,
          role: 'TENANT_ADMIN',
          status: created.tenant.status,
        },
      ],
    },
  };
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<{ jwtToken: string; payload: AuthUserResponse }> {
  const normalizedEmail = input.email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const validPassword = await bcrypt.compare(input.password, user.passwordHash);
  if (!validPassword) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const tenants = await getUserTenants(user._id.toString());
  const jwtToken = signSessionToken(user._id.toString(), user.globalRole, user.tokenVersion);

  return {
    jwtToken,
    payload: {
      user: {
        id: user._id.toString(),
        email: user.email,
        name: user.name,
        globalRole: user.globalRole,
      },
      tenants,
    },
  };
}

export async function logoutUser(userId: string): Promise<void> {
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}
