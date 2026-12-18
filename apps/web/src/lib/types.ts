export type SchedulingAlgorithm = 'BEST_FIT' | 'FIRST_FIT';
export type VmStatus = 'RUNNING' | 'STOPPED' | 'TERMINATED';
export type GlobalRole = 'GLOBAL_ADMIN' | 'USER';

export interface UserInfo {
  id: string;
  email: string;
  name: string;
  globalRole: GlobalRole;
}

export interface TenantInfo {
  tenantId: string;
  name: string;
  slug: string;
  role: string;
  status: string;
}

export interface HostVmSlot {
  id: string;
  name: string;
  tenantId: string;
  vcpu: number;
  ramGb: number;
  osImage: string;
  status: VmStatus;
  redacted: boolean;
}

export interface HostNode {
  hostId: string;
  name: string;
  zone: string;
  status: 'ONLINE' | 'MAINTENANCE';
  physicalCpuCores: number;
  cpuOvercommitRatio: number;
  maxVcpu: number;
  allocatedVcpu: number;
  freeVcpu: number;
  physicalRamGb: number;
  ramOvercommitRatio: number;
  maxRamGb: number;
  allocatedRamGb: number;
  freeRamGb: number;
  cpuUtilizationPct: number;
  ramUtilizationPct: number;
  runningVmCount: number;
  stoppedVmCount: number;
  vms: HostVmSlot[];
}

export interface ClusterSummary {
  totalHosts: number;
  onlineHosts: number;
  totalPhysicalCpu: number;
  totalMaxVcpu: number;
  allocatedVcpu: number;
  totalMaxRamGb: number;
  allocatedRamGb: number;
  runningVmCount: number;
}

export interface HostsResponse {
  schedulingAlgorithm: SchedulingAlgorithm;
  clusterSummary: ClusterSummary;
  hosts: HostNode[];
}

export interface VirtualMachineDto {
  id: string;
  name: string;
  tenantId: string;
  hostId: string;
  vcpu: number;
  ramGb: number;
  osImage: string;
  status: VmStatus;
  placementStrategyUsed: SchedulingAlgorithm;
  activeRunStartedAt: string | null;
  terminatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OsImageSpec {
  id: string;
  name: string;
  family: string;
  minVcpu: number;
  minRamGb: number;
  description: string;
}

export interface VmEventDto {
  id: string;
  vmId: string | null;
  tenantId: string | null;
  eventType: string;
  fromHostId: string | null;
  toHostId: string | null;
  algorithm: SchedulingAlgorithm | null;
  reason: string;
  createdAt: string;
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
  perVmBreakdown: Array<{
    vmId: string;
    vmName: string;
    status: VmStatus;
    hostId: string;
    vcpu: number;
    ramGb: number;
    hourlyRateInr: number;
    closedCostInr: number;
    liveCostInr: number;
    totalCostInr: number;
    totalRunHours: number;
  }>;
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
