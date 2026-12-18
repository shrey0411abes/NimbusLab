# NimbusLab — Simulated Cloud Infrastructure Control Plane

NimbusLab is a persistent, multi-tenant **cloud infrastructure simulator** (mini IaaS control plane). It simulates physical host capacity, Best-Fit and First-Fit VM placement, CPU overcommit (`1.5x`), strict RAM allocation (`1.0x`), VM lifecycle transitions, tenant isolation, and UTC usage-based billing.

> **Important Simulation Notice:** NimbusLab is strictly a software simulator. It does **not** provision real virtual machines, hypervisors, or physical cloud compute.

---

## Architecture & Tech Stack

- **Frontend (`apps/web`):** Next.js 15 (App Router), TypeScript, Tailwind CSS, custom SVG **Infrastructure Universe** visualization, and a **Same-Origin BFF Proxy** (`/api/[...path]`, `/api/cp-health`) that normalizes session & CSRF cookies to first-party `HttpOnly; SameSite=Lax; Secure` cookies across browsers.
- **Backend (`apps/api`):** Node.js 22, Express, TypeScript, Zod validation, `bcryptjs`, JWT inside `HttpOnly` cookies, signed double-submit CSRF tokens (`X-CSRF-Token`), and retryable MongoDB ACID transactions.
- **Database:** MongoDB Atlas (M0 Free Cluster, 3-node replica set).

### Planning & Architecture Docs
- [Project Blueprint](docs/PROJECT_BLUEPRINT.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Database Design](docs/DATABASE_DESIGN.md)
- [REST API Design](docs/API_DESIGN.md)
- [UI/UX Design System](docs/UI_UX_DESIGN_SYSTEM.md)
- [48-Hour Implementation Roadmap](docs/IMPLEMENTATION_ROADMAP.md)
- [Technical Decisions (ADR Log)](docs/TECHNICAL_DECISIONS.md)

---

## Simulated Infrastructure Specifications

- **Hosts:** Exactly 4 logical physical hosts (`host-01`..`host-04`), initialized idempotently at startup.
- **Per-Host Hardware:** `16` physical CPU cores (`1.5x` overcommit → `24` max allocatable vCPU), `32` GB RAM (`1.0x` strict → `32` GB max RAM).
- **VM Request Constraints:** Integer `vCPU` (`1–24`), `RAM` in `0.5 GB` increments (`0.5–32`), and at least 5 selectable OS images.
- **Scheduling:** `BEST_FIT` (default) and `FIRST_FIT`, configurable by `GLOBAL_ADMIN`.
- **Lifecycle:** `RUNNING` (consumes CPU/RAM & accrues billing), `STOPPED` (releases CPU/RAM, retains assigned host, accrues `₹0/hr`; restarts verify capacity and auto-relocate if original host is full), `TERMINATED` (permanent).
- **Billing Rates:** `₹3.00 / vCPU-hr` + `₹0.50 / GB RAM-hr` calculated in UTC.

---

## Local Development

### Prerequisites
- Node.js `>= 20`
- A MongoDB replica set URI (MongoDB Atlas M0 recommended)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` in both workspaces:
- `apps/api/.env` (see `apps/api/.env.example`)
- `apps/web/.env.local` (see `apps/web/.env.example`, setting `BACKEND_API_URL=http://127.0.0.1:4000`)

Optional environment-driven demo/admin provisioning (no hardcoded credentials):
```bash
npm --workspace=apps/api run seed:demo
```

### 3. Run Locally
```bash
# Terminal 1 — API
npm run dev:api

# Terminal 2 — Frontend (with Same-Origin BFF Proxy)
npm run dev:web
```

### 4. Run Automated Verification
```bash
npm run typecheck:api
npm run build:api
npm run test:api
npm run typecheck:web
npm run build:web
```

---

## Zero-Cost Cloud Deployment Guide

1. **Database (MongoDB Atlas M0 — Free Forever, No Credit Card):**
   - Create an M0 cluster, add a database user, allow network access (`0.0.0.0/0` for Render outbound IPs), and copy `MONGODB_URI`.
2. **Backend (`apps/api` on Render Free Web Service — No Credit Card):**
   - Runtime: **Node.js 22 LTS** (pinned via `.node-version`, `.nvmrc`, and root `package.json` `engines.node`).
   - Root Directory: `.`
   - Build Command: `npm ci --include=dev && npm run build:api` *(installs `@types/*` and `typescript` even when `NODE_ENV=production` is set on Render)*
   - Start Command: `npm --workspace=apps/api run start`
   - Env Vars:
     - `NODE_ENV=production`
     - `MONGODB_URI=<your-atlas-m0-uri>`
     - `JWT_SECRET=<random-32+-char-secret>`
     - `CSRF_SECRET=<distinct-random-32+-char-secret>`
     - `ALLOWED_ORIGINS=https://<your-vercel-domain>` (comma-separated if multiple, no trailing slash)
     - `COOKIE_SAME_SITE=lax`
     - `COOKIE_SECURE=true`
   - Health Check Path: `/health` (liveness) and `/health/ready` (DB + 4-host + invariant readiness).
   - *Note:* Render free web services spin down after 15 minutes of inactivity (~30–60s cold start). The frontend surfaces a wake-up banner automatically during cold starts.
3. **Frontend (`apps/web` on Vercel Hobby — No Credit Card):**
   - Root Directory: `apps/web` (with `"Include files outside the root directory"` enabled — [apps/web/vercel.json](apps/web/vercel.json) configures `installCommand: "cd ../.. && npm ci"` for the monorepo lockfile).
   - Build Command: `npm run build` (default Next.js build inside `apps/web`).
   - Env Var: `BACKEND_API_URL=https://<your-render-service>.onrender.com` (server-side only; never exposed to browser JS).
   - Because all browser `/api/*` requests go through Vercel's server-side BFF Route Handler (`apps/web/src/app/api/[...path]/route.ts`), session and CSRF cookies remain **first-party same-origin** (`HttpOnly; SameSite=Lax; Secure`), avoiding cross-site cookie blocking across browsers.
