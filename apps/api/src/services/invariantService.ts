import { ClientSession } from 'mongoose';
import { CLUSTER_CONSTANTS } from '../config/constants.js';
import { Host } from '../models/Host.js';
import { VirtualMachine } from '../models/VirtualMachine.js';

export interface HostInvariantReport {
  hostId: string;
  valid: boolean;
  hostAllocatedVcpu: number;
  runningVmVcpuSum: number;
  hostAllocatedRamGb: number;
  runningVmRamGbSum: number;
  withinLimits: boolean;
}

export interface ClusterInvariantResult {
  valid: boolean;
  hostCount: number;
  hosts: HostInvariantReport[];
}

/**
 * Verifies that:
 * 1. Exactly 4 logical hosts exist.
 * 2. Each host's allocatedVcpu and allocatedRamGb are within [0, max].
 * 3. Each host's allocated counters exactly equal the sum of RUNNING VMs assigned to it.
 */
export async function verifyClusterResourceInvariants(
  session?: ClientSession
): Promise<ClusterInvariantResult> {
  const hosts = await Host.find({}, null, session ? { session } : undefined)
    .sort({ hostId: 1 })
    .lean();

  const runningAgg = await VirtualMachine.aggregate<{
    _id: string;
    totalVcpu: number;
    totalRamGb: number;
  }>([
    { $match: { status: 'RUNNING' } },
    {
      $group: {
        _id: '$hostId',
        totalVcpu: { $sum: '$vcpu' },
        totalRamGb: { $sum: '$ramGb' },
      },
    },
  ]).session(session ?? null);

  const runningMap = new Map(runningAgg.map((row) => [row._id, row]));

  const reports: HostInvariantReport[] = hosts.map((host) => {
    const running = runningMap.get(host.hostId);
    const runningVmVcpuSum = running?.totalVcpu ?? 0;
    const runningVmRamGbSum = running?.totalRamGb ?? 0;

    const withinLimits =
      host.allocatedVcpu >= 0 &&
      host.allocatedVcpu <= host.maxVcpu &&
      host.allocatedRamGb >= 0 &&
      host.allocatedRamGb <= host.maxRamGb;

    const matchesVcpu = host.allocatedVcpu === runningVmVcpuSum;
    const matchesRam = Math.abs(host.allocatedRamGb - runningVmRamGbSum) < 1e-6;

    return {
      hostId: host.hostId,
      valid: withinLimits && matchesVcpu && matchesRam,
      hostAllocatedVcpu: host.allocatedVcpu,
      runningVmVcpuSum,
      hostAllocatedRamGb: host.allocatedRamGb,
      runningVmRamGbSum,
      withinLimits,
    };
  });

  // Also ensure no orphaned RUNNING VMs reference a non-existent hostId
  const knownHostIds = new Set(hosts.map((h) => h.hostId));
  const hasOrphanedVms = runningAgg.some((row) => !knownHostIds.has(row._id));

  const valid =
    hosts.length === CLUSTER_CONSTANTS.HOST_COUNT &&
    !hasOrphanedVms &&
    reports.every((r) => r.valid);

  return {
    valid,
    hostCount: hosts.length,
    hosts: reports,
  };
}
