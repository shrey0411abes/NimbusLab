import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { TENANT_ROLES } from '../config/constants.js';
import { withRetryableTransaction } from '../db/transactions.js';
import { assertTenantAccess, requireAuth } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { Tenant } from '../models/Tenant.js';
import { TenantMembership } from '../models/TenantMembership.js';
import { User } from '../models/User.js';
import { getUserTenants } from '../services/authService.js';
import { getTenantBill } from '../services/billingService.js';
import { AppError, sendSuccess } from '../utils/errors.js';

export const tenantRouter = Router();

tenantRouter.use(requireAuth);

const createTenantSchema = z.object({
  name: z.string().trim().min(2).max(60),
});

const addMemberSchema = z.object({
  email: z.string().email().max(120),
  role: z.enum(TENANT_ROLES),
});

tenantRouter.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!;
    if (auth.globalRole === 'GLOBAL_ADMIN') {
      const allTenants = await Tenant.find({}).sort({ createdAt: -1 }).lean();
      return sendSuccess(res, 200, {
        tenants: allTenants.map((t) => ({
          tenantId: t._id.toString(),
          name: t.name,
          slug: t.slug,
          status: t.status,
          role: 'GLOBAL_ADMIN',
        })),
      });
    }

    const tenants = await getUserTenants(auth.userId);
    return sendSuccess(res, 200, { tenants });
  } catch (err) {
    next(err);
  }
});

tenantRouter.post('/', requireCsrf, async (req, res, next) => {
  try {
    const auth = req.auth!;
    const { name } = createTenantSchema.parse(req.body);
    const baseSlug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    const slug = `${baseSlug || 'tenant'}-${Math.random().toString(36).slice(2, 6)}`;

    const created = await withRetryableTransaction(async (session) => {
      const [tenant] = await Tenant.create(
        [
          {
            name,
            slug,
            status: 'ACTIVE',
            createdBy: new mongoose.Types.ObjectId(auth.userId),
          },
        ],
        { session }
      );
      if (!tenant) {
        throw new AppError(500, 'TENANT_CREATE_FAILED', 'Unable to create tenant.');
      }

      await TenantMembership.create(
        [
          {
            tenantId: tenant._id,
            userId: new mongoose.Types.ObjectId(auth.userId),
            role: 'TENANT_ADMIN',
          },
        ],
        { session }
      );

      return tenant;
    });

    return sendSuccess(res, 201, {
      tenant: {
        tenantId: created._id.toString(),
        name: created.name,
        slug: created.slug,
        status: created.status,
        role: 'TENANT_ADMIN',
      },
    });
  } catch (err) {
    next(err);
  }
});

tenantRouter.get('/:id', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const tenantId = String(req.params.id ?? '');
    await assertTenantAccess(auth.userId, auth.globalRole, tenantId, TENANT_ROLES);

    const [tenant, memberships] = await Promise.all([
      Tenant.findById(tenantId).lean(),
      TenantMembership.find({ tenantId })
        .populate<{ userId: { _id: mongoose.Types.ObjectId; email: string; name: string } }>(
          'userId'
        )
        .lean(),
    ]);

    if (!tenant) {
      throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');
    }

    return sendSuccess(res, 200, {
      tenant: {
        tenantId: tenant._id.toString(),
        name: tenant.name,
        slug: tenant.slug,
        status: tenant.status,
        createdAt: tenant.createdAt.toISOString(),
      },
      members: memberships
        .filter((m) => m.userId && typeof m.userId === 'object')
        .map((m) => ({
          userId: m.userId._id.toString(),
          email: m.userId.email,
          name: m.userId.name,
          role: m.role,
        })),
    });
  } catch (err) {
    next(err);
  }
});

tenantRouter.post('/:id/members', requireCsrf, async (req, res, next) => {
  try {
    const auth = req.auth!;
    const tenantId = String(req.params.id ?? '');
    await assertTenantAccess(auth.userId, auth.globalRole, tenantId, ['TENANT_ADMIN']);

    const { email, role } = addMemberSchema.parse(req.body);
    const targetUser = await User.findOne({ email: email.toLowerCase().trim() }).lean();
    if (!targetUser) {
      throw new AppError(404, 'USER_NOT_FOUND', 'No registered user found with that email.');
    }

    const membership = await TenantMembership.findOneAndUpdate(
      { tenantId, userId: targetUser._id },
      { $set: { role } },
      { upsert: true, new: true }
    ).lean();

    return sendSuccess(res, 200, {
      member: {
        userId: targetUser._id.toString(),
        email: targetUser.email,
        name: targetUser.name,
        role: membership.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

tenantRouter.get('/:id/bill', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const tenantId = String(req.params.id ?? '');
    await assertTenantAccess(auth.userId, auth.globalRole, tenantId, TENANT_ROLES);

    const bill = await getTenantBill(tenantId);
    return sendSuccess(res, 200, bill);
  } catch (err) {
    next(err);
  }
});
