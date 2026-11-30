# AGENTS.md - Bar/Tomadero SaaS MVP

## 1. Project Overview
Multi-tenant SaaS for bars and "tomaderos" in Colombia. Focused on fast round ordering, open tabs, real-time bar KDS (Kitchen/Bar Display System), blind cash shifts ("caja ciega"), and anti-fraud audit logs.
Designed as a modular, stateless Monorepo ready to scale from 1 to 100+ tenants on Docker Compose + Nginx, with clean separation for future Kubernetes migration and vertical expansion (restaurants, hotels).

---

## 2. Tech Stack (Strictly Enforced)
- **Package Manager & Monorepo:** `pnpm` + Turborepo. **NEVER use `npm` or `yarn`.**
- **Backend (`apps/api`):** NestJS with `@nestjs/platform-fastify`, Socket.io (`@nestjs/websockets`), Swagger/OpenAPI (`@nestjs/swagger`).
- **Database:** PostgreSQL 16 + Prisma ORM (`apps/api/prisma/schema.prisma`).
- **Frontend (`apps/web`):** React 18 + Vite + TypeScript + Tailwind CSS + `shadcn/ui` + Vite PWA plugin. Dark Mode by default.
- **Shared (`packages/shared`):** Zod schemas, TypeScript DTOs, enums, and Socket.io event constants shared between `api` and `web`.
- **Infrastructure:** Docker, Docker Compose, and Nginx (reverse proxy for `/api`, `/socket.io`, and `/` static/web).

---

## 3. Environment & Autonomy Rules (WSL + Docker Desktop)
You are running inside **WSL (Ubuntu)** with **Docker Desktop (Windows)** integrated via WSL2.
You have full autonomy to execute commands, build containers, run migrations, and verify your own work. **Do NOT ask the user to run manual commands if you can run them directly.**

### Autonomous Execution Protocol:
1. **Non-interactive commands only:** Always pass flags to prevent CLI prompts from hanging (e.g., `pnpm install --frozen-lockfile`, `npx prisma migrate dev --name <name> --skip-generate` or `pnpm exec prisma db push`, `CI=true`).
2. **Docker & Database verification:**
   - Check if Postgres is up via `docker compose ps` before running Prisma commands. If not running, start it with `docker compose up -d db`.
   - Never hardcode `localhost` inside Docker container-to-container configs; use Docker service names (`db`, `api`, `web`) and environment variables.
3. **Self-Verification Loop (Mandatory after every task):**
   - Run `pnpm --filter @app/shared build` (if shared changed).
   - Run typecheck/build: `pnpm run build` or `pnpm run typecheck`.
   - Verify API health endpoint (`curl -f http://localhost/api/health` or direct port) and ensure zero runtime crashes in `docker compose logs --tail=50 api`.
4. **File Permissions & Line Endings:** Always use LF (`\n`) line endings, especially for shell scripts and Dockerfiles, to avoid WSL/Windows `\r` errors.

---

## 4. Architecture & Kubernetes-Ready Principles
Even though the MVP runs on Docker Compose + Nginx, enforce 12-Factor App principles so it migrates cleanly to Kubernetes later:
- **Stateless Services:** Never store session state, uploaded files, or business state in local container memory/disk. Use PostgreSQL for persistence and JWT for auth.
- **Strict Multi-Tenancy:** Every business table (`users`, `tables`, `products`, `orders`, `order_items`, `payments`, `cash_shifts`, `cash_movements`, `void_logs`) MUST have a `tenantId` column.
  - **SECURITY RULE:** Every Prisma query MUST filter by `tenantId` extracted from the authenticated user's JWT (`req.user.tenantId`). Never trust `tenantId` from request body or query params.
- **Modular NestJS Separation:**
  - `src/core/`: Reusable across verticals (`auth`, `tenants`, `users`, `catalog`, `cash-shifts`, `payments`, `audit-logs`).
  - `src/modules/`: Bar/Hospitality vertical (`tables`, `orders`, `kds`, `inventory`).
- **Healthchecks:** Expose `GET /api/health` (checking DB connectivity) for Docker and future K8s liveness/readiness probes.
- **Nginx Reverse Proxy:** Route `/api/*` to `api`, `/socket.io/*` (with WebSocket Upgrade headers) to `api`, and `/*` to `web`.

---

## 5. Coding Standards & Conventions
- **Language:**
  - Code, file names, DB tables/columns, API routes, comments, and logs: **English**.
  - UI text, buttons, labels, validation messages, and seed data: **Spanish (Colombia)** (e.g., *"Mesa"*, *"Comanda"*, *"Caja Ciega"*, *"Anulación"*, *"Efectivo"*, *"Nequi"*, *"Datáfono"*).
- **TypeScript:** Strict mode enabled. **NO `any` types.** Use Zod inference (`z.infer<typeof Schema>`) from `packages/shared`.
- **Money & Precision:** Store currency values (COP) as integers or `Decimal` in Postgres—never floating-point `Float`. Format as COP in UI (`$ 12.000`).
- **UI/UX (Mobile-First PWA):**
  - Optimize for low-end Android phones in dark bars (Dark Mode default, large touch targets `min-h-12`, high contrast).
  - KDS view MUST implement the browser `Screen Wake Lock API` and play a synthesized/audio alert on new orders.

---

## 6. Monorepo Directory Structure
```text
/
├── AGENTS.md
├── docker-compose.yml
├── nginx/
│   └── default.conf
├── docs/
│   ├── SPEC.md
│   ├── CONTRACTS.md
│   └── PLAN.md
├── packages/
│   └── shared/          # Zod schemas, types, Socket event names
└── apps/
    ├── api/             # NestJS (Fastify) + Prisma + Socket.io
    │   ├── prisma/
    │   └── src/
    │       ├── core/
    │       └── modules/
    └── web/             # React + Vite + Tailwind + shadcn/ui (PWA)
        └── src/
            ├── features/
            └── components/
```

---

## 7. MVP Scope & Strict Boundaries

### IN SCOPE (Build only this):
1. **Auth & Roles:** Login with JWT (`OWNER`, `CASHIER`, `WAITER`, `BARTENDER`) + Admin PIN verification for sensitive actions.
2. **Floor & Bar Operations:** Table map (`FREE`, `OCCUPIED`, `PAYING`), Quick Bar Sale (no table), fast `+1` round ordering, merge/move tables, split bills (by item or equal), mixed payments (`CASH`, `NEQUI`, `CARD`), digital pre-check + 1-click WhatsApp share.
3. **Live Bar KDS:** Real-time order queue via Socket.io (isolated by `tenantId` room), sound alert, elapsed timer, 1-tap "Ready" notification back to waiter.
4. **Anti-Fraud & Blind Cash Shift:** Open shift with base cash; close shift where cashier enters counted totals *without seeing expected totals*; system logs exact discrepancy. Audited voids requiring Admin PIN + mandatory reason. Petty cash expenses (`CashMovement`).
5. **Owner Dashboard & Simple Inventory:** Real-time sales, open tabs value, payment breakdown, live void alerts, and 1-to-1 unit stock deduction on closed items (beers, bottles, buckets).

### STRICTLY OUT OF SCOPE (DO NOT BUILD):
- **NO** DIAN electronic invoicing or tax/accounting modules.
- **NO** cocktail recipes by ml/oz (only 1-to-1 unit inventory).
- **NO** Bluetooth/Wi-Fi thermal printer drivers.
- **NO** Super-Admin UI (manage test tenants via Prisma seed script).
- **NO** online payment gateways (Wompi/Bold/Stripe).

---

## 8. Session Workflow (Source of Truth)
Before writing code in any session:
1. Read `docs/PLAN.md` to identify the next unchecked `[ ]` task.
2. Check `apps/api/prisma/schema.prisma`, `docs/SPEC.md`, and `docs/CONTRACTS.md` to ensure exact naming and behavior.
3. Implement ONLY the current task, verify it builds and runs cleanly in Docker/WSL, and mark it `[x]` in `docs/PLAN.md`.