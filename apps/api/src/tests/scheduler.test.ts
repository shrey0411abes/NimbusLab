import { describe, expect, it } from 'vitest';
import { computeIntervalCharges } from '../services/billingService.js';
import {
  HostCapacitySnapshot,
  rankHostCandidates,
  validateRequestedResources,
} from '../services/schedulerService.js';

function makeHost(
  hostId: string,
  allocatedVcpu: number,
  allocatedRamGb: number,
  status: 'ONLINE' | 'MAINTENANCE' = 'ONLINE'
): HostCapacitySnapshot {
  return {
    hostId,
    name: hostId,
    zone: 'nimbus-az-1',
    status,
    maxVcpu: 24,
    allocatedVcpu,
    maxRamGb: 32,
    allocatedRamGb,
  };
}

describe('Scheduler & Billing Unit Tests', () => {
  it('Best-Fit chooses the host with tightest remaining normalized capacity', () => {
    const hosts = [
      makeHost('host-01', 4, 8), // free: 20 vCPU, 24 GB
      makeHost('host-02', 16, 24), // free: 8 vCPU, 8 GB -> tightest fit for 4 vCPU, 4 GB!
      makeHost('host-03', 0, 0), // free: 24 vCPU, 32 GB
      makeHost('host-04', 22, 30), // free: 2 vCPU, 2 GB -> ineligible
    ];

    const { rankedHosts } = rankHostCandidates(hosts, 4, 4, 'BEST_FIT');
    expect(rankedHosts.map((h) => h.hostId)).toEqual(['host-02', 'host-01', 'host-03']);
  });

  it('First-Fit chooses the lowest-ID eligible host', () => {
    const hosts = [
      makeHost('host-01', 22, 30), // ineligible
      makeHost('host-02', 4, 8), // eligible -> first fit!
      makeHost('host-03', 16, 24), // tighter, but comes after host-02
      makeHost('host-04', 0, 0),
    ];

    const { rankedHosts } = rankHostCandidates(hosts, 4, 4, 'FIRST_FIT');
    expect(rankedHosts.map((h) => h.hostId)).toEqual(['host-02', 'host-03', 'host-04']);
  });

  it('Best-Fit breaks ties deterministically by hostId ascending', () => {
    const hosts = [
      makeHost('host-04', 8, 8),
      makeHost('host-02', 8, 8),
      makeHost('host-03', 0, 0),
      makeHost('host-01', 24, 32),
    ];

    const { rankedHosts } = rankHostCandidates(hosts, 4, 4, 'BEST_FIT');
    expect(rankedHosts[0]?.hostId).toBe('host-02');
  });

  it('validates vCPU integers (1-24) and RAM 0.5 GB steps (0.5-32)', () => {
    expect(validateRequestedResources(1, 0.5)).toBeNull();
    expect(validateRequestedResources(24, 32)).toBeNull();
    expect(validateRequestedResources(0, 4)).not.toBeNull();
    expect(validateRequestedResources(25, 4)).not.toBeNull();
    expect(validateRequestedResources(2.5, 4)).not.toBeNull();
    expect(validateRequestedResources(2, 0.25)).not.toBeNull();
    expect(validateRequestedResources(2, 32.5)).not.toBeNull();
  });

  it('computes precise UTC elapsed-time INR billing (₹3/vCPU-hr + ₹0.50/GB RAM-hr)', () => {
    const start = new Date('2026-12-18T10:00:00.000Z');
    const end = new Date('2026-12-18T12:30:00.000Z'); // 2.5 hours
    // 4 vCPU * 3 * 2.5 = ₹30.00; 8 GB * 0.5 * 2.5 = ₹10.00; Total = ₹40.00
    const charges = computeIntervalCharges(4, 8, start, end);
    expect(charges.durationMs).toBe(2.5 * 3_600_000);
    expect(charges.vcpuCostInr).toBe(30);
    expect(charges.ramCostInr).toBe(10);
    expect(charges.totalCostInr).toBe(40);
  });
});
