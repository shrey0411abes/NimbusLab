import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  CLUSTER_CONSTANTS,
  SUPPORTED_OS_IMAGE_IDS,
  TENANT_ROLES,
  VM_STATUSES,
} from '../config/constants.js';
import { assertTenantAccess, requireAuth } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { TenantMembership } from '../models/TenantMembership.js';
import { VmEvent } from '../models/VMEvent.js';
import { IVirtualMachine, VirtualMachine } from '../models/VirtualMachine.js';
import {
  executeVmLifecycleAction,
  provisionVm,
} from '../services/vmLifecycleService.js';
import { AppError, sendSuccess } from '../utils/errors.js';

export const vmRouter = Router();

vmRouter.use(requireAuth);

const createVmSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9 _.-]*$/, 'VM name must start with a letter or digit.'),
  tenantId: z.string().min(1),
  vcpu: z
    .number()
    .int('vCPU must be an integer.')
    .min(CLUSTER_CONSTANTS.MIN_VCPU)
    .max(CLUSTER_CONSTANTS.MAX_VCPU),
  ramGb: z
    .number()
    .min(CLUSTER_CONSTANTS.MIN_RAM_GB)
    .max(CLUSTER_CONSTANTS.MAX_RAM_GB)
    .refine(
      (v) => Number.isFinite(v) && Math.abs(v * 2 - Math.round(v * 2)) < 1e-9,
      'RAM must be in 0.5 GB increments.'
    ),
  osImage: z.enum(SUPPORTED_OS_IMAGE_IDS as [string, ...string[]]),
});

const patchVmSchema = z.object({
  action: z.enum(['start', 'stop', 'terminate']),
});

function serializeVm(vm: IVirtualMachine | (Omit<IVirtualMachine, keyof mongoose.Document> & { _id: mongoose.Types.ObjectId })) {
  return {
    id: vm._id.toString(),
    name: vm.name,
    tenantId: vm.tenantId.toString(),
    hostId: vm.hostId,
    vcpu: vm.vcpu,
    ramGb: vm.ramGb,
    osImage: vm.osImage,
    status: vm.status,
    placementStrategyUsed: vm.placementStrategyUsed,
    activeRunStartedAt: vm.activeRunStartedAt ? vm.activeRunStartedAt.toISOString() : null,
    terminatedAt: vm.terminatedAt ? vm.terminatedAt.toISOString() : null,
    createdAt: vm.createdAt.toISOString(),
    updatedAt: vm.updatedAt.toISOString(),
  };
}

vmRouter.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const queryTenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId : undefined;
    const queryStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    const queryHostId = typeof req.query.hostId === 'string' ? req.query.hostId : undefined;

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

    if (queryStatus) {
      if (!VM_STATUSES.includes(queryStatus as (typeof VM_STATUSES)[number])) {
        throw new AppError(400, 'INVALID_STATUS_FILTER', 'Invalid VM status filter.');
      }
      filter.status = queryStatus;
    }

    if (queryHostId) {
      filter.hostId = queryHostId;
    }

    const vms = await VirtualMachine.find(filter).sort({ createdAt: -1 }).lean();
    return sendSuccess(res, 200, {
      vms: vms.map((vm) => serializeVm(vm)),
    });
  } catch (err) {
    next(err);
  }
});

vmRouter.post('/', requireCsrf, async (req, res, next) => {
  try {
    const auth = req.auth!;
    const parsed = createVmSchema.parse(req.body);

    await assertTenantAccess(auth.userId, auth.globalRole, parsed.tenantId, [
      'TENANT_ADMIN',
      'TENANT_MEMBER',
    ]);

    const { vm, placementDecision } = await provisionVm({
      ...parsed,
      actorUserId: auth.userId,
    });

    return sendSuccess(res, 201, {
      vm: serializeVm(vm),
      placementDecision,
    });
  } catch (err) {
    next(err);
  }
});

vmRouter.get('/:id', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const vmId = String(req.params.id ?? '');
    if (!mongoose.isValidObjectId(vmId)) {
      throw new AppError(400, 'INVALID_VM_ID', 'Invalid VM identifier.');
    }

    const vm = await VirtualMachine.findById(vmId).lean();
    if (!vm) {
      throw new AppError(404, 'VM_NOT_FOUND', 'Virtual machine not found.');
    }

    await assertTenantAccess(
      auth.userId,
      auth.globalRole,
      vm.tenantId.toString(),
      TENANT_ROLES
    );

    const events = await VmEvent.find({ vmId: vm._id }).sort({ createdAt: -1 }).limit(30).lean();

    return sendSuccess(res, 200, {
      vm: serializeVm(vm),
      events: events.map((ev) => ({
        id: ev._id.toString(),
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

vmRouter.patch('/:id', requireCsrf, async (req, res, next) => {
  try {
    const auth = req.auth!;
    const vmId = String(req.params.id ?? '');
    if (!mongoose.isValidObjectId(vmId)) {
      throw new AppError(400, 'INVALID_VM_ID', 'Invalid VM identifier.');
    }

    const existingVm = await VirtualMachine.findById(vmId).lean();
    if (!existingVm) {
      throw new AppError(404, 'VM_NOT_FOUND', 'Virtual machine not found.');
    }

    await assertTenantAccess(auth.userId, auth.globalRole, existingVm.tenantId.toString(), [
      'TENANT_ADMIN',
      'TENANT_MEMBER',
    ]);

    const { action } = patchVmSchema.parse(req.body);
    const result = await executeVmLifecycleAction({
      vmId,
      action,
      actorUserId: auth.userId,
    });

    return sendSuccess(res, 200, {
      vm: serializeVm(result.vm),
      message: result.message,
      ...(result.relocatedFromHostId
        ? { relocatedFromHostId: result.relocatedFromHostId }
        : {}),
    });
  } catch (err) {
    next(err);
  }
});
