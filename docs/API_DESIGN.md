# NimbusLab — REST API Design

> **Document Scope:** Complete REST endpoint contract, request/response envelopes, validation rules, HTTP status codes, and scheduling placement details.

---

## 1. Conventions & Standard Envelopes

### Base URL & Versioning
All application endpoints are rooted under `/api` (plus `/health` at the service root for platform probes).

### Standard Success Envelope
All timestamps are UTC ISO-8601 strings, and `meta.simulated: true` explicitly identifies simulated infrastructure data:
```json
{
  "success": true,
  "data": { ... },
  "meta": {
    "simulated": true,
    "timestamp": "2026-12-18T05:30:00.000Z"
  }
}
```

### Standard Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_CLUSTER_CAPACITY",
    "message": "No host can accommodate 12 vCPU and 20 GB RAM.",
    "details": {
      "requested": { "vcpu": 12, "ramGb": 20 },
      "hostDeficits": [
        { "hostId": "host-01", "freeVcpu": 8, "freeRamGb": 16, "reason": "Insufficient RAM (need 20 GB, free 16 GB)" }
      ]
    }
  }
}
```

### HTTP Status Code Policy
| Code | Meaning | When Used |
| :--- | :--- | :--- |
| `200` | OK | Successful GET, PATCH, lifecycle action, or config update |
| `201` | Created | Successful registration, tenant creation, or VM provisioning |
| `400` | Bad Request | Malformed JSON, invalid ObjectId format |
| `401` | Unauthorized | Missing, expired, or invalid JWT |
| `403` | Forbidden | Valid JWT, but insufficient role or cross-tenant IDOR attempt |
| `404` | Not Found | Target VM, tenant, or host does not exist |
| `409` | Conflict | Invalid state transition (e.g., starting a `TERMINATED` VM) or insufficient cluster capacity |
| `422` | Unprocessable Entity | Zod validation failure (e.g., `vcpu: 30` exceeds per-host max `24`, `ramGb: 0`) |
| `429` | Too Many Requests | Rate limit exceeded |
| `503` | Service Unavailable | Database disconnected during `/health` |

---

## 2. Endpoint Reference

### 2.1 Liveness & Readiness Probes *(Separated)*
#### `GET /health` *(Public — Application Liveness)*
Fast non-blocking liveness probe confirming the Express process is running and responsive (does not block on database I/O).
- **200 Response:**
```json
{
  "status": "ok",
  "service": "nimbuslab-control-plane",
  "simulated": true,
  "uptimeSeconds": 1420,
  "timestamp": "2026-12-18T05:30:00.000Z"
}
```

#### `GET /health/ready` *(Public — Database & Cluster Readiness)*
Verifies MongoDB Atlas connectivity (`ping`), confirms all 4 logical hosts and `system_config` are initialized, and confirms host allocation invariants match `RUNNING` VM records.
- **200 Response (Ready) / 503 Response (Not Ready):**
```json
{
  "status": "ready",
  "simulated": true,
  "database": "connected",
  "hostsInitialized": 4,
  "invariantsVerified": true,
  "schedulingAlgorithm": "BEST_FIT",
  "timestamp": "2026-12-18T05:30:00.000Z"
}
```

---

### 2.2 Authentication & CSRF (`/api/auth`)
Authentication uses **HttpOnly, Secure cookies** (`nimbus_session`) paired with **CSRF double-submit protection** (`X-CSRF-Token` header required on all `POST`/`PATCH`/`PUT`/`DELETE` routes).

| Method | Path | Auth / CSRF | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/csrf` | Public | Issues CSRF cookie + returns `{ csrfToken }` for browser clients |
| `POST` | `/api/auth/register` | Public + CSRF | Register user + auto-create personal default tenant (`TENANT_ADMIN`); sets auth cookie |
| `POST` | `/api/auth/login` | Public + CSRF | Authenticate email/password → sets HttpOnly auth cookie + returns user & tenants |
| `GET` | `/api/auth/me` | Cookie Auth | Current user profile, `globalRole` (separate from tenant roles), and `tenants` list |
| `POST` | `/api/auth/logout` | Cookie + CSRF | Increments `tokenVersion` and clears auth cookie |

---

### 2.3 Tenant Management (`/api/tenants`)
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/tenants` | Cookie Auth | Lists tenants the user belongs to (all tenants if `GLOBAL_ADMIN`) |
| `POST` | `/api/tenants` | Cookie + CSRF | Create a new tenant workspace (creator becomes `TENANT_ADMIN`) |
| `GET` | `/api/tenants/:id` | Member (Cookie) | Tenant details + member list |
| `POST` | `/api/tenants/:id/members` | Tenant Admin + CSRF | Add existing user by email with role (`TENANT_ADMIN \| TENANT_MEMBER \| TENANT_VIEWER`) |
| `GET` | `/api/tenants/:id/bill` | **Required** (Member) | Usage-based billing summary & per-VM itemized breakdown (UTC) |

#### Detailed Contract: `GET /api/tenants/:id/bill`
- **Authorization:** Requires membership in tenant `:id` (or `GLOBAL_ADMIN`). Cross-tenant requests return `403`.
- **Query Params (Optional):** `?from=ISO_DATE&to=ISO_DATE`
- **200 Response:**
```json
{
  "success": true,
  "data": {
    "tenantId": "6762...",
    "tenantName": "Acme Cloud",
    "currency": "INR",
    "rates": { "vcpuPerHourInr": 3.0, "ramGbPerHourInr": 0.5 },
    "calculatedAt": "2026-12-18T06:00:00.000Z",
    "summary": {
      "closedChargesInr": 18.45,
      "liveAccruingChargesInr": 4.25,
      "totalChargesInr": 22.70,
      "runningVmCount": 2,
      "hourlyBurnRateInr": 17.00
    },
    "perVmBreakdown": [
      {
        "vmId": "6763...",
        "vmName": "api-worker-01",
        "status": "RUNNING",
        "vcpu": 2,
        "ramGb": 4,
        "hourlyRateInr": 8.00,
        "closedCostInr": 12.00,
        "liveCostInr": 2.50,
        "totalCostInr": 14.50,
        "totalRunHours": 1.8125
      }
    ],
    "recentLedgerEntries": [ ... ]
  }
}
```

---

### 2.4 Infrastructure & Hosts (`/api/hosts`)
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/hosts` | **Required** (Cookie Auth) | Returns all 4 simulated hosts with capacity, utilization %, and scoped VM summary |
| `GET` | `/api/hosts/:hostId` | Cookie Auth | Single host deep-dive (`host-01`..`host-04`) |
| `PATCH` | `/api/hosts/:hostId/status` | Global Admin + CSRF | *(Phase 2)* Toggle `ONLINE` ↔ `MAINTENANCE` |

#### Detailed Contract: `GET /api/hosts`
- **Tenant Redaction:** Every authenticated user sees exact physical & allocated metrics for all 4 hosts (`allocatedVcpu`, `maxVcpu`, `allocatedRamGb`, `maxRamGb`). For the `vms` array on each host:
  - `GLOBAL_ADMIN`: sees all VMs on the host.
  - Standard user: sees full objects for VMs belonging to their tenants, plus anonymized slots (`{ redacted: true, label: "External Tenant", vcpu, ramGb, status }`) for other tenants' VMs so utilization visuals stay accurate without leaking tenant secrets.
- **200 Response:**
```json
{
  "success": true,
  "data": {
    "schedulingAlgorithm": "BEST_FIT",
    "clusterSummary": {
      "totalHosts": 4,
      "onlineHosts": 4,
      "totalPhysicalCpu": 64,
      "totalMaxVcpu": 96,
      "allocatedVcpu": 20,
      "totalMaxRamGb": 128,
      "allocatedRamGb": 36
    },
    "hosts": [
      {
        "hostId": "host-01",
        "name": "Compute Node Alpha",
        "zone": "nimbus-az-1",
        "status": "ONLINE",
        "physicalCpuCores": 16,
        "cpuOvercommitRatio": 1.5,
        "maxVcpu": 24,
        "allocatedVcpu": 8,
        "freeVcpu": 16,
        "physicalRamGb": 32,
        "maxRamGb": 32,
        "allocatedRamGb": 12,
        "freeRamGb": 20,
        "cpuUtilizationPct": 33.3,
        "ramUtilizationPct": 37.5,
        "runningVmCount": 2,
        "vms": [ ... ]
      }
    ]
  }
}
```

---

### 2.5 Virtual Machines (`/api/vms`)
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/vms` | Cookie Auth | List VMs (filtered by `?tenantId=`, `?status=`, `?hostId=`; enforced to user's tenants unless `GLOBAL_ADMIN`) |
| `POST` | `/api/vms` | **Required** (Member+ & CSRF) | Provision a new VM using active scheduler |
| `GET` | `/api/vms/:id` | Tenant Member+ | Fetch VM details + its lifecycle events |
| `PATCH` | `/api/vms/:id` | **Required** (Member+ & CSRF) | Execute lifecycle action (`start`, `stop`, `terminate`) or Phase 2 `migrate` |

#### Detailed Contract: `POST /api/vms`
- **Request Body (Zod Validated):**
```json
{
  "name": "ml-inference-01",
  "tenantId": "6762...",
  "vcpu": 4,
  "ramGb": 8,
  "osImage": "ubuntu-24.04-lts"
}
```
- **Validation Rules:**
  - `name`: string, 2–64 chars, alphanumeric + `-` / `_` / space.
  - `vcpu`: integer, `1 <= vcpu <= 24` (`Number.isInteger(vcpu)`).
  - `ramGb`: number, `0.5 <= ramGb <= 32`, strictly a multiple of `0.5` (`Math.round(ramGb * 2) === ramGb * 2`).
  - `osImage`: must match one of the supported OS images (`ubuntu-24.04-lts`, `alpine-3.20`, `debian-12-bookworm`, `rocky-9.4`, `windows-server-2022`).
  - `tenantId`: valid ObjectId; caller must hold `TENANT_ADMIN` or `TENANT_MEMBER` in that tenant (or `GLOBAL_ADMIN`).
- **201 Response:**
```json
{
  "success": true,
  "data": {
    "vm": {
      "_id": "6763...",
      "name": "ml-inference-01",
      "tenantId": "6762...",
      "hostId": "host-02",
      "vcpu": 4,
      "ramGb": 8,
      "osImage": "ubuntu-24.04-lts",
      "status": "RUNNING",
      "placementStrategyUsed": "BEST_FIT",
      "activeRunStartedAt": "2026-12-18T06:01:00.000Z"
    },
    "placementDecision": {
      "algorithm": "BEST_FIT",
      "selectedHostId": "host-02",
      "reason": "Best-Fit selected host-02 (lowest post-allocation free score: 12 vCPU, 16 GB RAM remaining).",
      "candidatesEvaluated": [ ... ]
    }
  }
}
```

#### Detailed Contract: `PATCH /api/vms/:id`
- **Request Body (Discriminated Union):**
  - `{ "action": "stop" }` — Allowed from `RUNNING`. Atomically releases host CPU/RAM, closes active billing interval in UTC, logs `VM_STOPPED`, sets `STOPPED`, keeps `hostId`. (`STOPPED` VMs accrue `₹0/hr`).
  - `{ "action": "start" }` — Allowed from `STOPPED`. Checks original `hostId`; if full or `MAINTENANCE`, runs active scheduler (`BEST_FIT` / `FIRST_FIT`) across remaining `ONLINE` hosts. If placed on a new host, logs `VM_RELOCATED_ON_START`. If no host fits, returns `409 Conflict`.
  - `{ "action": "terminate" }` — Allowed from `RUNNING` or `STOPPED`. Releases CPU/RAM & closes billing if `RUNNING`; sets `TERMINATED`. Attempting any action on a `TERMINATED` VM returns `409 Conflict`.
  - `{ "action": "migrate", "targetHostId": "host-04" }` *(Phase 2)* — Allowed from `RUNNING` (or `STOPPED` cold migrate) by `GLOBAL_ADMIN` or `TENANT_ADMIN`. Verifies `targetHostId` is `ONLINE`, `!== vm.hostId`, and has free capacity; atomically decrements source host and increments target host inside one MongoDB ACID transaction without interrupting billing continuity.

---

### 2.6 Cluster Configuration, Telemetry & Events
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/config/scheduler` | Cookie Auth | Current scheduling algorithm & billing rates |
| `PATCH` | `/api/config/scheduler` | **Global Admin + CSRF** | Switch active algorithm (`{ "schedulingAlgorithm": "FIRST_FIT" \| "BEST_FIT" }`) |
| `GET` | `/api/metrics/utilization` | Cookie Auth | Cluster & per-host CPU/RAM utilization ratios + tenant-scoped usage |
| `GET` | `/api/events` | Cookie Auth | Operational event stream (scoped to user's tenants; global if `GLOBAL_ADMIN`) |
| `GET` | `/api/images` | Public / Cookie | Catalog of available OS images |

---

## 3. Scheduling Algorithm Specification

Let each candidate host $h \in \{\text{host-01}..\text{host-04}\}$ with `h.status === 'ONLINE'` have:
- $\text{freeVcpu}(h) = h.\text{maxVcpu} - h.\text{allocatedVcpu}$
- $\text{freeRam}(h) = h.\text{maxRamGb} - h.\text{allocatedRamGb}$

A host is **eligible** for a request $(r_{\text{cpu}}, r_{\text{ram}})$ iff:
$$\text{freeVcpu}(h) \ge r_{\text{cpu}} \quad \text{and} \quad \text{freeRam}(h) \ge r_{\text{ram}}$$

1. **First-Fit (`FIRST_FIT`):**
   - Sort eligible hosts by `hostId` ascending (`host-01` < `host-02` < `host-03` < `host-04`).
   - Select the **first** eligible host.

2. **Best-Fit (`BEST_FIT` — Default):**
   - For each eligible host, compute normalized remaining capacity after hypothetical placement:
     $$\text{remScore}(h) = \frac{\text{freeVcpu}(h) - r_{\text{cpu}}}{h.\text{maxVcpu}} + \frac{\text{freeRam}(h) - r_{\text{ram}}}{h.\text{maxRamGb}}$$
   - Select the eligible host minimizing $\text{remScore}(h)$ (tightest fit across both dimensions).
   - **Deterministic Tie-Breaker:** If two hosts have identical $\text{remScore}(h)$ (within `1e-9`), choose the lower `hostId` (`host-01` before `host-02`).

3. **Restart Placement Order:**
   - Step 1: Test `vm.hostId` first. If `vm.hostId` is `ONLINE` and eligible, retain `vm.hostId` (affinity).
   - Step 2: Otherwise, run the cluster's active scheduler (`BEST_FIT` or `FIRST_FIT`) on the remaining `ONLINE` hosts.
   - Step 3: If eligible list is empty, return `409 Conflict` with per-host deficit explanations.
