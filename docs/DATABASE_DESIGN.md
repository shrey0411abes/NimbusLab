# NimbusLab — Database Design

> **Document Scope:** MongoDB Atlas M0 schema design, ER relationships, index strategy, atomic invariants, idempotent host initialization, and RBAC authorization mapping.

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    USERS ||--o{ TENANT_MEMBERSHIPS : "belongs to"
    TENANTS ||--o{ TENANT_MEMBERSHIPS : "has members"
    TENANTS ||--o{ VIRTUAL_MACHINES : "owns"
    HOSTS ||--o{ VIRTUAL_MACHINES : "hosts"
    VIRTUAL_MACHINES ||--o{ VM_EVENTS : "emits"
    VIRTUAL_MACHINES ||--o{ BILLING_RECORDS : "accrues"
    TENANTS ||--o{ BILLING_RECORDS : "billed to"
    USERS ||--o{ VM_EVENTS : "triggers"
```

---

## 2. Collection Schemas

### 2.1 `users`
| Field | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | PK | Unique user identifier |
| `email` | `String` | Required, unique, lowercase, trimmed | Login identifier |
| `name` | `String` | Required, min 2, max 80 | Display name |
| `passwordHash` | `String` | Required, `select: false` | bcrypt hash (cost 10) |
| `globalRole` | `String` | Enum: `'GLOBAL_ADMIN' \| 'USER'`, default `'USER'` | Cluster-level role |
| `tokenVersion` | `Number` | Default `0` | Incremented to revoke active JWTs |
| `createdAt` | `Date` | Auto | Creation timestamp |
| `updatedAt` | `Date` | Auto | Update timestamp |

**Indexes:** `{ email: 1 }` (unique).

---

### 2.2 `tenants`
| Field | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | PK | Unique tenant identifier |
| `name` | `String` | Required, min 2, max 60 | Tenant organization name |
| `slug` | `String` | Required, unique, lowercase kebab-case | URL-safe tenant slug |
| `status` | `String` | Enum: `'ACTIVE' \| 'SUSPENDED'`, default `'ACTIVE'` | Tenant operational status |
| `createdBy` | `ObjectId` | Ref `users`, required | Creator user ID |
| `createdAt` | `Date` | Auto | Creation timestamp |
| `updatedAt` | `Date` | Auto | Update timestamp |

**Indexes:** `{ slug: 1 }` (unique).

---

### 2.3 `tenant_memberships`
| Field | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | PK | Membership ID |
| `userId` | `ObjectId` | Ref `users`, required | Member user |
| `tenantId` | `ObjectId` | Ref `tenants`, required | Target tenant |
| `role` | `String` | Enum: `'TENANT_ADMIN' \| 'TENANT_MEMBER' \| 'TENANT_VIEWER'` | Scoped role within tenant |
| `createdAt` | `Date` | Auto | Joined timestamp |

**Indexes:**
- `{ tenantId: 1, userId: 1 }` (**unique** — prevents duplicate memberships).
- `{ userId: 1 }` (fast lookup of user's tenants on login/dashboard load).

---

### 2.4 `hosts` (Exactly 4 Logical Physical Hosts)
| Field | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | PK | Mongo ID |
| `hostId` | `String` | Required, unique (`'host-01'..'host-04'`) | Canonical logical host ID |
| `name` | `String` | Required (e.g., `'Nimbus Compute Node 01'`) | Human-readable label |
| `zone` | `String` | Required (e.g., `'ap-south-1a'`) | Simulated availability zone |
| `physicalCpuCores` | `Number` | Immutable `16` | Physical CPU cores |
| `cpuOvercommitRatio` | `Number` | Immutable `1.5` | CPU overcommit multiplier |
| `maxVcpu` | `Number` | Immutable `24` | `16 * 1.5` allocatable vCPUs |
| `physicalRamGb` | `Number` | Immutable `32` | Physical RAM in GB |
| `ramOvercommitRatio` | `Number` | Immutable `1.0` | No RAM overcommit allowed |
| `maxRamGb` | `Number` | Immutable `32` | Maximum allocatable RAM in GB |
| `allocatedVcpu` | `Number` | Required, min `0`, max `24`, default `0` | Currently consumed by `RUNNING` VMs |
| `allocatedRamGb` | `Number` | Required, min `0`, max `32`, default `0` | Currently consumed by `RUNNING` VMs |
| `status` | `String` | Enum: `'ONLINE' \| 'MAINTENANCE'`, default `'ONLINE'` | Host scheduling eligibility (`MAINTENANCE` toggle deferred to Phase 2) |
| `updatedAt` | `Date` | Auto | Last capacity mutation timestamp |

**Indexes:** `{ hostId: 1 }` (unique).

**Idempotent Initialization Pattern:**
```ts
const INITIAL_HOSTS = [
  { hostId: 'host-01', name: 'Compute Node Alpha', zone: 'nimbus-az-1', ... },
  { hostId: 'host-02', name: 'Compute Node Beta',  zone: 'nimbus-az-1', ... },
  { hostId: 'host-03', name: 'Compute Node Gamma', zone: 'nimbus-az-2', ... },
  { hostId: 'host-04', name: 'Compute Node Delta', zone: 'nimbus-az-2', ... },
];
// Run on startup:
await Promise.all(
  INITIAL_HOSTS.map((h) =>
    Host.updateOne({ hostId: h.hostId }, { $setOnInsert: h }, { upsert: true })
  )
);
```
Because `$setOnInsert` only writes on initial insert and `hostId` has a unique index, repeated restarts or parallel instance boots will **never** create a 5th host or overwrite live `allocatedVcpu`/`allocatedRamGb`.

---

### 2.5 `virtual_machines`
| Field | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | PK | Unique VM identifier |
| `name` | `String` | Required, 2..64 chars | VM hostname/display label |
| `tenantId` | `ObjectId` | Ref `tenants`, required | Owning tenant (mandatory isolation key) |
| `hostId` | `String` | Required (`'host-01'..'host-04'`) | Currently assigned host (retained when `STOPPED`) |
| `vcpu` | `Number` | Required, integer `1..24` | Allocated vCPUs (strictly integer `1–24`) |
| `ramGb` | `Number` | Required, `0.5..32` (step `0.5`) | Allocated RAM in GB (`0.5` GB increments) |
| `osImage` | `String` | Enum of supported OS IDs, required | Selected OS image |
| `status` | `String` | Enum: `'RUNNING' \| 'STOPPED' \| 'TERMINATED'` | Current lifecycle state |
| `placementStrategyUsed` | `String` | Enum: `'BEST_FIT' \| 'FIRST_FIT'` | Algorithm that placed the VM |
| `activeRunStartedAt` | `Date \| null` | UTC timestamp; non-null iff `status === 'RUNNING'` | UTC anchor for real-time billing accrual (`STOPPED` accrues `₹0/hr`) |
| `terminatedAt` | `Date \| null` | Set when `status === 'TERMINATED'` | Termination timestamp |
| `createdBy` | `ObjectId` | Ref `users`, required | User who provisioned the VM |
| `createdAt` | `Date` | Auto | Creation timestamp |
| `updatedAt` | `Date` | Auto | Last state transition timestamp |

**Indexes:**
- `{ tenantId: 1, status: 1, createdAt: -1 }` (tenant VM list & billing queries).
- `{ hostId: 1, status: 1 }` (host detail view & reconciliation checks).
- `{ tenantId: 1, name: 1 }` (optional fast search; allow duplicate names across tenants, or unique active name per tenant via partial unique index `{ tenantId: 1, name: 1 }` where `status != 'TERMINATED'`).

---

### 2.6 `vm_events` (Immutable Operational Audit Log)
| Field | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | PK | Event ID |
| `vmId` | `ObjectId \| null` | Ref `virtual_machines` | Target VM (`null` for cluster config events) |
| `tenantId` | `ObjectId \| null` | Ref `tenants` | Tenant scope (`null` for cluster-wide events) |
| `actorUserId` | `ObjectId` | Ref `users`, required | User who initiated action |
| `eventType` | `String` | Enum (see below) | Event classification |
| `fromHostId` | `String \| null` | Optional | Previous host (restart relocation / migration) |
| `toHostId` | `String \| null` | Optional | Target/assigned host |
| `algorithm` | `String \| null` | `'BEST_FIT' \| 'FIRST_FIT' \| null` | Scheduler active at event time |
| `reason` | `String` | Required | Human-readable explanation (e.g. `"Original host-01 lacked 4 GB RAM; Best-Fit placed on host-03"`) |
| `metadata` | `Mixed` | Optional JSON | Snapshot of `{ vcpu, ramGb, oldAlgorithm, newAlgorithm }` |
| `createdAt` | `Date` | Auto, immutable | Event timestamp |

**Event Types:**
`VM_CREATED`, `VM_STARTED`, `VM_STOPPED`, `VM_RELOCATED_ON_START`, `VM_TERMINATED`, `VM_MIGRATED` (Phase 2), `PLACEMENT_REJECTED`, `SCHEDULER_UPDATED`, `HOST_STATUS_UPDATED`.

**Indexes:**
- `{ tenantId: 1, createdAt: -1 }` (tenant activity feed).
- `{ vmId: 1, createdAt: -1 }` (per-VM timeline).
- `{ createdAt: -1 }` (global admin activity stream).

---

### 2.7 `billing_records` (Closed Running Intervals)
| Field | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `_id` | `ObjectId` | PK | Ledger entry ID |
| `tenantId` | `ObjectId` | Ref `tenants`, required | Billed tenant |
| `vmId` | `ObjectId` | Ref `virtual_machines`, required | Source VM |
| `vmName` | `String` | Required | Snapshot of VM name at billing time |
| `vcpu` | `Number` | Required | Snapshot of vCPU during interval |
| `ramGb` | `Number` | Required | Snapshot of RAM GB during interval |
| `startedAt` | `Date` | Required | Interval start |
| `endedAt` | `Date` | Required | Interval end (`>= startedAt`) |
| `durationMs` | `Number` | Required | `endedAt - startedAt` |
| `vcpuRateInr` | `Number` | Immutable `3.0` | Rate snapshot (`₹3/vCPU-hr`) |
| `ramRateInr` | `Number` | Immutable `0.5` | Rate snapshot (`₹0.50/GB RAM-hr`) |
| `vcpuCostInr` | `Number` | Required | Calculated CPU charge |
| `ramCostInr` | `Number` | Required | Calculated RAM charge |
| `totalCostInr` | `Number` | Required | `vcpuCostInr + ramCostInr` |
| `createdAt` | `Date` | Auto | Ledger write timestamp |

**Indexes:**
- `{ tenantId: 1, endedAt: -1 }` (fast tenant invoice aggregation).
- `{ vmId: 1, startedAt: 1 }` (per-VM interval history).

---

### 2.8 `system_config` (Singleton Control Plane Configuration)
| Field | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `_id` | `String` | Fixed `'global'` | Singleton document key |
| `schedulingAlgorithm` | `String` | Enum: `'BEST_FIT' \| 'FIRST_FIT'`, default `'BEST_FIT'` | Active cluster placement policy |
| `vcpuRatePerHourInr` | `Number` | Default `3.0` | Billing rate constant |
| `ramRatePerHourInr` | `Number` | Default `0.5` | Billing rate constant |
| `updatedBy` | `ObjectId \| null` | Ref `users` | Last admin who changed config |
| `updatedAt` | `Date` | Auto | Update timestamp |

---

## 3. Role-Based Access Control (RBAC) & Tenant Isolation Matrix

| Action / Resource | `GLOBAL_ADMIN` | `TENANT_ADMIN` | `TENANT_MEMBER` | `TENANT_VIEWER` |
| :--- | :---: | :---: | :---: | :---: |
| View cluster host capacities (`GET /api/hosts`) | Full (all VMs visible) | Own VMs + anonymized others | Own VMs + anonymized others | Own VMs + anonymized others |
| Switch scheduling algorithm (`BEST_FIT` / `FIRST_FIT`) | **Yes** | No (`403`) | No (`403`) | No (`403`) |
| Toggle host `ONLINE` / `MAINTENANCE` *(Phase 2)* | **Yes** | No (`403`) | No (`403`) | No (`403`) |
| Live-migrate VM between hosts (Phase 2) | **Yes** (any) | Own tenant VMs | No (`403`) | No (`403`) |
| Create / Start / Stop / Terminate VM in own tenant | **Yes** | **Yes** | **Yes** | No (`403`) |
| Access another tenant's VMs, events, or bill | **Yes** | **No (`403`)** | **No (`403`)** | **No (`403`)** |
| Manage tenant members & roles | **Yes** | Own tenant only | No (`403`) | No (`403`) |
| View own tenant bill (`GET /api/tenants/:id/bill`) | **Yes** | **Yes** | **Yes** | **Yes** |

### Consistency Reconciliation Invariant
Every host's `allocatedVcpu` and `allocatedRamGb` must **always** equal the exact sum of `vcpu` and `ramGb` across all `virtual_machines` where `{ hostId: host.hostId, status: 'RUNNING' }` (`STOPPED` and `TERMINATED` VMs contribute `0`).

Because host capacity updates, VM state transitions, closed `billing_records`, and `vm_events` all execute inside a **single retryable MongoDB ACID transaction**, partial state updates are impossible. Additionally, we implement an explicit `verifyClusterResourceInvariants()` service check (verified on `/health/ready` and in automated integration tests) that asserts zero drift between `hosts` counters and `RUNNING` VM aggregations.
