import mongoose from 'mongoose';
import { BILLING_RATES_INR } from '../config/constants.js';
import { BillingRecord } from '../models/BillingRecord.js';
import { Tenant } from '../models/Tenant.js';
import { VirtualMachine } from '../models/VirtualMachine.js';
import { AppError } from '../utils/errors.js';

const MS_PER_HOUR = 3_600_000;

export function roundInr(amount: number): number {
  return Math.round(amount * 10000) / 10000;
}

export function computeIntervalCharges(
  vcpu: number,
  ramGb: number,
  startedAt: Date,
  endedAt: Date,
  vcpuRateInr: number = BILLING_RATES_INR.VCPU_PER_HOUR,
  ramRateInr: number = BILLING_RATES_INR.RAM_GB_PER_HOUR
): {
  durationMs: number;
  vcpuCostInr: number;
  ramCostInr: number;
  totalCostInr: number;
} {
  const durationMs = Math.max(0, endedAt.getTime() - startedAt.getTime());
  const durationHours = durationMs / MS_PER_HOUR;

  const vcpuCostInr = roundInr(vcpu * vcpuRateInr * durationHours);
  const ramCostInr = roundInr(ramGb * ramRateInr * durationHours);
  const totalCostInr = roundInr(vcpuCostInr + ramCostInr);

  return {
    durationMs,
    vcpuCostInr,
    ramCostInr,
    totalCostInr,
  };
}

export interface VmBillingLine {
  vmId: string;
  vmName: string;
  status: string;
  hostId: string;
  vcpu: number;
  ramGb: number;
  hourlyRateInr: number;
  closedCostInr: number;
  liveCostInr: number;
  totalCostInr: number;
  totalRunHours: number;
}

export interface TenantBillReport {
  tenantId: string;
  tenantName: string;
  currency: 'INR';
  simulated: true;
  rates: {
    vcpuPerHourInr: number;
    ramGbPerHourInr: number;
  };
  calculatedAt: string;
  summary: {
    closedChargesInr: number;
    liveAccruingChargesInr: number;
    totalChargesInr: number;
    runningVmCount: number;
    hourlyBurnRateInr: number;
  };
  perVmBreakdown: VmBillingLine[];
  recentLedgerEntries: Array<{
    id: string;
    vmId: string;
    vmName: string;
    vcpu: number;
    ramGb: number;
    startedAt: string;
    endedAt: string;
    durationMs: number;
    totalCostInr: number;
  }>;
}

export async function getTenantBill(tenantId: string): Promise<TenantBillReport> {
  if (!mongoose.isValidObjectId(tenantId)) {
    throw new AppError(400, 'INVALID_TENANT_ID', 'Invalid tenant identifier.');
  }

  const tenant = await Tenant.findById(tenantId).lean();
  if (!tenant) {
    throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');
  }

  const nowUtc = new Date();
  const [vms, closedAgg, recentRecords] = await Promise.all([
    VirtualMachine.find({ tenantId }).sort({ createdAt: -1 }).lean(),
    BillingRecord.aggregate<{
      _id: mongoose.Types.ObjectId;
      closedCostInr: number;
      closedDurationMs: number;
    }>([
      { $match: { tenantId: new mongoose.Types.ObjectId(tenantId) } },
      {
        $group: {
          _id: '$vmId',
          closedCostInr: { $sum: '$totalCostInr' },
          closedDurationMs: { $sum: '$durationMs' },
        },
      },
    ]),
    BillingRecord.find({ tenantId }).sort({ endedAt: -1 }).limit(25).lean(),
  ]);

  const closedByVm = new Map(closedAgg.map((row) => [row._id.toString(), row]));

  let closedChargesInr = 0;
  let liveAccruingChargesInr = 0;
  let runningVmCount = 0;
  let hourlyBurnRateInr = 0;

  const perVmBreakdown: VmBillingLine[] = vms.map((vm) => {
    const vmIdStr = vm._id.toString();
    const closed = closedByVm.get(vmIdStr);
    const closedCostInr = roundInr(closed?.closedCostInr ?? 0);
    const closedDurationMs = closed?.closedDurationMs ?? 0;

    let liveCostInr = 0;
    let liveDurationMs = 0;

    // Only RUNNING VMs accrue billing; STOPPED and TERMINATED VMs accrue ₹0/hr.
    if (vm.status === 'RUNNING' && vm.activeRunStartedAt) {
      runningVmCount += 1;
      const live = computeIntervalCharges(vm.vcpu, vm.ramGb, vm.activeRunStartedAt, nowUtc);
      liveCostInr = live.totalCostInr;
      liveDurationMs = live.durationMs;
      hourlyBurnRateInr = roundInr(
        hourlyBurnRateInr +
          vm.vcpu * BILLING_RATES_INR.VCPU_PER_HOUR +
          vm.ramGb * BILLING_RATES_INR.RAM_GB_PER_HOUR
      );
    }

    closedChargesInr = roundInr(closedChargesInr + closedCostInr);
    liveAccruingChargesInr = roundInr(liveAccruingChargesInr + liveCostInr);

    const hourlyRateInr =
      vm.status === 'RUNNING'
        ? roundInr(
            vm.vcpu * BILLING_RATES_INR.VCPU_PER_HOUR + vm.ramGb * BILLING_RATES_INR.RAM_GB_PER_HOUR
          )
        : 0;

    return {
      vmId: vmIdStr,
      vmName: vm.name,
      status: vm.status,
      hostId: vm.hostId,
      vcpu: vm.vcpu,
      ramGb: vm.ramGb,
      hourlyRateInr,
      closedCostInr,
      liveCostInr,
      totalCostInr: roundInr(closedCostInr + liveCostInr),
      totalRunHours: roundInr((closedDurationMs + liveDurationMs) / MS_PER_HOUR),
    };
  });

  return {
    tenantId: tenant._id.toString(),
    tenantName: tenant.name,
    currency: 'INR',
    simulated: true,
    rates: {
      vcpuPerHourInr: BILLING_RATES_INR.VCPU_PER_HOUR,
      ramGbPerHourInr: BILLING_RATES_INR.RAM_GB_PER_HOUR,
    },
    calculatedAt: nowUtc.toISOString(),
    summary: {
      closedChargesInr,
      liveAccruingChargesInr,
      totalChargesInr: roundInr(closedChargesInr + liveAccruingChargesInr),
      runningVmCount,
      hourlyBurnRateInr,
    },
    perVmBreakdown,
    recentLedgerEntries: recentRecords.map((rec) => ({
      id: rec._id.toString(),
      vmId: rec.vmId.toString(),
      vmName: rec.vmName,
      vcpu: rec.vcpu,
      ramGb: rec.ramGb,
      startedAt: rec.startedAt.toISOString(),
      endedAt: rec.endedAt.toISOString(),
      durationMs: rec.durationMs,
      totalCostInr: rec.totalCostInr,
    })),
  };
}
