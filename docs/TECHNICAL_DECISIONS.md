# NimbusLab — Technical Decisions (ADR Log)

> **Document Scope:** Key Architecture Decision Records (ADRs) capturing evaluated options, chosen approach, rationale, and trade-offs.

---

### ADR-001: Separate Next.js Frontend (Vercel) + Express API (Render) vs. Next.js Full-Stack Monolith
- **Decision:** Split into **Next.js App Router on Vercel** (`apps/web`) and **Express + TypeScript API on Render** (`apps/api`).
- **Rationale:**
  1. Vercel Hobby serverless functions enforce short execution timeouts and ephemeral connection pools per lambda, whereas an Express service on Render maintains a clean persistent Mongoose connection pool and clear REST control-plane separation.
  2. Maps directly to the requested REST architecture (`POST /api/vms`, `PATCH /api/vms/:id`, `GET /api/hosts`, `GET /api/tenants/:id/bill`, `GET /health`).
- **Trade-off:** Render free tier sleeps after 15 minutes of inactivity (30–60s cold start). Mitigated by a frontend `/health` wake-up banner and zero reliance on in-memory state.

---

### ADR-002: MongoDB Atlas M0 vs. Render Free PostgreSQL
- **Decision:** Use **MongoDB Atlas M0 Free Cluster**.
- **Rationale:**
  1. Render's free PostgreSQL tier **expires after 30 days**, creating post-hackathon link rot. MongoDB Atlas M0 has **no credit card requirement and never expires** (pauses only after 30 days of zero connections).
  2. Atlas M0 provisions a **3-node replica set**, giving us real **multi-document ACID transactions** (`session.withTransaction`) to keep `hosts`, `virtual_machines`, `billing_records`, and `vm_events` strictly consistent.

---

### ADR-003: Interval-Based Billing Ledger + Live Accrual vs. Background Cron Ticks
- **Decision:** Persist closed running intervals (`billing_records`) on `RUNNING -> STOPPED | TERMINATED` transitions, and compute unbilled live cost on read (`now - activeRunStartedAt`).
- **Rationale:** Background timers (`node-cron`, `setInterval`) lose ticks whenever Render spins down or redeploys. Timestamp-anchored interval accounting guarantees **exact, deterministic ₹ billing** across restarts and zero background DB write waste against Atlas M0's 100 ops/sec limit.

---

### ADR-004: Retryable Multi-Document Transactions + Conditional `$expr` Host Guard
- **Decision:** Combine `session.withTransaction` inside a bounded transient retry wrapper (`withRetryableTransaction` handling `TransientTransactionError`, `UnknownTransactionCommitResult`, and `WriteConflict`) with atomic `Host.findOneAndUpdate({ hostId, $expr: { allocated + req <= max } })`.
- **Rationale:** Prevents TOCTOU over-allocation under concurrent `POST /api/vms` or `PATCH /api/vms/:id` (`start`) bursts and safely recovers from transient MongoDB replica-set write conflicts while keeping host allocations, VM state, billing records, and `vm_events` strictly atomic.

---

### ADR-008: HttpOnly Secure Cookies + Double-Submit CSRF vs. `localStorage` Bearer Tokens
- **Decision:** Store session JWTs in `HttpOnly`, `Secure` (production), `SameSite=None` (cross-origin Vercel ↔ Render; `SameSite=Lax` locally) cookies paired with `X-CSRF-Token` double-submit validation and strict `ALLOWED_ORIGINS` CORS.
- **Rationale:** Eliminates XSS token exfiltration from `localStorage` while neutralizing CSRF risks on all mutating endpoints.

---

### ADR-009: Separated Application Liveness (`/health`) and Database Readiness (`/health/ready`)
- **Decision:** Keep `GET /health` as a fast non-blocking process liveness probe and `GET /health/ready` as the MongoDB ping + 4-host bootstrap + resource invariant readiness probe.
- **Rationale:** Prevents platform health checks from flapping or timing out during transient DB hiccups while still giving orchestrators and the frontend accurate readiness diagnostics.

---

### ADR-010: Environment-Provisioned Evaluator Accounts (Zero Hardcoded Credentials)
- **Decision:** Provision `GLOBAL_ADMIN` and demo tenant accounts exclusively via an opt-in CLI script (`npm run seed:demo`) reading environment variables (`SEED_ADMIN_*`, `SEED_DEMO_*`).
- **Rationale:** Avoids shipping hardcoded credentials or secrets in source control or frontend client bundles.

---

### ADR-005: Normalized Best-Fit Scoring Formula
- **Decision:** Score candidate hosts using normalized remaining headroom:
  $$\text{remScore}(h) = \frac{\text{freeVcpu}(h) - r_{\text{cpu}}}{24} + \frac{\text{freeRam}(h) - r_{\text{ram}}}{32}$$
- **Rationale:** Comparing raw `freeVcpu` + `freeRam` directly mixes units (`24` vCPUs vs `32` GB). Normalizing each dimension by its per-host maximum (`24` and `32`) weights CPU and RAM bottlenecks equally when choosing the tightest fit, with deterministic `hostId` tie-breaking.

---

### ADR-006: Custom SVG *Infrastructure Universe* vs. Off-the-Shelf Charting Library
- **Decision:** Build **Infrastructure Universe** as a bespoke, responsive React + SVG component (supplemented only by lightweight primitives where needed for monitoring heatmaps).
- **Rationale:** Generic chart libraries produce generic admin templates. A custom SVG topology lets us render dual-arc CPU/RAM telemetry rings, live placement previews, tenant-redacted workload blocks, and directional migration trajectories cleanly with zero heavy bundle bloat.

---

### ADR-007: Backend Tenant Redaction on Global Host View (`GET /api/hosts`)
- **Decision:** Return exact host utilization totals to all authenticated users, while redacting other tenants' VM identifiers/names for non-`GLOBAL_ADMIN` callers.
- **Rationale:** All users need accurate host capacity visuals to understand placement decisions in the Infrastructure Universe, while strict tenant isolation forbids exposing another tenant's VM names or configuration details.
