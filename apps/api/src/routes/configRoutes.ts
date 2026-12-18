import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  BILLING_RATES_INR,
  SCHEDULING_ALGORITHMS,
  SUPPORTED_OS_IMAGES,
  TENANT_ROLES,
} from '../config/constants.js';
import { withRetryableTransaction } from '../db/transactions.js';
import { assertTenantAccess, requireAuth, requireGlobalAdmin } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { TenantMembership } from '../models/TenantMembership.js';
import { VmEvent } from '../models/VMEvent.js';
import { sendSuccess } from '../utils/errors.js';

export const configRouter = Router();

const updateSchedulerSchema = z.object({
  schedulingAlgorithm: z.enum(SCHEDULING_ALGORITHMS),
});

configRouter.get('/images', (_req, res) => {
  return sendSuccess(res, 200, { images: SUPPORTED_OS_IMAGES });
});

configRouter.get('/config/scheduler', requireAuth, async (_req, res, next) => {
  try {
    const config = await SystemConfig.findById('global').lean();
    return sendSuccess(res, 200, {
      schedulingAlgorithm: config?.schedulingAlgorithm ?? 'BEST_FIT',
      billingRatesInr: {
        vcpuPerHour: config?.vcpuRatePerHourInr ?? BILLING_RATES_INR.VCPU_PER_HOUR,
        ramGbPerHour: config?.ramRatePerHourInr ?? BILLING_RATES_INR.RAM_GB_PER_HOUR,
      },
      updatedAt: config?.updatedAt ? config.updatedAt.toISOString() : null,
    });
  } catch (err) {
    next(err);
  }
});

configRouter.patch(
  '/config/scheduler',
  requireAuth,
  requireGlobalAdmin,
  requireCsrf,
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { schedulingAlgorithm } = updateSchedulerSchema.parse(req.body);

      const updated = await withRetryableTransaction(async (session) => {
        const current = await SystemConfig.findById('global').session(session).lean();
        const prevAlgo = current?.schedulingAlgorithm ?? 'BEST_FIT';

        const config = await SystemConfig.findOneAndUpdate(
          { _id: 'global' },
          {
            $set: {
              schedulingAlgorithm,
              updatedBy: new mongoose.Types.ObjectId(auth.userId),
            },
          },
          { new: true, upsert: true, session }
        );

        await VmEvent.create(
          [
            {
              vmId: null,
              tenantId: null,
              actorUserId: new mongoose.Types.ObjectId(auth.userId),
              eventType: 'SCHEDULER_UPDATED',
              fromHostId: null,
              toHostId: null,
              algorithm: schedulingAlgorithm,
              reason: `Cluster scheduling algorithm changed from ${prevAlgo} to ${schedulingAlgorithm}.`,
              metadata: { previousAlgorithm: prevAlgo, newAlgorithm: schedulingAlgorithm },
            },
          ],
          { session }
        );

        return config;
      });

      return sendSuccess(res, 200, {
        schedulingAlgorithm: updated.schedulingAlgorithm,
        updatedAt: updated.updatedAt.toISOString(),
      });
    } catch (err) {
      next(err);
    }
  }
);

configRouter.get('/events', requireAuth, async (req, res, next) => {
  try {
    const auth = req.auth!;
    const queryTenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId : undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));

    const filter: Record<string, unknown> = {};
    if (queryTenantId) {
      await assertTenantAccess(auth.userId, auth.globalRole, queryTenantId, TENANT_ROLES);
      filter.tenantId = new mongoose.Types.ObjectId(queryTenantId);
    } else if (auth.globalRole !== 'GLOBAL_ADMIN') {
      const memberships = await TenantMembership.find({ userId: auth.userId })
        .select('tenantId')
        .lean();
      filter.tenantId = { $in: memberships.map((m) => m.tenantId) };
    }

    const events = await VmEvent.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
    return sendSuccess(res, 200, {
      events: events.map((ev) => ({
        id: ev._id.toString(),
        vmId: ev.vmId ? ev.vmId.toString() : null,
        tenantId: ev.tenantId ? ev.tenantId.toString() : null,
        eventType: ev.eventType,
        fromHostId: ev.fromHostId,
        toHostId: ev.toHostId,
        algorithm: ev.algorithm,
        reason: ev.reason,
        createdAt: ev.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});
