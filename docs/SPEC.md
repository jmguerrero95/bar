# SPEC.md - Business Rules & Functional Specification (Bar/Tomadero MVP)

## 1. Roles & Permissions Matrix

| Role | Allowed Actions | Restricted Actions |
| :--- | :--- | :--- |
| **OWNER** | Full access: Owner Dashboard, all floor/bar actions, open/close shifts, authorize voids with PIN, view discrepancies, manage catalog/stock. | None. |
| **CASHIER** | Open/close cash shifts (blind close), register petty cash (`CashMovement`), take orders, process payments, split/merge/move tables, view pre-checks. | **Cannot** see expected cash totals before closing shift. **Cannot** void sent items without Owner PIN. **Cannot** view Owner Dashboard or discrepancy history. |
| **WAITER** | View table map, open tables, add rounds (`OrderItem`), move/merge tables, view digital pre-check & WhatsApp share, receive KDS "Ready" notifications. | **Cannot** process payments (unless allowed by tenant config; default: Cashier/Owner only). **Cannot** void sent items without Owner PIN. **Cannot** access Cash Shift or Dashboard. |
| **BARTENDER** | View Bar KDS screen, mark items `READY`, view quick stock status. | **Cannot** access tables, payments, cash shifts, or Owner Dashboard. |

---

## 2. Core Business Flows & State Machines

### 2.1. Cash Shift Prerequisite
- **Rule:** No `Order` (neither `TABLE` nor `QUICK_BAR`) can be created unless there is an active `CashShift` with `status = OPEN` for the current `tenantId`.
- If no shift is open, the UI must block ordering and prompt the `CASHIER` or `OWNER` to open a shift ("Abrir Turno") with a `baseCashCop` amount (integer $\ge 0$).
- Only **one** `CashShift` can be `OPEN` per `tenantId` at a time.

### 2.2. Tables & Orders (`TABLE` and `QUICK_BAR`)
- **Table States:**
  - `FREE`: No `OPEN` order attached.
  - `OCCUPIED`: Has an active `OPEN` order. Displays elapsed time since `openedAt` and current `totalCop`.
  - `PAYING`: Pre-check has been requested/shown. Still `OPEN` until fully paid.
- **Opening a Table:** Clicking a `FREE` table creates an `Order` (`type = TABLE`, `status = OPEN`), links it to the active `CashShift`, sets `table.status = OCCUPIED`.
- **Quick Bar Sale (`QUICK_BAR`):** Creates an `Order` with `tableId = null`, `type = QUICK_BAR`. Designed for immediate payment at the bar counter; once paid, it closes immediately (`status = PAID`).
- **Rounds (`roundNumber`):**
  - Each time a waiter submits a batch of items to an `OPEN` order, increment `roundNumber` (1, 2, 3...).
  - Recalculate `order.subtotalCop` and `order.totalCop` on the backend inside a Prisma transaction.
- **Move Table:** Reassigns `order.tableId` from Table A to a `FREE` Table B. Table A becomes `FREE`, Table B becomes `OCCUPIED`.
- **Merge Tables:** Moves all `OrderItem` and `Payment` records from Source Order to Target Order, recalculates totals, marks Source Order `CANCELLED`, and sets Source Table to `FREE`.

### 2.3. Payments, Split Bills & Pre-Check
- **Mixed Payments:** An `Order` can have multiple `Payment` records (`CASH`, `NEQUI`, `CARD`, `OTHER`).
- **Split Bill:**
  - *By Equal Parts:* UI calculator divides remaining balance (`totalCop - paidCop`) by $N$ people to assist registering partial payments.
  - *By Selected Items:* UI lets the user select specific `OrderItem`s to calculate a partial payment amount.
- **Closing an Order:** When `sum(payments.amountCop) >= order.totalCop`:
  - `order.paidCop` is updated.
  - `order.status` becomes `PAID` and `closedAt = now()`.
  - If `order.tableId` is present, set `table.status = FREE`.
- **Digital Pre-Check:**
  - "Modo Cliente" button opens a clean, read-only modal showing items, quantities, subtotal, and total in large font (COP format: `$ 45.000`).
  - "Enviar por WhatsApp" button generates a formatted text summary and opens `https://wa.me/?text=...`.

### 2.4. Live Bar KDS (Kitchen/Bar Display System)
- Only `OrderItem`s whose `Product.sendToKds === true` appear on the KDS queue.
- **Item States:** `PENDING` $\rightarrow$ `READY` $\rightarrow$ `DELIVERED` (or `VOIDED`).
- When a new round is submitted:
  - Backend emits Socket.io event to room `tenant:{tenantId}`.
  - KDS displays a card grouped by Order + Round (Table name, Waiter name, items, notes, live elapsed timer).
  - KDS plays an audible alert sound (Web Audio API chime/beep so it works offline without external MP3 dependencies).
  - KDS activates `navigator.wakeLock.request('screen')` to prevent device sleep.
- When Bartender taps **"Listo"**:
  - Updates `OrderItem.status = READY` and `readyAt = now()`.
  - Emits Socket.io event so the assigned Waiter's device vibrates/shows a toast: *"Mesa 4 lista en barra"*.

### 2.5. Anti-Fraud: Audited Voids (Anulaciones)
- Once an `OrderItem` is created, it **cannot** be hard-deleted.
- To void an item (or reduce quantity):
  1. User selects a mandatory reason (e.g., *"Error de digitación"*, *"Cliente canceló"*, *"Botella rota / derrame"*, *"Cortesía"*).
  2. User must enter a valid 4-to-6 digit **Admin PIN** (verified against `pinHash` of any active `OWNER` user in the same `tenantId`).
  3. Backend marks `OrderItem.status = VOIDED`, creates an immutable `VoidLog` record, recalculates `Order` totals, restores stock if `Product.trackInventory === true`, and emits a real-time alert to the Owner Dashboard.

### 2.6. Blind Cash Shift ("Caja Ciega")
- **Petty Cash (`CashMovement`):** Cashier/Owner can log `EXPENSE` (e.g., *"Compra de hielo $15.000"*) or `INCOME` during an `OPEN` shift.
- **Closing Rules:**
  - Cannot close shift if there are `OPEN` orders (UI must warn and list open tables).
  - **Blind UI:** The close-shift form ONLY asks the cashier to input: `countedCashCop`, `countedNequiCop`, `countedCardCop`, and optional `notes`. **NEVER send or display `expected*` totals to the Cashier role before or after closing.**
- **Backend Calculation on Close:**
  - `expectedCashCop = baseCashCop + sum(CASH payments) + sum(INCOME movements) - sum(EXPENSE movements)`
  - `expectedNequiCop = sum(NEQUI payments)`
  - `expectedCardCop = sum(CARD payments)`
  - `discrepancy* = counted* - expected*` (negative value = missing money / faltante).
  - Only `OWNER` can view the full breakdown and discrepancies in the Owner Dashboard.

### 2.7. Simple Inventory (1-to-1)
- When an `OrderItem` is created for a `Product` with `trackInventory === true`, decrement `product.stock` by `quantity` (allow going negative rather than blocking a live bar sale, but flag it as critical).
- When `product.stock <= product.minStock`, flag it as "Stock Bajo" in the Owner Dashboard.

### 2.8. Owner Dashboard (Real-Time)
Accessible only by `OWNER`:
- **KPI Cards:** Total Paid Sales (current shift), Money in Open Tables (projected), Breakdown by Payment Method (`CASH`, `NEQUI`, `CARD`), Total Petty Cash Expenses.
- **Live Anti-Fraud Feed:** Real-time list of `VoidLog` entries for the current shift (item, amount, waiter, authorizer, reason, timestamp).
- **Low Stock Alerts:** List of products where `stock <= minStock`.
- **Shift History:** Past closed shifts showing expected vs. counted vs. discrepancy.

---

## 3. Seed Data (Colombian Bar Demo)
The Prisma seed script (`apps/api/prisma/seed.ts`) MUST create a ready-to-demo tenant:
- **Tenant:** `"La 33 Tomadero"` (`slug: "la-33"`, `status: ACTIVE`, `planType: MEDIUM`, `features: { inventory: true, dian: false }`).
- **Users (password for all: `123456`):**
  - `admin` (`OWNER`, Admin PIN: `1234`)
  - `caja1` (`CASHIER`)
  - `mesero1` (`WAITER`)
  - `barra1` (`BARTENDER`)
- **Tables:** `Mesa 1` through `Mesa 10`, plus `Barra 1`, `Barra 2`.
- **Categories & Products (COP):**
  - *Cervezas:* Poker ($5.000), Águila Light ($5.500), Club Colombia Dorada ($6.500), Corona ($9.000)
  - *Cubetas:* Cubeta x6 Poker ($28.000), Cubeta x6 Club Colombia ($36.000)
  - *Botellas:* Aguardiente Antioqueño 750ml ($75.000), Ron Viejo de Caldas 750ml ($85.000)
  - *Tragos:* Shot Aguardiente ($5.000), Trago Ron ($8.000)
  - *Snacks:* Papas de Limón ($4.000), Maní Salado ($3.500), Picada Pequeña ($25.000)

---

## 4. Strictly Out of Scope (Do NOT Implement)
- DIAN electronic invoicing, tax calculations (IVA/ICO), or accounting exports.
- Cocktail recipes / ml-oz ingredient deductions.
- Thermal printer Bluetooth/USB/Wi-Fi drivers.
- Online payment gateways (Wompi, Bold, Stripe).
- Super-Admin panel UI.