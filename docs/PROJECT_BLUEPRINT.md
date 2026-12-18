# NimbusLab — Project Blueprint

> **Document Scope:** Master product vision, mandatory vs. optional scope boundaries, domain invariants, risk analysis, and open requirement clarifications for **NimbusLab** (a simulated IaaS cloud infrastructure control plane).

---

## 1. Executive Summary

**NimbusLab** is a persistent, multi-tenant cloud infrastructure simulator (mini IaaS control plane) designed for a 48-hour individual hackathon. It models physical compute hosts, virtual machine (VM) provisioning, CPU/RAM capacity scheduling, tenant isolation, lifecycle transitions, usage-based billing, and operational observability—while operating **strictly as a simulator** (no real hypervisors, OS virtualization, or paid cloud provisioning).

### Core Product Promise
- **Authentic Control Plane Engineering:** Genuine REST APIs, database-backed state, ACID/atomic scheduling, JWT authentication, and backend-enforced tenant RBAC.
- **Deterministic Resource Accounting:** Zero drift between host capacity counters and running VM allocations.
- **Signature Visual Identity:** *"Infrastructure Universe"*—an original dark-mode, deep-graphite interactive topology connecting the 4 logical hosts with live telemetry, placement feedback, and billing transparency.

---

## 2. Domain Specification & Invariants

### 2.1 Logical Physical Infrastructure
The cluster consists of **exactly four logical physical hosts** (`host-01` through `host-04`), initialized idempotently at startup:

| Parameter | Per-Host Specification | Cluster Total (4 Hosts) |
| :--- | :--- | :--- |
| Physical CPU Cores | `16` cores | `64` cores |
| CPU Overcommit Ratio | `1.5x` | `1.5x` |
| **Max Allocatable vCPU** | **`24` vCPUs** (`16 * 1.5`) | **`96` vCPUs** |
| Physical RAM | `32` GB | `128` GB |
| RAM Overcommit Ratio | `1.0x` (Not Allowed) | `1.0x` |
| **Max Allocatable RAM** | **`32` GB** | **`128` GB** |

**Hard Invariants:**
1. `0 <= host.allocatedVcpu <= 24` at all times.
2. `0 <= host.allocatedRamGb <= 32` at all times.
3. No single VM request can exceed a single host's maximum capacity (`vCPU > 24` or `RAM > 32 GB` is rejected immediately with `422 Unprocessable Entity` / `400 Bad Request` and a clear explanation).
4. Host count is fixed at 4; startup initialization must be idempotent (never duplicate hosts on restart or concurrent boot).

### 2.2 Virtual Machine Lifecycle & Resource Rules

```
                  [Create VM (POST /api/vms)]
                              │
                   (Schedule & Allocate)
                              ▼
                     ┌─────────────────┐
          ┌─────────▶│     RUNNING     │◀─────────┐
          │          └────────┬────────┘          │
          │                   │                   │
   [Start / Restart]       [Stop]          [Live Migrate*]
   (Verify capacity;          │            (Phase 2: move
    fallback to other         ▼            between hosts)
    host if needed)  ┌─────────────────┐          │
          └──────────┤     STOPPED     ├──────────┘
                     └────────┬────────┘
                              │
                         [Terminate]
                              │
                              ▼
                     ┌─────────────────┐
                     │   TERMINATED    │ (Terminal State)
                     └─────────────────┘
```

- **`RUNNING`**: Consumes `vm.vcpu` and `vm.ramGb` on `vm.hostId`. Accrues usage-based billing.
- **`STOPPED`**: Releases `vm.vcpu` and `vm.ramGb` back to `vm.hostId` immediately, while retaining `vm.hostId` as its preferred home host. **Accrues zero billing (`₹0/hr`)** while stopped.
  - **Restart (`STOPPED -> RUNNING`)**:
    1. First checks if `vm.hostId` currently has sufficient free vCPU and RAM (and is `ONLINE`).
    2. If original host lacks capacity, automatically invokes the active cluster scheduler (`Best-Fit` or `First-Fit`) across the remaining eligible hosts and updates `vm.hostId` if placed.
    3. If no host has capacity, rejects the restart with `409 Conflict` and an explicit capacity deficit reason (`STOPPED` state and original `hostId` remain unchanged).
- **`TERMINATED`**: Terminal state. Releases resources if transitioning from `RUNNING`; does not consume CPU/RAM; cannot be restarted; retained in DB for audit and historical billing accuracy.

### 2.3 Supported OS Images (Minimum 4)
| Image ID | Display Name | Family | Default Min Spec Hint |
| :--- | :--- | :--- | :--- |
| `ubuntu-24.04-lts` | Ubuntu 24.04 LTS | Linux / Debian | 1 vCPU, 1 GB RAM |
| `alpine-3.20` | Alpine Linux 3.20 | Linux / Lightweight | 1 vCPU, 0.5 GB RAM |
| `debian-12-bookworm` | Debian 12 (Bookworm) | Linux / Debian | 1 vCPU, 1 GB RAM |
| `rocky-9.4` | Rocky Linux 9.4 | Linux / RHEL | 2 vCPU, 2 GB RAM |
| `windows-server-2022` | Windows Server 2022 Core | Windows | 2 vCPU, 4 GB RAM |

### 2.4 Scheduling Algorithms
- **Best-Fit (Default):** Evaluates all eligible active hosts where `freeVcpu >= reqVcpu` and `freeRamGb >= reqRamGb`, and selects the host leaving the **minimum remaining capacity** (tightest fit) to reduce fragmentation and preserve large contiguous blocks on other hosts.
- **First-Fit (Alternative):** Iterates hosts in deterministic ID order (`host-01` → `host-04`) and selects the **first** eligible active host satisfying `freeVcpu >= reqVcpu` and `freeRamGb >= reqRamGb`.
- **Admin Control:** Only users with `GLOBAL_ADMIN` role can switch the cluster-wide active scheduling algorithm (persisted in `system_config` collection).

### 2.5 Usage-Based Billing Model
- **Rates:** `₹3.00` per vCPU-hour + `₹0.50` per GB RAM-hour.
- **Formula (for a running interval Δt in UTC milliseconds):**
  $$\text{Cost} = (\text{vCPU} \times 3.00 + \text{RAM}_{\text{GB}} \times 0.50) \times \frac{\text{durationMs}}{3{,}600{,}000}$$
- **Accuracy Strategy (Interval Ledger + Real-Time Unbilled Accrual):**
  - All timestamps are recorded and evaluated strictly in **UTC**.
  - Instead of relying on background cron jobs that fail when Render spins down, every `RUNNING` segment records `activeRunStartedAt` (UTC). `STOPPED` VMs accrue **zero (`₹0/hr`)** billing.
  - When a VM transitions `RUNNING -> STOPPED` or `RUNNING -> TERMINATED`, the backend writes an immutable `billing_records` ledger entry inside the same ACID transaction using precise elapsed UTC milliseconds.
  - When querying `GET /api/tenants/:id/bill`, the backend sums all closed `billing_records` **plus** live accrued cost from `activeRunStartedAt` to `now (UTC)` for all currently `RUNNING` VMs of that tenant.
  - Result: **100% deterministic, zero-drift billing** that survives server restarts and Render free-tier sleep cycles.

---

## 3. Scope Classification: Mandatory vs. Optional

| Tier | Features |
| :--- | :--- |
| **Phase 1: Mandatory Core** | • Auth (Register/Login/Logout via **HttpOnly Secure Cookies + CSRF protection**, bcrypt hashing)<br>• Multi-tenant RBAC (`GLOBAL_ADMIN` strictly separated from tenant roles) & backend tenant isolation<br>• Secure env-driven provisioning for evaluator/admin demo accounts (zero hardcoded credentials)<br>• Idempotent 4-host initialization in MongoDB Atlas (all hosts `ONLINE` in Phase 1)<br>• VM Creation (`POST /api/vms`) with integer vCPU (`1–24`), `0.5` GB RAM steps (`0.5–32`), OS image & automatic placement<br>• VM Lifecycle (`PATCH /api/vms/:id` for start/stop/terminate) with transactional host + VM + billing + event consistency & transient retry handling<br>• Automatic restart re-placement across hosts<br>• Best-Fit & First-Fit scheduler + `GLOBAL_ADMIN` toggle<br>• Host & VM Explorer UI + **Infrastructure Universe** visualization (explicitly labeled as simulated)<br>• Separated liveness (`GET /health`) and DB readiness (`GET /health/ready`) endpoints<br>• Production deployment on Vercel + Render + Atlas |
| **Phase 2: High-Value Differentiators** | • Exact interval-based billing ledger & `GET /api/tenants/:id/bill` breakdown<br>• Immutable operational lifecycle event log (`vm_events`)<br>• Host `ONLINE` / `MAINTENANCE` status management (`PATCH /api/hosts/:hostId/status`)<br>• Resource utilization heatmap / cluster saturation telemetry<br>• Simulated Live Migration (`RUNNING` VM moved from host A → host B with capacity pre-check, atomic swap, and event log) |
| **Phase 3: Optional Enhancements** *(Only if Phase 1 & 2 are 100% verified)* | • Automated Host Consolidation (bin-pack running VMs onto fewest hosts)<br>• Energy-saving host standby simulation (idle hosts enter `STANDBY`)<br>• Simulated Autoscaling policy rule demo<br>• CSV/JSON billing invoice export |

---

## 4. Architectural Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
| :--- | :--- | :--- | :--- |
| **Render Free Tier 15-min Spin-Down** | 30–60s cold start on first request after idle; evaluators might think API is down | High | 1. Build a graceful **Control Plane Wake-Up Banner** in the frontend when `/health` takes >1.5s.<br>2. Keep billing & state purely timestamp/DB-driven (no in-memory cron jobs).<br>3. Document cold-start behavior transparently in README. |
| **Race Condition in Concurrent VM Placement** | Two simultaneous `POST /api/vms` requests read same free capacity and over-allocate host past 24 vCPU / 32 GB RAM | Medium | Use **MongoDB Multi-Document ACID Transactions** (supported on Atlas M0 3-node replica set) combined with **atomic conditional `findOneAndUpdate`** (`allocatedVcpu + req <= maxVcpu` & `allocatedRamGb + req <= maxRamGb`). |
| **Tenant IDOR (Insecure Direct Object Reference)** | User passes another tenant's `tenantId` or `vmId` in URL/body | High (Security Critical) | Every tenant-scoped route verifies membership via `tenant_memberships` for `req.user.id`. Never trust `tenantId` from body without membership check; verify membership on VM lookup and reject unauthorized attempts with `403 Forbidden`. |
| **Billing Drift Across Restarts** | In-memory timers lose usage seconds when server restarts | High | Never use `setInterval` for billing! Compute closed intervals on state transitions in MongoDB + live `now - activeRunStartedAt` delta on read. |
| **MongoDB Atlas M0 Storage/Ops Cap** | 512 MB storage / 100 ops/sec | Low | Add proper compound indexes; avoid storing high-frequency 1-second polling snapshots in DB; derive utilization directly from Host/VM state + discrete event logs. |

---

## 5. Confirmed Product & Engineering Decisions

1. **Billing for `STOPPED` VMs:** Confirmed `₹0/hr` (`STOPPED` VMs release CPU/RAM and accrue zero billing).
2. **Global Admin vs. Tenant Role Separation:** Confirmed `GLOBAL_ADMIN` (`users.globalRole`) remains strictly separate from tenant-scoped roles (`TENANT_ADMIN`, `TENANT_MEMBER`, `TENANT_VIEWER` in `tenant_memberships`).
3. **Evaluator Demo Credentials:** Provisioned securely via environment-configured seed/bootstrap scripts (e.g., `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` or CLI script); **never hardcoded** in backend source or exposed in frontend code.
4. **vCPU & RAM Granularity:** Confirmed **vCPU** accepts integer values `1–24`; **RAM** accepts `0.5` GB increments from `0.5–32` GB.
5. **Host `ONLINE` / `MAINTENANCE` State:** Deferred to **Phase 2**. In Phase 1, all 4 logical hosts remain `ONLINE`.
6. **Simulation Transparency:** Every UI control, API response metadata flag, and documentation artifact explicitly labels all infrastructure and metrics as **simulated**.
