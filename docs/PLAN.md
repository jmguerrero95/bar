# PLAN.md - Implementation Roadmap (Bar/Tomadero SaaS MVP)

> **Instructions for AI Agents (OpenCode):**
> - Work through **one phase at a time** in strict order.
> - Before starting a phase, review `AGENTS.md`, `apps/api/prisma/schema.prisma`, `docs/SPEC.md`, and `docs/CONTRACTS.md`.
> - After completing all tasks in a phase, run the **Phase Verification** commands autonomously. Only mark tasks `[x]` once verification passes with zero errors.

---

## Phase 1: Monorepo, Infrastructure (Docker + Nginx) & Shared Package
- [x] Initialize `pnpm` workspace (`pnpm-workspace.yaml`), root `package.json`, `turbo.json`, and base `tsconfig.base.json`.
- [x] Create `docker-compose.yml` with services:
  - `db` (PostgreSQL 16 with healthcheck and persistent volume)
  - `api` (NestJS Fastify container)
  - `web` (React Vite / Nginx static or dev container)
  - `nginx` (Reverse proxy on port `80` routing `/api/*`, `/socket.io/*` with WebSocket upgrade headers, and `/*`)
- [x] Create `nginx/default.conf` with proper WebSocket proxy headers (`Upgrade`, `Connection`) and `/api` routing.
- [x] Create `.env.example` and `.env` with `DATABASE_URL`, `JWT_SECRET`, and ports.
- [x] Create `packages/shared` (`@app/shared`):
  - Export all enums matching `apps/api/prisma/schema.prisma`.
  - Export Zod validation schemas and inferred DTOs for all endpoints in `docs/CONTRACTS.md`.
  - Export `SOCKET_EVENTS` constants and `formatCop()` utility.
- **Phase 1 Verification:**
  - [x] `pnpm install` succeeds cleanly.
  - [x] `pnpm --filter @app/shared build` compiles with zero TypeScript errors.
  - [x] `docker compose up -d db` starts PostgreSQL and passes healthcheck.

---

## Phase 2: Backend Foundation, Prisma Setup, Auth & Seed
- [x] Initialize `apps/api` with NestJS (`@nestjs/platform-fastify`), Swagger (`/api/docs`), global Zod validation pipe, and CORS.
- [x] Create `PrismaModule` / `PrismaService` and expose `GET /api/health` verifying DB connectivity.
- [x] Run Prisma migration (`prisma db push` or `prisma migrate dev`) against Docker PostgreSQL using `apps/api/prisma/schema.prisma`.
- [x] Implement `apps/api/prisma/seed.ts` with the Colombian Bar Demo data from `docs/SPEC.md` (`"La 33 Tomadero"`, users `admin`/`caja1`/`mesero1`/`barra1`, tables, categories, products) using `bcrypt` for password and PIN hashing.
- [x] Implement `src/core/auth`:
  - `POST /api/auth/login` (returns JWT containing `userId`, `tenantId`, `role`).
  - `GET /api/auth/me`
  - `POST /api/auth/verify-pin` (validates PIN against active `OWNER` users in same `tenantId`).
  - Global `JwtAuthGuard`, `RolesGuard`, `@Roles()` decorator, and `@CurrentUser()` decorator.
- **Phase 2 Verification:**
  - [x] `pnpm --filter @app/api exec prisma db seed` runs idempotently without errors.
  - [x] `GET /api/health` returns `{ status: "ok", db: "up" }`.
  - [x] `POST /api/auth/login` with `la-33` / `admin` / `123456` returns a valid JWT.

---

## Phase 3: Core Cash Shifts, Catalog & Inventory API
- [x] Implement `src/core/cash-shifts`:
  - `GET /api/shifts/current` (strictly omitting `expected*` fields).
  - `POST /api/shifts/open` (enforces single `OPEN` shift per tenant).
  - `POST /api/shifts/movements` (petty cash `EXPENSE` / `INCOME`).
  - `POST /api/shifts/close` (blocks if `OPEN` orders exist; computes `expected*` and `discrepancy*`; hides them from `CASHIER` response).
  - `GET /api/shifts/history` (`OWNER` only).
- [x] Implement `src/core/catalog` & `src/modules/inventory`:
  - `GET /api/catalog` (active categories + active products).
  - `POST /api/catalog/products`, `PATCH /api/catalog/products/:id`, `PATCH /api/catalog/products/:id/stock` (`OWNER` only).
- **Phase 3 Verification:**
  - [x] `pnpm --filter @app/api build` passes.
  - [x] Opening a shift, logging an expense, and fetching `/api/catalog` work via `curl` with JWT.

---

## Phase 4: Tables, Orders, Payments, Voids, KDS & Socket.io Gateway
- [x] Implement Socket.io Gateway (`RealtimeGateway`) with JWT handshake auth and automatic room joining (`tenant:${tenantId}`).
- [x] Implement `src/modules/tables`:
  - `GET /api/tables` (includes active order summary per table).
  - `PATCH /api/tables/:id/status` (`OCCUPIED` / `PAYING`).
- [x] Implement `src/modules/orders`:
  - `GET /api/orders/open`, `GET /api/orders/:id`, `POST /api/orders` (requires `OPEN` shift; supports `TABLE` and `QUICK_BAR`).
  - `POST /api/orders/:id/items` (increments `roundNumber`, decrements stock if `trackInventory`, recalculates totals in transaction, emits `kds:round_created` and `order:updated`).
  - `POST /api/orders/:id/move` and `POST /api/orders/:id/merge` (transactional, emits `table:updated`).
  - `POST /api/orders/:id/items/:itemId/void` (verifies `OWNER` PIN, marks `VOIDED`, creates `VoidLog`, restores stock, recalculates totals, emits `void:created` and `order:updated`).
- [x] Implement `src/core/payments`:
  - `POST /api/orders/:id/payments` (supports mixed/partial payments; closes order as `PAID` and frees table when `paidCop >= totalCop`; emits `order:updated` and `table:updated`).
- [x] Implement `src/modules/kds`:
  - `GET /api/kds/queue`, `PATCH /api/kds/items/:itemId/ready`, `PATCH /api/kds/rounds/ready` (emits `kds:item_ready`).
- [x] Implement `src/modules/dashboard` (`OWNER` only):
  - `GET /api/dashboard/summary`, `GET /api/dashboard/voids`, `GET /api/dashboard/low-stock`.
- **Phase 4 Verification:**
  - [x] `pnpm --filter @app/api build` passes with zero errors.
  - [x] Full API flow tested (open shift -> open table -> add round -> void item with PIN -> pay order -> close blind shift).

---

## Phase 5: Frontend Foundation (PWA, Dark Mode, Auth & Realtime)
- [x] Initialize `apps/web` with React 18, Vite, TypeScript, Tailwind CSS (Dark Mode default), `shadcn/ui`, and `vite-plugin-pwa`.
- [x] Configure API client (with JWT interceptor and Spanish error toasts) and Socket.io client hook (with auto-reconnect and state re-fetch on reconnect).
- [x] Build Login screen (Spanish Colombia UI, pre-fillable/easy tenant slug `"la-33"`, username, password) and Role-based navigation shell.
- [x] Build Cash Shift gate banner/modal: prompt `OWNER`/`CASHIER` to open shift if none is active; block order creation otherwise.
- **Phase 5 Verification:**
  - [x] `pnpm --filter @app/web build` compiles cleanly.
  - [x] App loads through Nginx (`http://localhost`) and logs in as `admin`, `caja1`, `mesero1`, and `barra1`.

---

## Phase 6: Floor & Bar Operations UI (Waiter / Cashier)
- [x] Build **Table Map** (`features/tables`): grid of tables color-coded by `FREE`, `OCCUPIED`, `PAYING` with live elapsed timer, current `totalCop`, and **"Venta Rápida Barra"** button.
- [x] Build **Order & Round Taking** (`features/orders`): mobile-first category tabs, large touch buttons (`min-h-12`), fast `+1` round controls, item notes, and submit round button.
- [x] Build **Order Actions**: Move Table modal, Merge Table modal, **Audited Void modal** (reason selector + Admin PIN pad).
- [x] Build **Pre-Check & Payments**:
  - "Modo Cliente" clean full-screen summary + 1-click **"Enviar por WhatsApp"** button.
  - Split bill helper (equal parts or selected items) + mixed payment registration (`Efectivo`, `Nequi`, `Datáfono`).
- [x] Add live toast + device vibration (`navigator.vibrate`) when Waiter receives `kds:item_ready`.
- **Phase 6 Verification:**
  - [x] `pnpm --filter @app/web build` passes.
  - [x] End-to-end flow works on mobile viewport (`375px` width) without horizontal overflow.

---

## Phase 7: Live Bar KDS, Blind Cash Shift & Owner Dashboard UI
- [x] Build **Live Bar KDS** (`features/kds`):
  - Full-screen dark queue grouped by Order + Round with live elapsed timer (green -> yellow -> red).
  - Web Audio API chime/beep on `kds:round_created` (with sound unlock button on first tap).
  - `Screen Wake Lock API` integration so the bar tablet/phone never sleeps.
  - 1-tap **"Listo"** button per round or per item.
- [x] Build **Blind Cash Shift UI** (`features/shifts`):
  - Petty cash expense/income form (`Salidas de Caja`).
  - Blind close form (`Cierre de Caja Ciega`) asking ONLY for counted Cash, Nequi, and Card without ever showing expected totals to `CASHIER`.
- [x] Build **Owner Dashboard** (`features/dashboard`, `OWNER` only):
  - Live KPI cards (paid sales, open tabs, payment method breakdown, expenses).
  - Real-time Anti-Fraud Void Feed (`void:created`).
  - Low Stock Alerts list + quick stock update.
  - Closed Shift History table highlighting discrepancies (`Faltante` in red, `Sobrante` in green).
- **Phase 7 Verification:**
  - [x] Full Docker stack (`docker compose up -d --build`) runs cleanly behind Nginx on `http://localhost`.
  - [x] Complete 3-minute live demo verified across two browser sessions (Waiter + Bartender/Owner) with zero console or server errors.