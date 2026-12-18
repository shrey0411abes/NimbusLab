import {
  BILLING_RATES_INR,
  CLUSTER_CONSTANTS,
  INITIAL_HOSTS_SPEC,
} from '../config/constants.js';
import { Host } from '../models/Host.js';
import { SystemConfig } from '../models/SystemConfig.js';

/**
 * Safely and idempotently initializes the 4 logical physical hosts and global
 * system_config singleton without overwriting existing runtime allocations.
 */
export async function seedInfrastructure(): Promise<void> {
  await Promise.all(
    INITIAL_HOSTS_SPEC.map((spec) =>
      Host.updateOne(
        { hostId: spec.hostId },
        {
          $setOnInsert: {
            hostId: spec.hostId,
            name: spec.name,
            zone: spec.zone,
            physicalCpuCores: CLUSTER_CONSTANTS.PHYSICAL_CPU_CORES,
            cpuOvercommitRatio: CLUSTER_CONSTANTS.CPU_OVERCOMMIT_RATIO,
            maxVcpu: CLUSTER_CONSTANTS.MAX_VCPU_PER_HOST,
            physicalRamGb: CLUSTER_CONSTANTS.PHYSICAL_RAM_GB,
            ramOvercommitRatio: CLUSTER_CONSTANTS.RAM_OVERCOMMIT_RATIO,
            maxRamGb: CLUSTER_CONSTANTS.MAX_RAM_GB_PER_HOST,
            allocatedVcpu: 0,
            allocatedRamGb: 0,
            status: 'ONLINE',
          },
        },
        { upsert: true }
      )
    )
  );

  await SystemConfig.updateOne(
    { _id: 'global' },
    {
      $setOnInsert: {
        _id: 'global',
        schedulingAlgorithm: 'BEST_FIT',
        vcpuRatePerHourInr: BILLING_RATES_INR.VCPU_PER_HOUR,
        ramRatePerHourInr: BILLING_RATES_INR.RAM_GB_PER_HOUR,
        updatedBy: null,
      },
    },
    { upsert: true }
  );
}
