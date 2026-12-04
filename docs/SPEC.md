# SPEC.md - Business Rules & Functional Specification (Bar/Tomadero v3.0.0)

## 1. Roles & Permissions Matrix

| Role | Allowed Actions | Restricted Actions |
| :--- | :--- | :--- |
| **OWNER** | Full tenant access within assigned branches (`allBranches` grants access to all branches + `/hq` + `/settings` Branches tab): Owner Dashboard, Reports (`/reports`) with Excel/CSV export, HQ Console (`/hq`), all floor/bar actions, KDS view, open/close shifts across registers, authorize voids and discounts with Admin PIN, view shift discrepancies, manage catalog/local overrides/stock, manage team (`Users` + branch access), tables, registers, KDS stations, thermal printers, and inspect `AuditLog`. | Cannot access Platform Super-Admin console (`/admin`). Cannot access `/hq` or branch management if `allBranches === false`. |
| **CASHIER** | Open/close cash shifts (blind close), register petty cash (`CashMovement`), take orders, process mixed payments, update voluntary tips, split/merge/move/cancel empty orders, view pre-checks (WhatsApp/copy/80mm print), request voids/discounts with Owner PIN. | **Cannot** see expected cash totals or discrepancies before or after closing shift. **Cannot** void items or apply discounts without Owner PIN. **Cannot** view Owner Dashboard, shift history, catalog admin, or settings. |
| **WAITER** | View table map & zones, open tables or quick bar orders, add rounds (`OrderItem`), move/merge/split/cancel empty orders, update voluntary tips, request voids/discounts with Owner PIN, view digital pre-check & WhatsApp/print, receive KDS "Ready" notifications. | **Cannot** process payments (`POST /orders/:id/payments` is `OWNER`/`CASHIER` only). **Cannot** void items or apply discounts without Owner PIN. **Cannot** access Cash Shifts, Dashboard, Catalog admin, or Settings. |
| **BARTENDER** | View Bar KDS screen, mark items or rounds `READY`. | **Cannot** access tables, orders, payments, cash shifts, catalog admin, settings, or Owner Dashboard. |
| **SUPER_ADMIN** | Platform Console (`/admin`, `/api/platform/*`): authenticate with env-configured credentials, list tenants, provision new tenants (with optional template tables/catalog), update tenant status/plan/limits/features/subscription, suspend tenants (immediately disconnecting active WebSockets), and reset owner password/PIN. | Isolated from tenant POS/KDS operations; manages SaaS tenancy only. |

---

## 2. Core Business Flows & State Machines

### 2.1. Cash Shift Prerequisite
- **Rule:** No `Order` (neither `TABLE` nor `QUICK_BAR`) can be created or receive new items unless there is an active `CashShift` with `status = OPEN` for the current `tenantId`.
- If no shift is open, the frontend `ShiftGate` blocks floor/order views and prompts `CASHIER` or `OWNER` to open a shift (`Abrir Turno`) with a `baseCashCop` amount (integer $\ge 0$).
- Only **one** `CashShift` can be `OPEN` per `tenantId` at a time (enforced transactionally).

### 2.2. Tables, Zones & Orders (`TABLE` and `QUICK_BAR`)
- **Zones (`Table.zone`):** Tables belong to configurable zones (e.g., `"Salón Principal"`, `"Barra"`, `"Terraza"`, `"VIP"`). Floor map groups and filters tables dynamically by zone; `OWNER` manages tables/zones in Settings (`/settings`).
- **Table States:**
  - `FREE`: No `OPEN` order attached.
  - `OCCUPIED`: Has an active `OPEN` order. Displays elapsed time since `openedAt`, `itemsCount`, `pendingKdsCount`, waiter name, and current `totalCop`.
  - `PAYING`: Pre-check has been requested/shown. Still `OPEN` until fully paid.
- **Opening a Table:** Clicking a `FREE` table creates an `Order` (`type = TABLE`, `status = OPEN`), assigns sequential `orderNumber` per shift, links it to the active `CashShift`, sets `table.status = OCCUPIED`, and emits `table:updated` + `order:updated`.
- **Quick Bar Sale (`QUICK_BAR`):** Creates an `Order` with `tableId = null`, `type = QUICK_BAR`. Appears under "Cuentas Activas" while `OPEN` and closes (`PAID`) once settled.
- **Rounds (`roundNumber`):**
  - Each submitted batch increments `roundNumber` (`max(roundNumber) + 1`).
  - Recalculates `subtotalCop` and `totalCop` inside a Prisma transaction.
- **Order Totals Formula:**
  - `effectiveDiscount = min(discountCop, subtotalCop)`
  - `effectiveTip = subtotalCop === 0 ? 0 : tipCop`
  - `totalCop = max(0, subtotalCop - effectiveDiscount) + effectiveTip`
- **Cancel Empty Order (`POST /orders/:id/cancel`):**
  - Allowed only when `OPEN`, with zero non-voided items and `paidCop === 0`. Marks `Order.status = CANCELLED`, sets `closedAt`, and sets `Table.status = FREE`.
- **Move Table (`POST /orders/:id/move`):** Reassigns `order.tableId` from Table A to an active `FREE` Table B. Table A becomes `FREE`, Table B becomes `OCCUPIED`.
- **Merge Tables (`POST /orders/:id/merge`):** Moves all `OrderItem` and `Payment` records from Source Order to Target Order, sums discounts/tips under the shared formula, recalculates totals, marks Source Order `CANCELLED`, and sets Source Table to `FREE`. If Target Order is already covered by moved payments (`paidCop > 0 && paidCop >= totalCop`), auto-closes Target Order as `PAID` and frees its table.
- **Split Order (`POST /orders/:id/split`):**
  - Moves selected item quantities from an `OPEN` Source Order into a newly created `QUICK_BAR` sub-order (splitting partial item quantities into a new `OrderItem` row without re-triggering stock deduction or KDS events).
  - Blocked if the Source Order has an active `discountCop !== 0`, if all units would be moved out, or if the remaining total on Source Order would fall below `source.paidCop`.
  - Auto-closes Source Order as `PAID` and frees its table if remaining `totalCop <= source.paidCop` (when `paidCop > 0`).

### 2.3. Voluntary Tips, Audited Discounts, Payments & Pre-Check
- **Voluntary Tip (`PATCH /orders/:id/tip`):**
  - Sets `tipCop` ($\ge 0$). Rejected if `subtotalCop === 0 && tipCop > 0`, or if the change would lower `totalCop` below `paidCop`.
  - Auto-closes the order as `PAID` and frees the table if `paidCop > 0 && totalCop <= paidCop`.
- **Audited Discounts & Courtesies (`POST /orders/:id/discount`):**
  - Supports `PERCENT` (`0..100`) or `AMOUNT` (`0..subtotalCop`), requiring `reason` (min 2 chars) and valid active `OWNER` Admin PIN.
  - A 100% courtesy (`discountCop === subtotalCop`) clears voluntary tip (`tipCop = 0`) and auto-closes the order (`PAID`, freeing the table).
  - Blocked if `newTotal < paidCop`. Recorded in `AuditLog` (`ORDER_DISCOUNT_APPLIED`).
- **Mixed Payments & Change (`POST /orders/:id/payments`):**
  - Supports multiple `Payment` records (`CASH`, `NEQUI`, `CARD`, `OTHER`) and partial/split payments.
  - Non-cash payments are applied first; if their sum exceeds remaining balance (`totalCop - paidCop`), the request is rejected.
  - Cash payments exceeding remaining balance cap `Payment.amountCop` to the covered balance and return `changeCop` (vueltas) without inflating `paidCop` or expected cash.
  - When `paidCop >= totalCop`, marks order `PAID`, sets `closedAt = now()`, and frees `table` (`FREE`).
- **Digital Pre-Check & 80mm Browser Print:**
  - Clean receipt preview (`PreCheckModal`) showing items, subtotal, discount, voluntary tip (or suggested 10% service per Colombian Law 1935/2018), total, paid amount, and balance.
  - Actions: **Copiar**, **Imprimir** (`window.print()` with `@media print` `@page { size: 80mm auto; margin: 2mm; }` isolating `.printable-receipt`), and **WhatsApp** (`https://wa.me/?text=...`).

### 2.4. Live Bar KDS (Kitchen/Bar Display System)
- Only active `OrderItem`s whose `Product.sendToKds === true` from `OPEN` orders appear on the KDS queue (`PENDING` and `READY` items grouped by `orderId + roundNumber`).
- **Item States:** `PENDING` $\rightarrow$ `READY` $\rightarrow$ `DELIVERED` (or `VOIDED`).
- When a new round with KDS items is submitted:
  - Backend emits `kds:round_created` to room `tenant:{tenantId}`.
  - KDS displays cards grouped by Order + Round with urgency color coding (green `< 5m`, amber `5–10m`, rose `>= 10m` with `"Demorado"` badge), Web Audio API chime (unlocked on user tap), and `Screen Wake Lock API`.
- When Bartender taps **"Listo"** (per item or 1-tap per round):
  - Updates `OrderItem.status = READY` and `readyAt = now()`.
  - Emits `kds:item_ready` so waiter devices show toast *"Mesa X lista en barra"* and trigger `navigator.vibrate(200)`.

### 2.5. Anti-Fraud: Audited Voids & Audit Trail
- `OrderItem` rows are never hard-deleted.
- **Audited Void (`POST /orders/:id/items/:itemId/void`):**
  1. Requires mandatory `reason` and valid 4–6 digit `OWNER` Admin PIN (`@Throttle` limited to 5 req/min).
  2. Rejects if recalculating `newTotal` would drop below `paidCop`.
  3. Marks `OrderItem.status = VOIDED`, creates immutable `VoidLog`, recalculates totals (clearing discount/tip if `subtotal === 0`, auto-closing as `PAID` if `paidCop > 0 && newTotal <= paidCop` or `subtotal > 0 && newTotal === 0`).
  4. **Inventory restoration rule:** Restores `Product.stock` ONLY when `reason` is `"Error de digitación"` or `"Cliente canceló"`; physical loss/spillage (`"Botella rota / derrame"`) and `"Cortesía"` do not restore stock.
  5. Emits `void:created`, `order:updated`, and `table:updated`.
- **General Audit Trail (`AuditLog`):**
  - Records `USER_CREATED`, `USER_UPDATED`, `USER_ACTIVATED`, `USER_DEACTIVATED`, `USER_ROLE_CHANGED`, `PIN_CHANGED`, `PASSWORD_CHANGED`, `TABLE_CREATED`, `TABLE_UPDATED`, `TABLE_ACTIVATED`, `TABLE_DEACTIVATED`, `PRODUCT_PRICE_CHANGED`, and `ORDER_DISCOUNT_APPLIED`. Accessible to `OWNER` via `GET /api/audit`.

### 2.6. Blind Cash Shift ("Caja Ciega")
- **Petty Cash (`CashMovement`):** `CASHIER`/`OWNER` can log `EXPENSE` or `INCOME` (`amountCop >= 1`) during an `OPEN` shift.
- **Closing Rules:**
  - Cannot close shift while `OPEN` orders exist (`409 Conflict`).
  - **Blind UI:** Form asks only for `countedCashCop`, `countedNequiCop`, `countedCardCop`, and optional `notes`. `GET /api/shifts/current` never returns `expected*` or `discrepancy*` fields.
- **Backend Calculation on Close:**
  - `expectedCashCop = baseCashCop + sum(CASH payments) + sum(INCOME movements) - sum(EXPENSE movements)`
  - `expectedNequiCop = sum(NEQUI payments)`
  - `expectedCardCop = sum(CARD payments)`
  - `tipsCop = sum(tipCop of PAID orders in shift)`
  - `discrepancy* = counted* - expected*` (negative = missing / faltante; positive = surplus / sobrante).
  - For `CASHIER`, `POST /api/shifts/close` returns only `{ id, status: "CLOSED", closedAt }`. For `OWNER`, returns full breakdown and exposes `GET /api/shifts/history`.

### 2.7. Simple Inventory (1-to-1) & Team Safety
- Creating a round for products with `trackInventory === true` decrements `product.stock` by `quantity` (allows negative stock rather than blocking live sales; frontend disables ordering when `stock <= 0` and flags `stock <= minStock`).
- **Team Management (`Users`):** `OWNER` can create/edit/activate/deactivate staff. Backend blocks deactivating or demoting the last active `OWNER`, and clears `pinHash` if a user ceases to be `OWNER`.

### 2.8. Owner Dashboard (Real-Time)
Accessible only by `OWNER`:
- **KPI Cards:** `netSalesCop` (excluding tips), `paidSalesCop` (total collected), `tipsCop`, `discountsTotalCop`, `openTabsCop`, `expensesCop`, `voidsCount` & `voidsTotalCop`.
- **Analytics:** `hourlySales` bar chart (America/Bogota) and `topProducts` (top 5 non-voided items), plus payment method breakdown (`CASH`, `NEQUI`, `CARD`, `OTHER`).
- **Live Feeds:** Real-time `VoidLog` feed (`void:created`) and Low Stock alerts with inline stock adjustment.

### 2.9. Platform Super-Admin Console (`/admin`)
- Authenticated via `SUPER_ADMIN_USERNAME` and `SUPER_ADMIN_PASSWORD` env vars (constant-time SHA-256 comparison; blocked in `NODE_ENV=production` if password is missing, shorter than 12 chars, or uses the default placeholder).
- Manages multi-tenant lifecycle: create tenant (optional default 8 tables + 2 bars + template catalog, plus `"Sede Principal"`, `"Caja Principal"`, `"Barra Principal"`, `"Cocina"`), edit plan/limits (`maxBranches`, `maxDevices`, `maxStations`)/subscription/status/features, reset owner password/PIN, and immediately disconnect all tenant Socket.io connections upon setting `status = SUSPENDED`.

### 2.10. Multi-Branch, Multi-Register & Multi-Station Architecture (v1.5.0)
- **Strict `(tenantId, branchId)` Isolation:** All operational requests carry `X-Branch-Id` (or `?branchId=`), validated by `BranchGuard` against `User.allBranches` or `UserBranch`. Cross-branch ID access is rejected with `403`.
- **Progressive Complexity UI:** Single-branch tenants do NOT see the branch selector or `/hq`; single-register branches auto-select their register without prompts; single-station branches auto-display their KDS without station tabs.
- **Multi-Register Shifts:** Multiple `CashRegister`s per branch can operate simultaneous `OPEN` `CashShift`s. Open-order closing checks block only when closing the **last** `OPEN` shift of the branch. `CashShift.grossPaymentsCop` persists exact collected payments (`CASH + NEQUI + CARD + OTHER`) at close.
- **Multi-Station KDS & Catalog Overrides:** Products define `stationKey` (`BAR`, `KITCHEN`, etc.), routed to matching active `Station` per branch on item submission. `BranchProduct` stores per-branch stock, `minStock`, `isActive`, `stationId`, and optional `priceCopOverride`.
- **Thermal Printing Engine (`apps/print-agent`):** `/print-agent` Socket.io namespace authenticates per-branch hashed tokens (`SHA-256`), checks `isAgentOnline(branchId)`, dispatches ESC/POS `STATION_TICKET`, `PRECHECK`, `RECEIPT`, `Z_REPORT`, and `TEST` jobs to LAN printers (`TCP 9100`) with `DRY_RUN=true` preview mode and cash drawer pulse (`ESC p`).
- **Historical Reports & National HQ:** `/reports` aggregates multi-day sales/staff/voids/shifts with `.xlsx` (`exceljs`) and UTF-8 BOM `.csv` export; `/hq` consolidates active branches with live `hq:alert` feeds for `OWNER`s with `allBranches`.
- **Subdomain Login Detection:** `LoginPage` extracts `{slug}` from non-reserved multi-label hostnames (`{slug}.domain.com`) while ignoring `localhost`, IPs, `*.ts.net`, `www`, `app`, `admin`, `api`.

### 2.11. Electronic Invoicing DIAN (MATIAS API) & Liquor Intelligence (v2.0.0)
- **MATIAS API Electronic POS (`src/core/dian`):**
  - Multi-tenant software-house architecture supporting per-tenant or per-branch overrides (`dianEnabled`, `dianEnvironment`: `SANDBOX` | `PRODUCTION`, AES-256-GCM encrypted `dianApiKey`, `dianCompanyId`/`client_uuid`, `dianLegalName`, `dianNit`, `dianTaxType`: `ICO` 8% | `IVA` 19% | `EXEMPT`, `dianPrefix`, `dianResolution`, range, and atomic consecutive `dianNextNumber`).
  - Asynchronous non-blocking issuance (`POST /invoice` `type_document_id: 20`) on closed `PAID` orders; voluntary tip (`tipCop`) is excluded from taxable base (Colombian Law 1935/2018) and menu prices reverse-calculate included ICO/IVA.
  - Anti-duplication consecutive protection: `GET /status` verification before retries on `StatusCode: "98"` or transient errors, background retry worker, manual retry, and electronic Credit Notes (`POST /notes/credit` `type_document_id: 5`).
  - Customer directory (`src/core/customers`) with `"Consumidor Final (222222222222)"` default and DIAN NIT check digit (`computeNitDv`).
- **Combos, Bottle Fractionation & Weighted Average Costing (`src/core/purchases`, `src/modules/orders`):**
  - `ComboComponent` atomic deduction and void restoration for buckets/combos.
  - `BranchProduct.openPortions` rollover deduction and void restoration for shots/portions linked to a `parentProductId` with `portionsPerBottle`.
  - Historical `OrderItem.unitCostCop` snapshot at sale time; `PurchaseInvoice`/`PurchaseItem` supplier receiving recalculating weighted average `Product.costCop` (and cascading to derived bottle portions).
  - Real `cogsCop`, `grossProfitCop`, and `grossMarginPct` exposed in live Dashboard and Reports (screen, print, and Excel `Rentabilidad` sheet).
- **Blind Bottle Count (`src/core/cash-shifts`):** Optional `trackBottleCount` targets counted blindly at shift close (`ShiftBottleCount`), triggering `HQ_ALERT` (`BOTTLE_SHORTAGE`) on negative discrepancies while keeping expected counts hidden from cashiers.
- **Native ESC/POS QR (`apps/print-agent`):** `GS ( k` Model 2 QR encoding + Colombian POS Electronic Equivalent fiscal header & CUDE on 58mm/80mm thermal receipts.

### 2.12. Nightclub Specialization: VIP Palcos, Taquilla Covers, RRPP Promoters & Public Digital QR Menu (v2.5.0)
- **VIP Tables / Palcos (`Table.isVip`, `minConsumptionCop`, `depositCop`):**
  - Tables/palcos can be configured as VIP with an agreed `minConsumptionCop` goal and an optional prior `depositCop` reserve payment.
  - Opening a VIP table automatically copies `Table.minConsumptionCop` to `Order.minConsumptionCop` and registers a `Payment` (`method = OTHER`, `reference = "Abono Reserva Palco"`) for `depositCop` when `> 0`.
  - When requesting Pre-check or Payment while `minConsumptionCop > Math.max(0, subtotalCop - discountCop)`, cashiers/waiters must resolve the shortfall via:
    1. `POST /api/orders/:id/vip-penalty`: Adds `"Consumo Mínimo No Alcanzado"` line item for the exact shortfall (`VIP_PENALTY_APPLIED` audit log).
    2. `POST /api/orders/:id/waive-vip-penalty`: Requires valid Owner PIN + mandatory reason; lowers `Order.minConsumptionCop` to actual consumption (`VIP_PENALTY_WAIVED` audit log).
- **Taquilla Express & Consumable Covers (`src/core/covers`):**
  - Sold at `/box-office` (`POST /api/covers`) against an active `OPEN` `CashShift` in `CASH`, `NEQUI`, or `CARD`, generating 24h-expiring non-colliding `C-XXXX` ticket codes (`CoverStatus`: `ACTIVE`, `EXHAUSTED`, `EXPIRED`, `CANCELLED`), optional RRPP promoter attribution, and ESC/POS `COVER_TICKET` thermal jobs with `GS ( k` native QR.
  - Reconciled by `paymentMethod` inside `CashShiftsService.close()` blind shift totals (`grossPaymentsCop` + expected `CASH`/`NEQUI`/`CARD` include cover sales from that shift).
  - Redeemed at checkout (`POST /api/orders/:id/redeem-cover`): supports manual code or camera QR scan; supports **partial consumption** (deducts up to `remainingBalanceCop` from order total, keeps remaining balance `ACTIVE`) and **full exhaustion** (marks cover `EXHAUSTED`), recording `CoverRedemption` + `Payment` (`method = OTHER`, `reference = "Cover C-XXXX"`).
- **RRPP Promoters & Settlement (`src/core/promoters`, `/reports`):**
  - Tenant-scoped `Promoter` catalog (`name`, `phone`, `document`, `commissionCoverPct`, `commissionVipPct`, `isActive`).
  - Covers sold in Taquilla and Orders opened/updated in POS (`PATCH /api/orders/:id/promoter`) attribute revenue to a promoter.
  - `/reports` -> `"Liquidación RRPP"` (`GET /api/reports/promoters` + Excel/CSV export `dataset=promoters`) computes dual commission: `coversSalesCop * commissionCoverPct / 100` + `vipConsumptionCop * commissionVipPct / 100`.
- **Public Digital QR Menu (`/m/:tenantSlug/:branchCode`, `src/modules/public-menu`):**
  - Public read-only rate-limited endpoint (`GET /api/public/menu/:tenantSlug/:branchCode`) returning brand, active branch categories, public products (`branchPrice ?? productPrice`), combo component summaries, and `?mesa=N` context **without** leaking costs (`costCop`), stock (`stock`), or internal IDs.
  - Printable batch Table QR sheets in `/settings` -> `"Mesas y Zonas"` -> `"Descargar QRs de Mesas"`.

### 2.13. Offline PWA Mode & Zero-Cost Telegram Alerts (v3.0.0)
- **PWA Workbox Caching (`apps/web/vite.config.ts`):**
  - Uses `NetworkFirst` (`networkTimeoutSeconds: 5`) for `/api/*` and `CacheFirst` for static bundle assets (`js`, `css`, `svg`, `png`, `ico`, `woff2`, audio).
- **IndexedDB Local Resilience (`apps/web/src/lib/offline/`):**
  - Stores `cached_catalog`, `cached_tables`, `cached_shift`, `offline_orders`, and `offline_queue` per active `branchId`.
  - When internet drops (`navigator.onLine === false` or network errors), waiters and cashiers keep opening tables (`offline:<clientUuid>`), adding optimistic rounds (optimistically decrementing local stock), generating pre-checks, and registering cash payments.
  - `ShiftGate` retains cached active shifts while offline; `Layout` displays a non-intrusive pending sync banner (`"Modo local sin internet · Comandando en memoria local"`).
  - Automatically drains `offline_queue` in order to `POST /api/sync/batch` on `"online"` event, mapping `clientUuid -> serverId` idempotently across `Order.clientUuid` (`@@unique([tenantId, branchId, clientUuid])`) and `OrderItem.clientUuid`.
- **Telegram Proactive Anti-Fraud Bot ($0 External Cost, `apps/api/src/core/telegram/`):**
  - Supports Tenant-level config with optional per-Branch override (`GET/PATCH /api/telegram/config`, `POST /api/telegram/test`), storing Bot Tokens encrypted via AES-256-GCM.
  - Dispatches non-blocking HTML alerts via `setImmediate` + strict 4s timeout for: blind cash shift shortage, blind bottle shortage, high PIN discounts/courtesies (`>= telegramDiscountThresholdPct`), high-value item voids (`>= telegramVoidThresholdCop`), and VIP minimum consumption waivers.

---

## 3. Seed Data (Colombian Bar Demo)
`apps/api/prisma/seed.ts` provisions `"La 33 Tomadero"` (`slug: "la-33"`, `status: ACTIVE`, `planType: MEDIUM`) with `"Sede Principal"`, `"Caja Principal"`, stations `"Barra Principal"` (`BAR`) and `"Cocina"` (`KITCHEN`), and idempotent backfill:
- **Users (password: `123456`):** `admin` (`OWNER`, `allBranches: true`, PIN `1234`), `caja1` (`CASHIER`), `mesero1` (`WAITER`), `barra1` (`BARTENDER`).
- **Tables:** `Mesa 1`–`Mesa 10` (`Salón Principal`), `Barra 1`–`Barra 2` (`Barra`).
- **Categories & Products (COP):** Cervezas, Cubetas, Botellas, Tragos (`trackInventory: false, sendToKds: false`), and Snacks (including `"Picada Pequeña"` assigned to `KITCHEN`).

---

## 4. Strictly Out of Scope
- Cocktail recipes by ml/oz ingredients (fractional sales track whole-bottle divisions by `portionsPerBottle`).
- Online payment gateways (Wompi, Bold, Stripe).
