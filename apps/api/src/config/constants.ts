export const CLUSTER_CONSTANTS = {
  HOST_COUNT: 4,
  PHYSICAL_CPU_CORES: 16,
  CPU_OVERCOMMIT_RATIO: 1.5,
  MAX_VCPU_PER_HOST: 24,
  PHYSICAL_RAM_GB: 32,
  RAM_OVERCOMMIT_RATIO: 1.0,
  MAX_RAM_GB_PER_HOST: 32,
  MIN_VCPU: 1,
  MAX_VCPU: 24,
  MIN_RAM_GB: 0.5,
  MAX_RAM_GB: 32,
  RAM_STEP_GB: 0.5,
} as const;

export const BILLING_RATES_INR = {
  VCPU_PER_HOUR: 3.0,
  RAM_GB_PER_HOUR: 0.5,
} as const;

export const SCHEDULING_ALGORITHMS = ['BEST_FIT', 'FIRST_FIT'] as const;
export type SchedulingAlgorithm = (typeof SCHEDULING_ALGORITHMS)[number];

export const VM_STATUSES = ['RUNNING', 'STOPPED', 'TERMINATED'] as const;
export type VmStatus = (typeof VM_STATUSES)[number];

export const HOST_STATUSES = ['ONLINE', 'MAINTENANCE'] as const;
export type HostStatus = (typeof HOST_STATUSES)[number];

export const GLOBAL_ROLES = ['GLOBAL_ADMIN', 'USER'] as const;
export type GlobalRole = (typeof GLOBAL_ROLES)[number];

export const TENANT_ROLES = ['TENANT_ADMIN', 'TENANT_MEMBER', 'TENANT_VIEWER'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export interface OsImageSpec {
  id: string;
  name: string;
  family: string;
  minVcpu: number;
  minRamGb: number;
  description: string;
}

export const SUPPORTED_OS_IMAGES: readonly OsImageSpec[] = [
  {
    id: 'ubuntu-24.04-lts',
    name: 'Ubuntu 24.04 LTS',
    family: 'Linux / Debian',
    minVcpu: 1,
    minRamGb: 1,
    description: 'General-purpose simulated cloud LTS image',
  },
  {
    id: 'alpine-3.20',
    name: 'Alpine Linux 3.20',
    family: 'Linux / Lightweight',
    minVcpu: 1,
    minRamGb: 0.5,
    description: 'Ultra-compact container & microservice base image',
  },
  {
    id: 'debian-12-bookworm',
    name: 'Debian 12 (Bookworm)',
    family: 'Linux / Debian',
    minVcpu: 1,
    minRamGb: 1,
    description: 'Stable server distribution for backend workloads',
  },
  {
    id: 'rocky-9.4',
    name: 'Rocky Linux 9.4',
    family: 'Linux / RHEL',
    minVcpu: 2,
    minRamGb: 2,
    description: 'Enterprise RHEL-compatible compute image',
  },
  {
    id: 'windows-server-2022',
    name: 'Windows Server 2022 Core',
    family: 'Windows',
    minVcpu: 2,
    minRamGb: 4,
    description: 'Headless simulated Windows enterprise runtime',
  },
] as const;

export const SUPPORTED_OS_IMAGE_IDS = SUPPORTED_OS_IMAGES.map((img) => img.id);

export const INITIAL_HOSTS_SPEC = [
  { hostId: 'host-01', name: 'Compute Node Alpha', zone: 'nimbus-az-1' },
  { hostId: 'host-02', name: 'Compute Node Beta', zone: 'nimbus-az-1' },
  { hostId: 'host-03', name: 'Compute Node Gamma', zone: 'nimbus-az-2' },
  { hostId: 'host-04', name: 'Compute Node Delta', zone: 'nimbus-az-2' },
] as const;

export const AUTH_COOKIE_NAME = 'nimbus_session';
export const CSRF_COOKIE_NAME = 'nimbus_csrf';
