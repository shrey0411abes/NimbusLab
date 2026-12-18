import mongoose from 'mongoose';
import {
  BILLING_RATES_INR,
  SchedulingAlgorithm,
  SUPPORTED_OS_IMAGE_IDS,
} from '../config/constants.js';
import { withRetryableTransaction } from '../db/transactions.js';
import { BillingRecord } from '../models/BillingRecord.js';
import { Host } from '../models/Host.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { Tenant } from '../models/Tenant.js';
import { VmEvent } from '../models/VMEvent.js';
import { IVirtualMachine, VirtualMachine } from '../models/VirtualMachine.js';
import { AppError } from '../utils/errors.js';
import { computeIntervalCharges } from './billingService.js';
import {
  HostCandidateEvaluation,
  rankHostCandidates,
  toCapacitySnapshot,
  validateRequestedResources,
} from './schedulerService.js';

export interface ProvisionVmInput {
  name: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  osImage: string;
  actorUserId: string;
}

export interface PlacementDecision {
  algorithm: SchedulingAlgorithm;
  selectedHostId: string;
  reason: string;
  candidatesEvaluated: HostCandidateEvaluation[];
}

async function tryReserveHostSlot(
  hostId: string,
  reqVcpu: number,
  reqRamGb: number,
  session: mongoose.ClientSession
) {
  return Host.findOneAndUpdate(
    {
      hostId,
      status: 'ONLINE',
      $expr: {
        $and: [
          { $lte: [{ $add: ['$allocatedVcpu', reqVcpu] }, '$maxVcpu'] },
          { $lte: [{ $add: ['$allocatedRamGb', reqRamGb] }, '$maxRamGb'] },
        ],
      },
    },
    {
      $inc: { allocatedVcpu: reqVcpu, allocatedRamGb: reqRamGb },
    },
    { new: true, session }
  );
}

async function logRejectedPlacementSafely(params: {
  vmId?: mongoose.Types.ObjectId | null;
  tenantId: mongoose.Types.ObjectId;
  actorUserId: string;
  algorithm: SchedulingAlgorithm;
  reason: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await VmEvent.create({
      vmId: params.vmId ?? null,
      tenantId: params.tenantId,
      actorUserId: new mongoose.Types.ObjectId(params.actorUserId),
      eventType: 'PLACEMENT_REJECTED',
      fromHostId: null,
      toHostId: null,
      algorithm: params.algorithm,
      reason: params.reason,
      metadata: params.metadata,
    });
  } catch {
    // Audit logging for rejected attempts must not mask the 409 capacity response
  }
}

export async function provisionVm(input: ProvisionVmInput): Promise<{
  vm: IVirtualMachine;
  placementDecision: PlacementDecision;
}> {
  const resourceError = validateRequestedResources(input.vcpu, input.ramGb);
  if (resourceError) {
    throw new AppError(422, 'INVALID_RESOURCE_SPEC', resourceError);
  }

  if (!SUPPORTED_OS_IMAGE_IDS.includes(input.osImage)) {
    throw new AppError(422, 'INVALID_OS_IMAGE', `Unsupported OS image: ${input.osImage}`);
  }

  if (!mongoose.isValidObjectId(input.tenantId)) {
    throw new AppError(400, 'INVALID_TENANT_ID', 'Invalid tenant identifier.');
  }

  const tenant = await Tenant.findById(input.tenantId).lean();
  if (!tenant || tenant.status !== 'ACTIVE') {
    throw new AppError(404, 'TENANT_NOT_FOUND', 'Active tenant workspace not found.');
  }

  let rejectedMeta: {
    algorithm: SchedulingAlgorithm;
    evaluations: HostCandidateEvaluation[];
    reason: string;
  } | null = null;

  try {
    const result = await withRetryableTransaction(async (session) => {
      const [config, hosts] = await Promise.all([
        SystemConfig.findById('global').session(session).lean(),
        Host.find({}).sort({ hostId: 1 }).session(session).lean(),
      ]);

      const algorithm: SchedulingAlgorithm = config?.schedulingAlgorithm ?? 'BEST_FIT';
      const snapshots = hosts.map(toCapacitySnapshot);
      const { rankedHosts, evaluations } = rankHostCandidates(
        snapshots,
        input.vcpu,
        input.ramGb,
        algorithm
      );

      if (rankedHosts.length === 0) {
        const reason = `No online host can accommodate ${input.vcpu} vCPU and ${input.ramGb} GB RAM.`;
        rejectedMeta = { algorithm, evaluations, reason };
        throw new AppError(409, 'INSUFFICIENT_CLUSTER_CAPACITY', reason, {
          requested: { vcpu: input.vcpu, ramGb: input.ramGb },
          algorithm,
          hostDeficits: evaluations,
        });
      }

      let reservedHost = null;
      for (const candidate of rankedHosts) {
        reservedHost = await tryReserveHostSlot(
          candidate.hostId,
          input.vcpu,
          input.ramGb,
          session
        );
        if (reservedHost) break;
      }

      if (!reservedHost) {
        const reason = `Concurrent allocation exhausted candidate capacity for ${input.vcpu} vCPU and ${input.ramGb} GB RAM.`;
        rejectedMeta = { algorithm, evaluations, reason };
        throw new AppError(409, 'INSUFFICIENT_CLUSTER_CAPACITY', reason, {
          requested: { vcpu: input.vcpu, ramGb: input.ramGb },
          algorithm,
          hostDeficits: evaluations,
        });
      }

      const nowUtc = new Date();
      const [vm] = await VirtualMachine.create(
        [
          {
            name: input.name.trim(),
            tenantId: tenant._id,
            hostId: reservedHost.hostId,
            vcpu: input.vcpu,
            ramGb: input.ramGb,
            osImage: input.osImage,
            status: 'RUNNING',
            placementStrategyUsed: algorithm,
            activeRunStartedAt: nowUtc,
            terminatedAt: null,
            createdBy: new mongoose.Types.ObjectId(input.actorUserId),
          },
        ],
        { session }
      );

      if (!vm) {
        throw new AppError(500, 'VM_CREATE_FAILED', 'Failed to persist virtual machine.');
      }

      const selectedEval = evaluations.find((e) => e.hostId === reservedHost.hostId);
      const reason = `${algorithm} placed VM on ${reservedHost.hostId}: ${selectedEval?.reason ?? 'capacity reserved'}`;

      await VmEvent.create(
        [
          {
            vmId: vm._id,
            tenantId: tenant._id,
            actorUserId: new mongoose.Types.ObjectId(input.actorUserId),
            eventType: 'VM_CREATED',
            fromHostId: null,
            toHostId: reservedHost.hostId,
            algorithm,
            reason,
            metadata: {
              vcpu: vm.vcpu,
              ramGb: vm.ramGb,
              osImage: vm.osImage,
            },
          },
        ],
        { session }
      );

      return {
        vm,
        placementDecision: {
          algorithm,
          selectedHostId: reservedHost.hostId,
          reason,
          candidatesEvaluated: evaluations,
        },
      };
    });

    return result;
  } catch (err) {
    if (rejectedMeta && err instanceof AppError && err.statusCode === 409) {
      const meta: {
        algorithm: SchedulingAlgorithm;
        evaluations: HostCandidateEvaluation[];
        reason: string;
      } = rejectedMeta;
      await logRejectedPlacementSafely({
        tenantId: tenant._id,
        actorUserId: input.actorUserId,
        algorithm: meta.algorithm,
        reason: meta.reason,
        metadata: { vcpu: input.vcpu, ramGb: input.ramGb, osImage: input.osImage },
      });
    }
    throw err;
  }
}

export type VmLifecycleAction = 'start' | 'stop' | 'terminate';

export async function executeVmLifecycleAction(params: {
  vmId: string;
  action: VmLifecycleAction;
  actorUserId: string;
}): Promise<{
  vm: IVirtualMachine;
  message: string;
  relocatedFromHostId?: string;
}> {
  if (!mongoose.isValidObjectId(params.vmId)) {
    throw new AppError(400, 'INVALID_VM_ID', 'Invalid VM identifier.');
  }

  let rejectedInfo: {
    vmId: mongoose.Types.ObjectId;
    tenantId: mongoose.Types.ObjectId;
    algorithm: SchedulingAlgorithm;
    reason: string;
    evaluations: HostCandidateEvaluation[];
  } | null = null;

  try {
    return await withRetryableTransaction(async (session) => {
      const vm = await VirtualMachine.findById(params.vmId).session(session);
      if (!vm) {
        throw new AppError(404, 'VM_NOT_FOUND', 'Virtual machine not found.');
      }

      if (vm.status === 'TERMINATED') {
        throw new AppError(
          409,
          'VM_ALREADY_TERMINATED',
          'Terminated virtual machines cannot be modified or restarted.'
        );
      }

      const nowUtc = new Date();
      const actorObjId = new mongoose.Types.ObjectId(params.actorUserId);

      if (params.action === 'stop') {
        if (vm.status !== 'RUNNING') {
          throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Only RUNNING VMs can be stopped.');
        }

        const released = await Host.findOneAndUpdate(
          {
            hostId: vm.hostId,
            allocatedVcpu: { $gte: vm.vcpu },
            allocatedRamGb: { $gte: vm.ramGb },
          },
          { $inc: { allocatedVcpu: -vm.vcpu, allocatedRamGb: -vm.ramGb } },
          { new: true, session }
        );

        if (!released) {
          throw new AppError(
            500,
            'HOST_DEALLOCATION_INVARIANT_ERROR',
            `Host ${vm.hostId} allocation counter could not release VM resources.`
          );
        }

        if (vm.activeRunStartedAt) {
          const charges = computeIntervalCharges(vm.vcpu, vm.ramGb, vm.activeRunStartedAt, nowUtc);
          await BillingRecord.create(
            [
              {
                tenantId: vm.tenantId,
                vmId: vm._id,
                vmName: vm.name,
                vcpu: vm.vcpu,
                ramGb: vm.ramGb,
                startedAt: vm.activeRunStartedAt,
                endedAt: nowUtc,
                durationMs: charges.durationMs,
                vcpuRateInr: BILLING_RATES_INR.VCPU_PER_HOUR,
                ramRateInr: BILLING_RATES_INR.RAM_GB_PER_HOUR,
                vcpuCostInr: charges.vcpuCostInr,
                ramCostInr: charges.ramCostInr,
                totalCostInr: charges.totalCostInr,
              },
            ],
            { session }
          );
        }

        vm.status = 'STOPPED';
        vm.activeRunStartedAt = null;
        await vm.save({ session });

        const reason = `Stopped VM on ${vm.hostId}; released ${vm.vcpu} vCPU and ${vm.ramGb} GB RAM (₹0/hr while stopped).`;
        await VmEvent.create(
          [
            {
              vmId: vm._id,
              tenantId: vm.tenantId,
              actorUserId: actorObjId,
              eventType: 'VM_STOPPED',
              fromHostId: vm.hostId,
              toHostId: vm.hostId,
              algorithm: null,
              reason,
              metadata: { vcpu: vm.vcpu, ramGb: vm.ramGb },
            },
          ],
          { session }
        );

        return { vm, message: reason };
      }

      if (params.action === 'terminate') {
        const wasRunning = vm.status === 'RUNNING';
        if (wasRunning) {
          const released = await Host.findOneAndUpdate(
            {
              hostId: vm.hostId,
              allocatedVcpu: { $gte: vm.vcpu },
              allocatedRamGb: { $gte: vm.ramGb },
            },
            { $inc: { allocatedVcpu: -vm.vcpu, allocatedRamGb: -vm.ramGb } },
            { new: true, session }
          );

          if (!released) {
            throw new AppError(
              500,
              'HOST_DEALLOCATION_INVARIANT_ERROR',
              `Host ${vm.hostId} allocation counter could not release VM resources.`
            );
          }

          if (vm.activeRunStartedAt) {
            const charges = computeIntervalCharges(
              vm.vcpu,
              vm.ramGb,
              vm.activeRunStartedAt,
              nowUtc
            );
            await BillingRecord.create(
              [
                {
                  tenantId: vm.tenantId,
                  vmId: vm._id,
                  vmName: vm.name,
                  vcpu: vm.vcpu,
                  ramGb: vm.ramGb,
                  startedAt: vm.activeRunStartedAt,
                  endedAt: nowUtc,
                  durationMs: charges.durationMs,
                  vcpuRateInr: BILLING_RATES_INR.VCPU_PER_HOUR,
                  ramRateInr: BILLING_RATES_INR.RAM_GB_PER_HOUR,
                  vcpuCostInr: charges.vcpuCostInr,
                  ramCostInr: charges.ramCostInr,
                  totalCostInr: charges.totalCostInr,
                },
              ],
              { session }
            );
          }
        }

        vm.status = 'TERMINATED';
        vm.activeRunStartedAt = null;
        vm.terminatedAt = nowUtc;
        await vm.save({ session });

        const reason = wasRunning
          ? `Terminated RUNNING VM on ${vm.hostId}; released ${vm.vcpu} vCPU and ${vm.ramGb} GB RAM.`
          : `Terminated STOPPED VM (assigned host ${vm.hostId}; no active resources were held).`;

        await VmEvent.create(
          [
            {
              vmId: vm._id,
              tenantId: vm.tenantId,
              actorUserId: actorObjId,
              eventType: 'VM_TERMINATED',
              fromHostId: vm.hostId,
              toHostId: null,
              algorithm: null,
              reason,
              metadata: { wasRunning, vcpu: vm.vcpu, ramGb: vm.ramGb },
            },
          ],
          { session }
        );

        return { vm, message: reason };
      }

      // action === 'start' (STOPPED -> RUNNING)
      if (vm.status !== 'STOPPED') {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Only STOPPED VMs can be started.');
      }

      const originalHostId = vm.hostId;
      // Step 1: Attempt placement on original host first
      const originalReserved = await tryReserveHostSlot(
        originalHostId,
        vm.vcpu,
        vm.ramGb,
        session
      );

      if (originalReserved) {
        vm.status = 'RUNNING';
        vm.activeRunStartedAt = nowUtc;
        await vm.save({ session });

        const reason = `Restarted VM on original host ${originalHostId}.`;
        await VmEvent.create(
          [
            {
              vmId: vm._id,
              tenantId: vm.tenantId,
              actorUserId: actorObjId,
              eventType: 'VM_STARTED',
              fromHostId: originalHostId,
              toHostId: originalHostId,
              algorithm: null,
              reason,
              metadata: { vcpu: vm.vcpu, ramGb: vm.ramGb },
            },
          ],
          { session }
        );

        return { vm, message: reason };
      }

      // Step 2: Original host lacks capacity -> evaluate remaining hosts via active scheduler
      const [config, hosts] = await Promise.all([
        SystemConfig.findById('global').session(session).lean(),
        Host.find({}).sort({ hostId: 1 }).session(session).lean(),
      ]);

      const algorithm: SchedulingAlgorithm = config?.schedulingAlgorithm ?? 'BEST_FIT';
      const remainingHosts = hosts
        .filter((h) => h.hostId !== originalHostId)
        .map(toCapacitySnapshot);

      const { rankedHosts, evaluations } = rankHostCandidates(
        remainingHosts,
        vm.vcpu,
        vm.ramGb,
        algorithm
      );

      let fallbackReserved = null;
      for (const candidate of rankedHosts) {
        fallbackReserved = await tryReserveHostSlot(
          candidate.hostId,
          vm.vcpu,
          vm.ramGb,
          session
        );
        if (fallbackReserved) break;
      }

      if (!fallbackReserved) {
        const allEvaluations = rankHostCandidates(
          hosts.map(toCapacitySnapshot),
          vm.vcpu,
          vm.ramGb,
          algorithm
        ).evaluations;
        const reason = `Cannot restart VM (${vm.vcpu} vCPU, ${vm.ramGb} GB RAM): original host ${originalHostId} lacks capacity and no other online host can accommodate it.`;
        rejectedInfo = {
          vmId: vm._id,
          tenantId: vm.tenantId,
          algorithm,
          reason,
          evaluations: allEvaluations,
        };
        throw new AppError(409, 'INSUFFICIENT_CLUSTER_CAPACITY', reason, {
          originalHostId,
          requested: { vcpu: vm.vcpu, ramGb: vm.ramGb },
          algorithm,
          hostDeficits: allEvaluations,
        });
      }

      vm.hostId = fallbackReserved.hostId;
      vm.status = 'RUNNING';
      vm.placementStrategyUsed = algorithm;
      vm.activeRunStartedAt = nowUtc;
      await vm.save({ session });

      const reason = `Original host ${originalHostId} lacked capacity; ${algorithm} automatically relocated and started VM on ${fallbackReserved.hostId}.`;
      await VmEvent.create(
        [
          {
            vmId: vm._id,
            tenantId: vm.tenantId,
            actorUserId: actorObjId,
            eventType: 'VM_RELOCATED_ON_START',
            fromHostId: originalHostId,
            toHostId: fallbackReserved.hostId,
            algorithm,
            reason,
            metadata: { vcpu: vm.vcpu, ramGb: vm.ramGb, evaluations },
          },
        ],
        { session }
      );

      return {
        vm,
        message: reason,
        relocatedFromHostId: originalHostId,
      };
    });
  } catch (err) {
    if (rejectedInfo && err instanceof AppError && err.statusCode === 409) {
      const info: {
        vmId: mongoose.Types.ObjectId;
        tenantId: mongoose.Types.ObjectId;
        algorithm: SchedulingAlgorithm;
        reason: string;
        evaluations: HostCandidateEvaluation[];
      } = rejectedInfo;
      await logRejectedPlacementSafely({
        vmId: info.vmId,
        tenantId: info.tenantId,
        actorUserId: params.actorUserId,
        algorithm: info.algorithm,
        reason: info.reason,
        metadata: { hostDeficits: info.evaluations },
      });
    }
    throw err;
  }
}
