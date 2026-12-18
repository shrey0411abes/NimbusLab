import { CLUSTER_CONSTANTS, SchedulingAlgorithm } from '../config/constants.js';
import { IHost } from '../models/Host.js';

export interface HostCapacitySnapshot {
  hostId: string;
  name: string;
  zone: string;
  status: string;
  maxVcpu: number;
  allocatedVcpu: number;
  maxRamGb: number;
  allocatedRamGb: number;
}

export interface HostCandidateEvaluation {
  hostId: string;
  eligible: boolean;
  freeVcpu: number;
  freeRamGb: number;
  remainingScore: number | null;
  reason: string;
}

export function toCapacitySnapshot(host: Pick<
  IHost,
  'hostId' | 'name' | 'zone' | 'status' | 'maxVcpu' | 'allocatedVcpu' | 'maxRamGb' | 'allocatedRamGb'
>): HostCapacitySnapshot {
  return {
    hostId: host.hostId,
    name: host.name,
    zone: host.zone,
    status: host.status,
    maxVcpu: host.maxVcpu,
    allocatedVcpu: host.allocatedVcpu,
    maxRamGb: host.maxRamGb,
    allocatedRamGb: host.allocatedRamGb,
  };
}

export function evaluateHostEligibility(
  hosts: HostCapacitySnapshot[],
  reqVcpu: number,
  reqRamGb: number
): HostCandidateEvaluation[] {
  return [...hosts]
    .sort((a, b) => a.hostId.localeCompare(b.hostId))
    .map((host) => {
      const freeVcpu = host.maxVcpu - host.allocatedVcpu;
      const freeRamGb = Number((host.maxRamGb - host.allocatedRamGb).toFixed(4));

      if (host.status !== 'ONLINE') {
        return {
          hostId: host.hostId,
          eligible: false,
          freeVcpu,
          freeRamGb,
          remainingScore: null,
          reason: `Host status is ${host.status}`,
        };
      }

      const cpuOk = freeVcpu >= reqVcpu;
      const ramOk = freeRamGb + 1e-9 >= reqRamGb;

      if (!cpuOk || !ramOk) {
        const deficits: string[] = [];
        if (!cpuOk) deficits.push(`Insufficient vCPU (need ${reqVcpu}, free ${freeVcpu})`);
        if (!ramOk) deficits.push(`Insufficient RAM (need ${reqRamGb} GB, free ${freeRamGb} GB)`);
        return {
          hostId: host.hostId,
          eligible: false,
          freeVcpu,
          freeRamGb,
          remainingScore: null,
          reason: deficits.join('; '),
        };
      }

      const remCpuNorm = (freeVcpu - reqVcpu) / host.maxVcpu;
      const remRamNorm = (freeRamGb - reqRamGb) / host.maxRamGb;
      const remainingScore = Number((remCpuNorm + remRamNorm).toFixed(9));

      return {
        hostId: host.hostId,
        eligible: true,
        freeVcpu,
        freeRamGb,
        remainingScore,
        reason: `Eligible (${freeVcpu - reqVcpu} vCPU, ${Number((freeRamGb - reqRamGb).toFixed(2))} GB RAM remaining after placement)`,
      };
    });
}

/**
 * Ranks eligible hosts according to BEST_FIT or FIRST_FIT.
 * Returns ordered candidate hosts (best/first choice at index 0).
 */
export function rankHostCandidates(
  hosts: HostCapacitySnapshot[],
  reqVcpu: number,
  reqRamGb: number,
  algorithm: SchedulingAlgorithm
): {
  rankedHosts: HostCapacitySnapshot[];
  evaluations: HostCandidateEvaluation[];
} {
  const evaluations = evaluateHostEligibility(hosts, reqVcpu, reqRamGb);
  const evalMap = new Map(evaluations.map((e) => [e.hostId, e]));

  const eligibleHosts = hosts.filter((h) => evalMap.get(h.hostId)?.eligible);

  if (algorithm === 'FIRST_FIT') {
    eligibleHosts.sort((a, b) => a.hostId.localeCompare(b.hostId));
  } else {
    // BEST_FIT: lowest remaining normalized capacity score, deterministic hostId tie-break
    eligibleHosts.sort((a, b) => {
      const scoreA = evalMap.get(a.hostId)?.remainingScore ?? Number.POSITIVE_INFINITY;
      const scoreB = evalMap.get(b.hostId)?.remainingScore ?? Number.POSITIVE_INFINITY;
      if (Math.abs(scoreA - scoreB) > 1e-9) {
        return scoreA - scoreB;
      }
      return a.hostId.localeCompare(b.hostId);
    });
  }

  return {
    rankedHosts: eligibleHosts,
    evaluations,
  };
}

export function validateRequestedResources(vcpu: number, ramGb: number): string | null {
  if (!Number.isInteger(vcpu) || vcpu < CLUSTER_CONSTANTS.MIN_VCPU || vcpu > CLUSTER_CONSTANTS.MAX_VCPU) {
    return `Requested vCPU (${vcpu}) must be an integer between ${CLUSTER_CONSTANTS.MIN_VCPU} and ${CLUSTER_CONSTANTS.MAX_VCPU}.`;
  }
  if (
    !Number.isFinite(ramGb) ||
    ramGb < CLUSTER_CONSTANTS.MIN_RAM_GB ||
    ramGb > CLUSTER_CONSTANTS.MAX_RAM_GB ||
    Math.abs(ramGb * 2 - Math.round(ramGb * 2)) > 1e-9
  ) {
    return `Requested RAM (${ramGb} GB) must be in 0.5 GB increments between ${CLUSTER_CONSTANTS.MIN_RAM_GB} and ${CLUSTER_CONSTANTS.MAX_RAM_GB} GB.`;
  }
  return null;
}
