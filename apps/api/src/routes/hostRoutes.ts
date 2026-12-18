import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { Host } from '../models/Host.js';
import { SystemConfig } from '../models/SystemConfig.js';
import { TenantMembership } from '../models/TenantMembership.js';
import { VirtualMachine } from '../models/VirtualMachine.js';
import { AppError, sendSuccess } from '../utils/errors.js';

export const hostRouter = Router();

hostRouter.use(requireAuth);

async function buildHostPayload(hostIds?: string[], userId?: string, isGlobalAdmin?: boolean) {
  const hostFilter = hostIds ? { hostId: { $in: hostIds } } : {};
  const [hosts, config, activeVms, memberships] = await Promise.all([
    Host.find(hostFilter).sort({ hostId: 1 }).lean(),
    SystemConfig.findById('global').lean(),
    VirtualMachine.find({
      ...(hostIds ? { hostId: { $in: hostIds } } : {}),
      status: { $in: ['RUNNING', 'STOPPED'] },
    })
      .sort({ createdAt: -1 })
      .lean(),
    !isGlobalAdmin && userId
      ? TenantMembership.find({ userId }).select('tenantId').lean()
      : Promise.resolve([]),
  ]);

  const allowedTenantIds = new Set(memberships.map((m) => m.tenantId.toString()));

  const enrichedHosts = hosts.map((host) => {
    const hostVms = activeVms.filter((vm) => vm.hostId === host.hostId);
    const runningVmCount = hostVms.filter((vm) => vm.status === 'RUNNING').length;
    const stoppedVmCount = hostVms.filter((vm) => vm.status === 'STOPPED').length;

    const scopedVms = hostVms.map((vm) => {
      const canInspect = Boolean(isGlobalAdmin) || allowedTenantIds.has(vm.tenantId.toString());
      if (canInspect) {
        return {
          id: vm._id.toString(),
          name: vm.name,
          tenantId: vm.tenantId.toString(),
          vcpu: vm.vcpu,
          ramGb: vm.ramGb,
          osImage: vm.osImage,
          status: vm.status,
          redacted: false,
        };
      }
      return {
        id: 'redacted',
        name: 'External Tenant Workload',
        tenantId: 'redacted',
        vcpu: vm.vcpu,
        ramGb: vm.ramGb,
        osImage: 'redacted',
        status: vm.status,
        redacted: true,
      };
    });

    const freeVcpu = host.maxVcpu - host.allocatedVcpu;
    const freeRamGb = Number((host.maxRamGb - host.allocatedRamGb).toFixed(2));

    return {
      hostId: host.hostId,
      name: host.name,
      zone: host.zone,
      status: host.status,
      physicalCpuCores: host.physicalCpuCores,
      cpuOvercommitRatio: host.cpuOvercommitRatio,
      maxVcpu: host.maxVcpu,
      allocatedVcpu: host.allocatedVcpu,
      freeVcpu,
      physicalRamGb: host.physicalRamGb,
      ramOvercommitRatio: host.ramOvercommitRatio,
      maxRamGb: host.maxRamGb,
      allocatedRamGb: host.allocatedRamGb,
      freeRamGb,
      cpuUtilizationPct: Number(((host.allocatedVcpu / host.maxVcpu) * 100).toFixed(1)),
      ramUtilizationPct: Number(((host.allocatedRamGb / host.maxRamGb) * 100).toFixed(1)),
      runningVmCount,
      stoppedVmCount,
      vms: scopedVms,
    };
  });

  return {
    schedulingAlgorithm: config?.schedulingAlgorithm ?? 'BEST_FIT',
    hosts: enrichedHosts,
  };
}

hostRouter.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const isGlobalAdmin = auth.globalRole === 'GLOBAL_ADMIN';
    const { schedulingAlgorithm, hosts } = await buildHostPayload(
      undefined,
      auth.userId,
      isGlobalAdmin
    );

    const clusterSummary = hosts.reduce(
      (acc, h) => {
        acc.totalHosts += 1;
        if (h.status === 'ONLINE') acc.onlineHosts += 1;
        acc.totalPhysicalCpu += h.physicalCpuCores;
        acc.totalMaxVcpu += h.maxVcpu;
        acc.allocatedVcpu += h.allocatedVcpu;
        acc.totalMaxRamGb += h.maxRamGb;
        acc.allocatedRamGb = Number((acc.allocatedRamGb + h.allocatedRamGb).toFixed(2));
        acc.runningVmCount += h.runningVmCount;
        return acc;
      },
      {
        totalHosts: 0,
        onlineHosts: 0,
        totalPhysicalCpu: 0,
        totalMaxVcpu: 0,
        allocatedVcpu: 0,
        totalMaxRamGb: 0,
        allocatedRamGb: 0,
        runningVmCount: 0,
      }
    );

    return sendSuccess(res, 200, {
      schedulingAlgorithm,
      clusterSummary,
      hosts,
    });
  } catch (err) {
    next(err);
  }
});

hostRouter.get('/:hostId', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const hostId = req.params.hostId!;
    const isGlobalAdmin = auth.globalRole === 'GLOBAL_ADMIN';
    const { schedulingAlgorithm, hosts } = await buildHostPayload(
      [hostId],
      auth.userId,
      isGlobalAdmin
    );

    const host = hosts[0];
    if (!host) {
      throw new AppError(404, 'HOST_NOT_FOUND', `Logical host '${hostId}' not found.`);
    }

    return sendSuccess(res, 200, { schedulingAlgorithm, host });
  } catch (err) {
    next(err);
  }
});
