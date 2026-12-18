# NimbusLab — 48-Hour Implementation Roadmap

> **Document Scope:** Realistic solo-developer execution plan across 48 hours, with strict phase gates, mandatory automated test suites, and production deployment checkpoints.

---

## 1. Execution Strategy

**Golden Rule:** Ship a rock-solid, deployed, end-to-end **Phase 1** by Hour 28 before touching any Phase 2 differentiator, and never start Phase 3 unless Phase 1 + Phase 2 pass all tests in production.

```
[Hr 0–6]   Foundation, Atlas DB, Seed & Auth
[Hr 6–14]  Scheduler Engine, Atomic VM Lifecycle & Core Tests
[Hr 14–22] Frontend Shell, Infrastructure Universe & VM Flows
[Hr 22–28] Phase 1 Integration, Render + Vercel Deployment & Health Check
   ═══════════════ CHECKPOINT 1: MANDATORY CORE LIVE ═══════════════
[Hr 28–38] Phase 2: Billing Ledger, Event Audit, Heatmap & Live Migration
[Hr 38–44] Phase 3 (If green): Consolidation / Standby + Polish & E2E Tests
[Hr 44–48] Final Security Audit, README, Architecture Diagrams & Demo Prep
```

---

## 2. Detailed Hour-by-Hour Plan

### Block 1 (Hours 0–6): Project Foundation & Database Bootstrap
- Initialize Git repository (`main` branch), monorepo folder layout (`apps/api`, `apps/web`), TypeScript configs, ESLint, and GitHub Actions CI.
- Provision **MongoDB Atlas M0** free cluster (no credit card), configure DB user + network access (`0.0.0.0/0` for Render dynamic outbound IPs + TLS).
- Implement Mongoose models (`User`, `Tenant`, `TenantMembership`, `Host`, `VirtualMachine`, `VMEvent`, `BillingRecord`, `SystemConfig`).
- Implement idempotent `seedInfrastructure()` (`host-01`..`host-04`, `system_config`) plus a **secure env-driven demo/admin provisioning script** (`npm run seed:demo`, zero hardcoded passwords).
- Implement separated **liveness** (`GET /health`) and **database/invariant readiness** (`GET /health/ready`) endpoints.

### Block 2 (Hours 6–14): Cookie Auth, CSRF, Tenant Isolation & Scheduling Core (Phase 1 Backend)
- Implement JWT authentication via **HttpOnly, Secure cookies** (`/api/auth/csrf`, `/register`, `/login`, `/me`, `/logout`) + `bcryptjs` hashing + double-submit CSRF middleware + Zod schemas.
- Implement `requireAuth`, `requireGlobalAdmin` (strictly separate from tenant roles), and `requireTenantAccess` middleware.
- Implement `SchedulerService` (`BEST_FIT` & `FIRST_FIT`) + pure unit tests covering tie-breaking, integer vCPU (`1–24`), `0.5` GB RAM increments (`0.5–32`), and rejection cases.
- Implement transactional `VmLifecycleService` with **transient transaction retry handling** (`TransientTransactionError`, `UnknownTransactionCommitResult`, `WriteConflict`):
  - `POST /api/vms` (atomic placement + `RUNNING` UTC start timestamp + `VM_CREATED` event).
  - `PATCH /api/vms/:id` (`stop` with zero stopped billing & closed UTC interval, `start` with fallback re-placement, `terminate`).
- Implement `verifyClusterResourceInvariants()` asserting `host.allocated === sum(RUNNING VMs)` per host.
- Implement `GET /api/hosts` (with non-admin workload redaction) and `PATCH /api/config/scheduler` (`GLOBAL_ADMIN` only).

### Block 3 (Hours 14–22): Frontend Control Plane & Infrastructure Universe (Phase 1 UI)
- Scaffold Next.js 15 App Router (`apps/web`) with Tailwind CSS + dark graphite design tokens + `Inter` & `JetBrains Mono`.
- Build `ControlPlaneShell` (explicit `SIMULATED INFRASTRUCTURE` badge), cookie-based Auth context + CSRF client wrapper (zero secrets in frontend code), `/login` & `/register`, and **Cold-Start Wake Banner** tied to `/health` & `/health/ready`.
- Build **Infrastructure Universe** SVG visualization (`host-01`..`host-04` dual-arc telemetry rings, fabric links, VM slots, Host Inspector drawer).
- Build **Command Center** (`/`), **Host Explorer** (`/hosts`), **VM Management** (`/vms`), **VM Creation Workflow** (`/vms/new` with live placement preview), and **Tenant Management** (`/tenants`).

### Block 4 (Hours 22–28): Phase 1 Verification & Cloud Deployment Checkpoint
- Run full backend unit + integration test suite against `mongodb-memory-server` (replica set mode), including **concurrent `POST /api/vms` provisioning tests** and **`RUNNING`-VM invariant reconciliation assertions**.
- Deploy `apps/api` to **Render Free Web Service**; verify `GET /health` and `GET /health/ready` return `200 OK`.
- Deploy `apps/web` to **Vercel Hobby**; configure `NEXT_PUBLIC_API_URL` and backend `ALLOWED_ORIGINS` (`credentials: true`).
- **Deployment Checkpoint 1:** Verify cookie auth, CSRF rejection without token, and state persistence across browser refresh, incognito session, and Render service restart.

### Block 5 (Hours 28–38): Phase 2 Differentiators
- Implement `BillingService` + `GET /api/tenants/:id/bill` (UTC interval ledger + live `activeRunStartedAt` calculation in INR; `STOPPED` VMs = `₹0`).
- Implement `GET /api/events`, `GET /api/metrics/utilization`, and **Host `ONLINE` / `MAINTENANCE` toggle** (`PATCH /api/hosts/:hostId/status`).
- Implement **Simulated Live Migration** (`PATCH /api/vms/:id` `{ action: "migrate", targetHostId }`) with atomic host swap and continuous billing.
- Build **Billing & Usage Ledger** (`/billing`), **Resource Monitoring Heatmap** (`/monitoring`), and **Operational Event Log** (`/activity`) pages.
- Add animated migration trajectory pulse in **Infrastructure Universe**.

### Block 6 (Hours 38–44): Hardening, Optional Phase 3 & Responsive QA
- *Only if Phase 1 & 2 pass all tests:* Add **Cluster Consolidation / Energy Standby** simulation (Phase 3).
- Verify mobile & tablet responsive layouts (`1440px`, `768px`, `375px`).
- Test edge cases: 100% RAM fill, CPU overcommit boundary (`24` allowed, `25` rejected), stopped VM restart relocation, cross-tenant `403` IDOR block.

### Block 7 (Hours 44–48): Documentation, Final Verification & Demo Readiness
- Write comprehensive root `README.md` (setup, env vars, deployed URLs, architecture summary, API examples, cold-start note).
- Run complete test suite + `tsc --noEmit` + production build verification.
- Verify public GitHub repo has zero committed `.env` secrets.

---

## 3. Mandatory Automated Test Matrix

| Test Suite | Target | Required Assertions |
| :--- | :--- | :--- |
| **Unit: Scheduler Math** | `SchedulerService` | • `Best-Fit` picks tightest remaining host<br>• `First-Fit` picks lowest `hostId` (`host-01` first)<br>• Rejects `vcpu > 24`, non-integer `vcpu`, `ramGb > 32`, or non-`0.5` RAM steps<br>• Deterministic tie-breaker when hosts have equal free score |
| **Unit: Billing Calculator** | `BillingService` | • Exact `₹3/vCPU-hr` + `₹0.50/GB RAM-hr` math using UTC elapsed milliseconds<br>• Zero cost (`₹0`) for `STOPPED` duration |
| **Integration: Atomic Placement & Concurrency** | `POST /api/vms` | • Parallel `Promise.all` burst of `POST /api/vms` requests targeting last capacity: never over-allocates `> 24 vCPU` or `> 32 GB RAM`<br>• Transient transaction retry helper recovers from simulated write conflicts<br>• `verifyClusterResourceInvariants()` passes with zero drift against `RUNNING` VMs |
| **Integration: Lifecycle & Restart Re-Placement** | `PATCH /api/vms/:id` | • `STOP` releases CPU/RAM, writes UTC `BillingRecord`, logs `VM_STOPPED` in one ACID transaction<br>• `START` stays on original host if capacity exists<br>• `START` relocates to another host if original host filled up<br>• `START` returns `409` if entire cluster is full<br>• `TERMINATE` permanently blocks future starts & preserves `verifyClusterResourceInvariants()` |
| **Security: Cookie Auth, CSRF, Tenant Isolation & RBAC** | All `/api/*` | • Mutating request without valid `X-CSRF-Token` → `403`<br>• Tenant A user requesting Tenant B's `/api/tenants/:id/bill` → `403`<br>• Tenant A user calling `PATCH /api/vms/:id` on Tenant B's VM → `403`<br>• Standard user calling `PATCH /api/config/scheduler` → `403`<br>• `GLOBAL_ADMIN` switching scheduler → `200`<br>• `GET /api/hosts` redacts Tenant B VM names for Tenant A user |
| **Smoke: Startup Idempotency & Liveness/Readiness** | Boot + `/health*` | • Calling `seedInfrastructure()` 3 times produces **exactly 4 hosts** (`host-01`..`host-04`)<br>• `GET /health` responds `200` independently; `GET /health/ready` checks DB + 4 hosts + invariants |

---

## 4. Deployment Checkpoints

1. **Checkpoint A (Atlas Connected & Ready):** `GET /health` returns `200` (liveness) and `GET /health/ready` returns `{ status: "ready", database: "connected", hostsInitialized: 4, invariantsVerified: true }` from Render URL.
2. **Checkpoint B (Frontend-Backend Cookie/CSRF Handshake):** Vercel app successfully obtains CSRF token, registers/logs in via `HttpOnly` cookie, and renders 4 simulated hosts from Render API without CORS errors.
3. **Checkpoint C (Persistence Proof):** Create a VM, stop Render service / redeploy, reload Vercel app in new browser → VM, host allocations, events, and UTC billing persist identically.
