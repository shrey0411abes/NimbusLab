# NimbusLab — System Architecture

> **Document Scope:** Technology stack justification (verified against zero-cost constraints), modular architecture, backend layering, stateless request lifecycle, concurrency control, and deployment topology.

---

## 1. Zero-Cost Technology Stack (Verified Free-Tier Compliance)

All services selected below require **no credit card**, provide **non-expiring free tiers** suitable for hackathon evaluation, and avoid local-only dependencies:

| Layer | Technology | Hosting / Tier | Verified Free-Tier Limits (No Credit Card) | Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **Frontend** | **Next.js 15 (App Router) + TypeScript + Tailwind CSS + Custom SVG** | **Vercel Hobby** | $0, no CC; 100 GB bandwidth/mo; 1M edge requests; non-commercial hobby use | Instant global CDN, crisp routing, zero-config CI/CD from GitHub, strong TypeScript ergonomics. |
| **Backend API** | **Node.js 22 + Express + TypeScript + Zod** | **Render Free Web Service** | $0, no CC; 512 MB RAM, ~0.1 CPU, 750 hrs/mo; spins down after 15m idle | Clean separation of REST control plane from frontend; single-language TS stack; predictable validation. |
| **Database** | **MongoDB Atlas (M0 Free Cluster)** + Mongoose ODM | **MongoDB Atlas M0** | $0, no CC; 512 MB storage; 3-node replica set; 500 conns; 100 ops/sec; never expires (pauses after 30d zero activity) | Genuine persistent cloud DB; replica set enables **multi-document ACID transactions** for atomic scheduling + billing writes. |
| **Auth & CSRF** | **JWT in HttpOnly Cookie + bcryptjs + Double-Submit CSRF Token** | Stateless in Backend | Zero external auth vendor lock-in or MAU caps | Eliminates XSS token theft (`localStorage` avoided); enforces CSRF protection on state-changing routes. |
| **Testing** | **Vitest + Supertest + mongodb-memory-server** | GitHub Actions / Local | Free CI minutes on public GitHub repos | Fast unit + integration tests against an ephemeral Mongo replica set without hitting production Atlas. |
| **VCS & CI** | **GitHub (Public Repo) + GitHub Actions** | GitHub Free | Unlimited for public repositories | Automated lint, typecheck, and test gate on every push. |

> **Why MongoDB Atlas M0 instead of Render PostgreSQL?**
> Render's free PostgreSQL databases **expire after 30 days**. MongoDB Atlas M0 clusters **never expire** (pausing only after 30 days of zero connections) and include a 3-node replica set for multi-document transactions.

---

## 2. High-Level System Architecture

```mermaid
flowchart LR
    User["Evaluator / User Browser"] -->|"HTTPS"| Vercel["Vercel CDN\nNext.js App Router UI"]
    Vercel -->|"REST JSON + HttpOnly Cookie\n+ X-CSRF-Token (CORS Allowlist)"| Render["Render Web Service\nNode.js + Express API"]
    Render -->|"TLS / Mongoose\nACID Transactions"| Atlas[("MongoDB Atlas M0\n3-Node Replica Set")]

    subgraph Backend Layers
        direction TB
        MW["Middleware: Helmet, CORS, Rate Limit,\nAuth JWT, Tenant RBAC, Zod Validator"]
        CTRL["Controllers: HTTP Parsing & Status Codes"]
        SVC["Domain Services: Scheduler, Placement,\nLifecycle, Billing, Migration, Audit"]
        REPO["Repositories / Mongoose Models"]
        MW --> CTRL --> SVC --> REPO
    end
```

### Key Architectural Principles
1. **Stateless API Tier:** No in-memory session store, no local file persistence, and no in-memory scheduler state. Every request resolves truth from MongoDB Atlas and JWT cryptographic signatures.
2. **Strict Layer Separation:**
   - `routes/` → Route bindings & middleware composition.
   - `middleware/` → AuthN (`requireAuth`), Global AuthZ (`requireGlobalAdmin`), Tenant AuthZ (`requireTenantAccess`), Request Validation (`validate(zodSchema)`), Centralized Error Handler.
   - `controllers/` → HTTP-only concerns (extract params/user, call service, format standard JSON envelope).
   - `services/` → Pure business logic (scheduling algorithms, capacity math, billing calculator, atomic placement).
   - `models/` → Mongoose schemas, indexes, and invariant constraints.
3. **Bootstrap Idempotency:** On server boot (after MongoDB connects), `seedInfrastructure()` executes `updateOne(..., { $setOnInsert: ... }, { upsert: true })` for `host-01`..`host-04` and `system_config`, guaranteeing zero duplicate hosts even across concurrent or repeated restarts.

---

## 3. Atomic Concurrency & Resource Consistency Model

A simulator's #1 failure mode is **over-allocation under concurrent requests** (e.g., two users clicking "Create VM" at the same millisecond when a host only has 4 GB RAM left).

### Two-Layer Defense & Transient Retry Handling in MongoDB Atlas M0

1. **Candidate Selection via Scheduler Service:**
   - Reads all `ONLINE` hosts (in Phase 1 all 4 hosts are `ONLINE`) and computes available capacity:
     - `freeVcpu = maxVcpu - allocatedVcpu`
     - `freeRamGb = maxRamGb - allocatedRamGb`
   - Filters hosts where `freeVcpu >= reqVcpu && freeRamGb >= reqRamGb`.
   - Orders candidates using the active algorithm (`Best-Fit` or `First-Fit`).

2. **Atomic Conditional Reservation inside a Retryable ACID Transaction:**
   - Opens a Mongoose `ClientSession` wrapped in a **transient transaction retry helper** (`withRetryableTransaction`) that catches MongoDB `TransientTransactionError` and `UnknownTransactionCommitResult` labels (as well as `WriteConflict` code `112`), retrying up to 3 times with exponential backoff + jitter.
   - Inside `session.withTransaction(...)`, attempts an atomic conditional update on the top candidate host:
     ```ts
     Host.findOneAndUpdate(
       {
         hostId: candidate.hostId,
         status: 'ONLINE',
         $expr: {
           $and: [
             { $lte: [{ $add: ['$allocatedVcpu', reqVcpu] }, '$maxVcpu'] },
             { $lte: [{ $add: ['$allocatedRamGb', reqRamGb] }, '$maxRamGb'] },
           ],
         },
       },
       { $inc: { allocatedVcpu: reqVcpu, allocatedRamGb: reqRamGb } },
       { new: true, session }
     )
     ```
   - **If `null` is returned** (another concurrent request claimed that host's capacity first): automatically retry with the next candidate host in the sorted scheduler list. If all candidates fail, abort transaction and return `409 Conflict` (`INSUFFICIENT_CLUSTER_CAPACITY`) with per-host deficit diagnostics.
   - Inside the **exact same transaction**:
     1. Insert/update the `VirtualMachine` document (`status: 'RUNNING'`, `activeRunStartedAt: utcNow`).
     2. Write any closed `BillingRecord` (if stopping/terminating from `RUNNING`).
     3. Append the immutable `VMEvent` (`VM_CREATED`, `VM_STARTED`, `VM_RELOCATED_ON_START`, `VM_STOPPED`, `VM_TERMINATED`).
   - **Invariant Verification:** A dedicated reconciliation helper verifies per host that `host.allocatedVcpu === sum(RUNNING.vcpu)` and `host.allocatedRamGb === sum(RUNNING.ramGb)`. This check is enforced in automated integration tests and exposed via `/health/ready` diagnostics / admin audit checks.

---

## 4. State Transition & Billing Consistency Architecture

```mermaid
sequenceDiagram
    actor User
    participant API as Express API
    participant Sched as Scheduler Service
    participant DB as MongoDB Atlas (Tx)

    User->>API: PATCH /api/vms/:id { action: "start" }
    API->>DB: Verify JWT + Tenant Membership
    API->>DB: Load VM (must be STOPPED)
    API->>Sched: Check original vm.hostId capacity
    alt Original host has capacity
        Sched-->>API: Selected host = vm.hostId
    else Original host is full
        Sched->>DB: Fetch all ONLINE hosts
        Sched-->>API: Best-Fit / First-Fit fallback host (or null)
    end
    alt Placement failed
        API-->>User: 409 Conflict + per-host capacity breakdown
    else Placement succeeded
        API->>DB: Tx: Atomic $inc on target host
        API->>DB: Tx: Update VM status=RUNNING, hostId, activeRunStartedAt=now
        API->>DB: Tx: Insert VMEvent (VM_STARTED / VM_RELOCATED_ON_START)
        API-->>User: 200 OK + Updated VM & Placement Reason
    end
```

### Why Billing Never Drifts (UTC & Exact Elapsed Time)
- **All timestamps are strictly UTC** (stored as UTC `Date` in MongoDB, serialized as ISO-8601 `Z` strings).
- **`STOPPED` VMs accrue zero billing (`₹0/hr`).**
- **`STOP` or `TERMINATE` from `RUNNING`:**
  Inside the **same ACID transaction** that decrements host `allocatedVcpu`/`allocatedRamGb`, updates `vm.status`, and logs `vm_events`:
  1. Capture `endedAt = new Date()` (UTC) and compute exact `durationMs = Math.max(0, endedAt.getTime() - vm.activeRunStartedAt.getTime())`.
  2. Compute exact `vcpuCostInr` and `ramCostInr` from `durationMs / 3_600_000` using integer-safe fixed-precision rounding (4 decimal places in INR / exact paise alignment).
  3. Insert an immutable `BillingRecord` for `[activeRunStartedAt, endedAt]`.
  4. Clear `vm.activeRunStartedAt = null`.
- **Live Bill Query (`GET /api/tenants/:id/bill`):**
  1. Aggregate closed `BillingRecord` totals for the tenant.
  2. Query all currently `RUNNING` VMs for the tenant and compute unbilled live accrual `[activeRunStartedAt, nowUtc]`.
  3. Return `{ closedTotalInr, liveAccrualInr, grandTotalInr, perVmBreakdown }` along with UTC `calculatedAt`.

---

## 5. Security, Cookie Auth, CSRF & Multi-Tenant Isolation

1. **Authentication (HttpOnly Secure Cookies — No `localStorage` Tokens):**
   - Passwords hashed with `bcryptjs` (cost factor 10–12).
   - Signed JWT issued inside an **`HttpOnly`, `Secure` (in HTTPS production), `SameSite=None` (cross-origin Vercel ↔ Render) / `SameSite=Lax` (local dev)** cookie (`nimbus_session`).
   - JWT payload carries `sub` (userId), `globalRole`, and `tokenVersion`. `tokenVersion` is verified against the user record or incremented on `POST /api/auth/logout` for instant session revocation.
   - **No secrets in frontend code:** Frontend only consumes `NEXT_PUBLIC_API_URL` and never holds JWT signing keys, DB credentials, or hardcoded demo passwords.
2. **CSRF Protection:**
   - Because cookies are sent automatically by browsers (`credentials: 'include'`), all state-changing routes (`POST`, `PATCH`, `PUT`, `DELETE`) enforce **double-submit CSRF protection** + **Origin validation**:
     1. `GET /api/auth/csrf` (and login/register responses) issues a signed/random CSRF token in a readable cookie/header (`nimbus_csrf`) paired with an HMAC-bound secret or double-submit verification.
     2. Frontend attaches `X-CSRF-Token` on every mutating request; backend middleware verifies header matches cookie/token before executing controllers.
     3. CORS enforces strict `origin` allowlist (`ALLOWED_ORIGINS`) with `credentials: true`.
3. **Backend-Enforced Tenant Isolation & Role Separation:**
   - `GLOBAL_ADMIN` (`users.globalRole === 'GLOBAL_ADMIN'`) is strictly separate from tenant-scoped roles (`TENANT_ADMIN`, `TENANT_MEMBER`, `TENANT_VIEWER` in `tenant_memberships`).
   - Every tenant-scoped endpoint requires `requireAuth` + `requireTenantMembership`:
     - Routes with `:id` tenant parameter (e.g., `GET /api/tenants/:id/bill`): Middleware queries `TenantMembership.findOne({ tenantId, userId: req.user.id })`. If absent (and user is not `GLOBAL_ADMIN`), returns `403 Forbidden`.
     - `POST /api/vms` with `tenantId`: Middleware verifies `TenantMembership` for `(tenantId, req.user.id)` and checks role (`TENANT_ADMIN` or `TENANT_MEMBER`, rejecting `TENANT_VIEWER`).
     - VM-specific routes (`GET /api/vms/:id`, `PATCH /api/vms/:id`): Service loads VM by `_id`, then verifies `TenantMembership` for `(vm.tenantId, req.user.id)` (unless `GLOBAL_ADMIN`). Unauthorized access returns `403 Forbidden`.
   - **Data Redaction for Non-Admins on Global Cluster Views:**
     - `GET /api/hosts` returns full physical/allocated metrics for all 4 hosts to all authenticated users (powering the Infrastructure Universe), **but** in the VM list attached to each host, non-admin users receive **only their tenant's VM details** and anonymized opaque workload entries (`{ id: "redacted", label: "External Tenant Workload", vcpu, ramGb, status }`) for other tenants' VMs—preventing cross-tenant metadata leakage.
4. **Evaluator Demo Provisioning (Zero Hardcoded Credentials):**
   - Demo/evaluator admin and tenant accounts are provisioned strictly via an explicit CLI seed script (`npm run seed:demo`) reading `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` and `SEED_DEMO_EMAIL` / `SEED_DEMO_PASSWORD` from environment variables (never hardcoded in repo files or frontend UI).
5. **API Hardening:**
   - `helmet()` security headers, `express-rate-limit` on `/api/auth/*` and `/api/*`, `zod` strict schema validation, and sanitized production errors.

---

## 6. Deployment & Cold-Start Resilience

```
GitHub (main branch)
  ├──► Vercel Auto-Deploy (Next.js frontend)  ──► https://<app>.vercel.app
  └──► Render Auto-Deploy (Express API)       ──► https://<api>.onrender.com
                                                       │
                                                       ▼
                                              MongoDB Atlas M0
```

- **CORS & Base URL:** Frontend reads `NEXT_PUBLIC_API_URL` and sends requests with `credentials: 'include'`; backend configures `ALLOWED_ORIGINS` (`credentials: true`), `MONGODB_URI`, `JWT_SECRET`, and `CSRF_SECRET`.
- **Separated Liveness & Readiness Probes:**
  - **Liveness (`GET /health`):** Lightweight process-alive probe returning `200 OK` (`{ status: "ok", mode: "SIMULATED", uptimeSeconds }`) immediately without blocking on database I/O—used by Render platform liveness and frontend wake detection.
  - **Readiness (`GET /health/ready`):** Executes `mongoose.connection.db.admin().ping()`, confirms `hostsInitialized === 4` and `system_config` exists, and verifies cluster resource invariant parity (`host.allocated === sum(RUNNING VMs)`). Returns `200 OK` when ready or `503 Service Unavailable` if DB is unreachable or uninitialized.
- **Cold-Start UX:** Render's free tier sleeps after 15 minutes of inactivity. The Next.js frontend probes `/health` and `/health/ready` on load; if latency exceeds 1.5s, a status banner informs the user: *"Waking NimbusLab Simulated Control Plane (free-tier cold start, ~30s)..."* and retries gracefully.
