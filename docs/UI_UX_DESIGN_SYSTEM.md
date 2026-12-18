# NimbusLab — UI/UX Design System & Information Architecture

> **Document Scope:** Visual direction, color & typography tokens, reusable component catalog, complete Information Architecture (IA), and detailed specification for the signature **Infrastructure Universe** visualization.

---

## 1. Visual Direction & Design Philosophy

**Aesthetic Formula:** *MongoDB Atlas-inspired operational clarity × Precision aerospace telemetry × Deep graphite architectural depth.*

### Core Principles
1. **High-Contrast Dark Surfaces (Not Pure Black):** Layered deep-graphite and midnight-navy panels create physical hierarchy without eye strain.
2. **Restrained, Purposeful Color:** Accents carry semantic meaning—emerald for healthy/running, cyan/teal for active telemetry & CPU, indigo/amber for RAM & warnings, crimson for capacity saturation or errors. No rainbow gradients or decorative neon glow.
3. **Typography as Data Hierarchy:** Tabular monospace numerals (`tabular-nums`) for all capacities, percentages, timestamps, and INR billing amounts so numbers never jitter as values update.
4. **Zero Fake Controls:** Every filter, toggle, badge, and topology node is backed by live MongoDB Atlas API responses.

---

## 2. Design Tokens

### 2.1 Surface & Color Palette
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#090D14` | Primary app background (deep abyssal slate) |
| `--bg-surface-1` | `#0F1520` | Sidebar, topbar, primary cards |
| `--bg-surface-2` | `#151D2C` | Elevated panels, drawers, table headers |
| `--bg-surface-3` | `#1C2638` | Hover states, active pills, input backgrounds |
| `--border-subtle` | `#222E44` | 1px crisp structural hairlines |
| `--border-focus` | `#3B82F6` / `#10B981` | Active focus ring |
| `--text-primary` | `#F1F5F9` | Headings & primary metrics |
| `--text-secondary` | `#94A3B8` | Labels, metadata, table subtitles |
| `--text-muted` | `#64748B` | Disabled/secondary timestamps |
| `--accent-primary` | `#10B981` | Primary brand action (Atlas-inspired precision emerald) |
| `--accent-cpu` | `#38BDF8` | vCPU allocation & compute telemetry (Sky Cyan) |
| `--accent-ram` | `#818CF8` | RAM allocation & memory telemetry (Soft Indigo) |
| `--status-warn` | `#F59E0B` | High utilization (`>= 75%`) / `MAINTENANCE` |
| `--status-danger` | `#EF4444` | Saturation (`>= 90%`), capacity rejection, termination |

### 2.2 Typography & Layout Grid
- **UI Sans:** `Inter` (clean geometric legibility for navigation and prose).
- **Telemetry Mono:** `JetBrains Mono` (`font-variant-numeric: tabular-nums`) for host IDs (`host-01`), vCPU/RAM ratios (`14 / 24 vCPU`), INR rates (`₹14.50`), and event timestamps.
- **Shell Layout:**
  - **Left Navigation Rail (240px desktop, collapsible drawer on tablet/mobile):** Brand mark, Tenant Context Switcher, primary navigation sections, user role badge.
  - **Top Control Bar (56px):** Explicit **`SIMULATED INFRASTRUCTURE`** badge, active cluster status pill (`4/4 Hosts Online`), Scheduler Policy Indicator (`Best-Fit` / `First-Fit` + quick `GLOBAL_ADMIN` switcher), live control-plane latency/wake indicator, user menu.
  - **Workspace Canvas:** `max-width: 1440px`, `24px` gutters, subtle `1px` technical dot-grid background (`radial-gradient`) inside the Infrastructure Universe viewport only.

---

## 3. Signature Component: *Infrastructure Universe*

The **Infrastructure Universe** is NimbusLab's centerpiece interactive SVG control-plane topology—never a generic bar-chart grid.

```
         [ host-01: Alpha ] ─────────── [ host-02: Beta ]
           AZ-1 · 16C/32G                 AZ-1 · 16C/32G
            (● vCPU 33%)                   (● vCPU 67%)
            (● RAM  38%)                   (● RAM  75%)
            [vm][vm]                       [vm][vm][vm]
                 \                              /
                  \─── [ Control Plane Hub ] ──/
                 /      Scheduler: BEST_FIT     \
                /      Cluster: 28/96 vCPU       \
         [ host-03: Gamma ] ─────────── [ host-04: Delta ]
           AZ-2 · 16C/32G                 AZ-2 · 16C/32G
```

### Visual & Functional Mechanics
1. **Central Scheduler Core:** Displays the active scheduling algorithm (`BEST_FIT` or `FIRST_FIT`), total cluster utilization (`vCPU` & `RAM`), and acts as the visual hub linking all 4 hosts via subtle hairline SVG fabric buses.
2. **Four Host Nodes (`host-01`..`host-04`):**
   - Each node renders a **Dual-Arc Telemetry Ring**:
     - Outer arc: **vCPU Allocation** (`allocatedVcpu / 24`, Cyan `#38BDF8`, warning Amber >75%, Crimson >90%).
     - Inner arc: **RAM Allocation** (`allocatedRamGb / 32`, Indigo `#818CF8`).
   - Status LED (`ONLINE` emerald pulse vs. `MAINTENANCE` amber).
   - **VM Micro-Blocks:** Compact interactive pills arranged inside the host card/orbit representing placed workloads:
     - Current tenant's VMs are brightly labeled with status dot (`RUNNING` solid emerald, `STOPPED` hollow slate outline).
     - Other tenants' VMs (for non-admin users) render as muted hatched/opaque occupancy blocks (`External Workload`) so users visually understand *why* a host has reduced free capacity without leaking another tenant's data.
3. **Interactive Behaviors (All Real State):**
   - **Hover / Click Host Node:** Opens a slide-over **Host Inspector Drawer** showing exact core overcommit (`16 physical → 24 vCPU @ 1.5x`), RAM limit (`32 GB @ 1.0x`), VM list, and admin maintenance toggle.
   - **Placement Simulation Preview (in VM Create flow):** As the user adjusts vCPU & RAM sliders, the Universe highlights eligible hosts in real time and marks the predicted **Scheduler Target** (`Best-Fit` or `First-Fit` preview) before submitting `POST /api/vms`.
   - **Placement / Migration Trajectory Pulse:** When `POST /api/vms`, restart relocation, or Phase 2 live migration succeeds, an animated directional pulse travels along the fabric line from the Scheduler Hub (or source host) to the assigned target host, synchronized with the backend response.

---

## 4. Information Architecture & Page Map

| Route | View Name | Primary Purpose & Key Modules |
| :--- | :--- | :--- |
| `/login` & `/register` | **Access Portal** | Clean split-pane auth using HttpOnly cookie sessions + CSRF token bootstrap. Zero hardcoded demo passwords or secrets in frontend bundles; evaluators register or sign in with securely provisioned credentials. |
| `/` (or `/command-center`) | **Command Center** | **Infrastructure Universe** centerpiece + Cluster capacity summary strip + Active Scheduler badge + Recent Operational Events stream + Quick "Provision VM" CTA. |
| `/hosts` | **Infrastructure / Host Explorer** | Detailed 4-host matrix: physical vs. overcommitted vCPU bars (`1–24` vCPU), strict RAM bars (`0.5–32` GB), per-host VM inventory drawer (`MAINTENANCE` toggle deferred to Phase 2). |
| `/vms` | **Virtual Machine Management** | Filterable data table (`RUNNING` / `STOPPED` / `TERMINATED`, host filter, search) with row actions: **Start** (with relocation feedback toast), **Stop**, **Migrate** (Phase 2), **Terminate** (with confirmation modal), and **VM Detail Drawer** (event timeline + live cost ticker). |
| `/vms/new` | **VM Creation Workflow** | Guided 2-column provisioning studio: Left = Form (Name, Tenant, OS Image cards, Preset Flavor or integer vCPU `1–24` + `0.5` GB step RAM `0.5–32` GB inputs, Cost/hr estimator in `₹`); Right = Live **Placement Preview** inside Infrastructure Universe showing exact host fit eligibility. |
| `/tenants` | **Tenant Management** | Switch active tenant context, create new tenant workspace, manage members & RBAC roles (`TENANT_ADMIN`, `TENANT_MEMBER`, `TENANT_VIEWER`), and verify isolation scope. |
| `/monitoring` | **Resource Monitoring** | Cluster & per-host **Utilization Heatmap** (vCPU saturation vs. RAM saturation across all 4 hosts), overcommit headroom gauge (`1.5x` CPU vs `1.0x` RAM), and tenant-share breakdown. |
| `/billing` | **Billing & Usage Ledger** | Tenant-scoped invoice view (`GET /api/tenants/:id/bill`): Current hourly burn rate (`₹/hr`), Closed Charges vs. Live Accruing Charges, per-VM cost breakdown table, and immutable interval ledger history. |
| `/activity` | **Operational Event Log** | Audit trail (`GET /api/events`) with event-type filters (`VM_CREATED`, `VM_RELOCATED_ON_START`, `SCHEDULER_UPDATED`, `PLACEMENT_REJECTED`, `VM_MIGRATED`) and human-readable scheduler explanations. |

---

## 5. Reusable Component Architecture

- `ControlPlaneShell`: Responsive sidebar + top status bar (with permanent `SIMULATED INFRASTRUCTURE` pill) + **Cold-Start Wake Banner** (polls `/health` liveness and `/health/ready` DB readiness on mount).
- `apiClient`: Centralized `fetch` wrapper using `credentials: 'include'`, automatic CSRF token fetch/header injection (`X-CSRF-Token`) for mutations, and zero secrets stored in browser storage.
- `InfrastructureUniverse`: Interactive SVG topology + placement preview mode.
- `CapacityMeter`: Precision segmented progress bar showing physical limit vs. 1.5x overcommit zone for CPU, and hard wall for RAM.
- `StatusBadge`: Semantic pill (`RUNNING`, `STOPPED`, `TERMINATED`, `ONLINE`, `MAINTENANCE`, `BEST_FIT`, `FIRST_FIT`).
- `VmActionMenu`: State-aware action buttons that disable invalid transitions and display loading spinners *until* backend confirmation arrives (never optimistic fake success).
- `FeedbackStates`: Standardized `SkeletonLoader`, `EmptyState` (with clear CTA), `ApiErrorAlert` (surfacing exact backend error codes & host deficit details), and `ConfirmDangerModal` (for VM termination).
