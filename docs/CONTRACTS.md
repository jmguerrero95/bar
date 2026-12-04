# CONTRACTS.md - API REST & Socket.io Contracts (Bar/Tomadero v3.0.0)

All shared Zod schemas, TypeScript types, enums, and Socket.io event name constants live in `packages/shared` (`@app/shared`) and are imported by both `apps/api` and `apps/web`.

## 1. General API Conventions

* **Base URL:** `/api` (proxied by Nginx to `apps/api:3000`).
* **Authentication:** `Authorization: Bearer <jwt_token>` header on all endpoints except `/api/health`, `/api/auth/login`, and `/api/platform/login`.
* **Tenant & Branch Isolation:** `tenantId` is **NEVER** accepted in request body or query params (extracted from `req.user.tenantId` in `JwtStrategy`). Operational endpoints use `BranchGuard`, reading `X-Branch-Id` header (or `?branchId=` query fallback), validating `User.allBranches` or `UserBranch` access and resolving `@CurrentBranch()`.
* **Platform Super-Admin Auth:** `/api/platform/*` (except `/login`) requires a JWT signed with `isPlatformAdmin: true` and `role: "SUPER_ADMIN"` validated by `SuperAdminGuard`.
* **Rate Limiting:** Global throttler (`120 req / 60s`), tightened to `5 req / 60s` on `/api/auth/login`, `/api/auth/verify-pin`, `/api/orders/:id/items/:itemId/void`, `/api/orders/:id/discount`, and `/api/platform/login`.
* **Currency Format:** All money fields end in `Cop` and are integers (e.g., `12000` for `$ 12.000`).
* **Standard Error Response:**
  ```json
  {
    "statusCode": 400,
    "error": "Bad Request",
    "message": "Descripción clara del error en español para la UI"
  }
  ```

---

## 2. REST API Endpoints

### 2.1. Healthcheck
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Checks API and PostgreSQL connectivity. Returns `{ status: "ok", db: "up" }`. |

### 2.2. Authentication (`src/core/auth`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public (5/min) | `{ tenantSlug: string, username: string, password: string }` | `{ accessToken: string, user: { id, name, username, role, tenantId, tenantName } }` |
| `GET` | `/api/auth/me` | All | — | Current user profile + `tenantFeatures` + `tenantPlan`. |
| `POST` | `/api/auth/verify-pin` | All (5/min) | `{ pin: string }` | `{ valid: boolean, authorizedById?: string, authorizedByName?: string }` |

### 2.3. Team & Users (`src/core/users`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/users` | `OWNER` | — | Lists tenant users (`{ id, name, username, role, isActive, hasPin, createdAt }`). |
| `POST` | `/api/users` | `OWNER` | `{ name, username, password, role, pin? }` | Creates user and logs `USER_CREATED`. |
| `PATCH` | `/api/users/:id` | `OWNER` | `{ name?, role?, isActive?, password?, pin? \| null }` | Updates user; prevents removing/deactivating last active `OWNER`; clears `pinHash` if role changes away from `OWNER`; logs audit events. |

### 2.4. Audit Log (`src/core/audit`)
| Method | Endpoint | Roles | Request Body / Query | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/audit` | `OWNER` | Query: `?limit=50` (clamped `1..200`) | Returns recent `AuditLog` entries with `user: { name, role }` newest first. |

### 2.5. Cash Shifts & Petty Cash (`src/core/cash-shifts`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/shifts/current` | All | — | Returns the active `OPEN` `CashShift` (with `openedBy` and `cashMovements`) or `null`. **NEVER** returns `expected*`, `counted*`, or `discrepancy*` fields. |
| `POST` | `/api/shifts/open` | `OWNER`, `CASHIER` | `{ baseCashCop: number }` | Opens a new shift. Fails with `409` if a shift is already `OPEN`. Emits `shift:updated`. |
| `POST` | `/api/shifts/movements` | `OWNER`, `CASHIER` | `{ type: "EXPENSE" \| "INCOME", amountCop: number, reason: string }` | Logs a petty cash movement (`amountCop >= 1`) on the active shift. Emits `shift:updated`. |
| `POST` | `/api/shifts/close` | `OWNER`, `CASHIER` | `{ countedCashCop: number, countedNequiCop: number, countedCardCop: number, notes?: string }` | Fails with `409` if `OPEN` orders exist. Computes `expected*`, `discrepancy*`, and `tipsCop`. For `CASHIER`, returns `{ id, status: "CLOSED", closedAt }` **WITHOUT** expected/discrepancy fields. For `OWNER`, returns full shift record. Emits `shift:updated`. |
| `GET` | `/api/shifts/history` | `OWNER` | Query: `?limit=20` | List of closed shifts with `expected*`, `counted*`, `discrepancy*`, `tipsCop`, `openedBy`, and `closedBy`. |

### 2.6. Catalog & Simple Inventory (`src/core/catalog`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/catalog` | All | — | Returns active `categories` with their active `products` (ordered by `sortOrder` / `name`). |
| `GET` | `/api/catalog/manage` | `OWNER` | — | Returns all `categories` and `products` (including inactive) for management. |
| `POST` | `/api/catalog/categories` | `OWNER` | `{ name, sortOrder? }` | Creates category (`409` on duplicate name within tenant). |
| `PATCH` | `/api/catalog/categories/:id` | `OWNER` | `{ name?, sortOrder?, isActive? }` | Updates category details or active status. |
| `POST` | `/api/catalog/products` | `OWNER` | `{ categoryId, name, priceCop, trackInventory?, stock?, minStock?, sendToKds? }` | Creates a product. |
| `PATCH` | `/api/catalog/products/:id` | `OWNER` | Partial product fields (`isActive?` included) | Updates product; logs `PRODUCT_PRICE_CHANGED` in `AuditLog` when `priceCop` changes. |
| `PATCH` | `/api/catalog/products/:id/stock` | `OWNER` | `{ stock: number }` | Direct stock adjustment ($\ge 0$). |

### 2.7. Tables & Zones (`src/modules/tables`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/tables` | `OWNER`, `CASHIER`, `WAITER` | — | Returns active tables ordered by `zone, number`, with `status`, `zone`, `capacity`, active `OPEN` order summary (`orderId`, `openedAt`, `totalCop`, `paidCop`, `waiterName`, `itemsCount`, `pendingKdsCount`). |
| `GET` | `/api/tables/manage` | `OWNER` | — | Returns all tables (including inactive) with `hasOpenOrder` summary. |
| `POST` | `/api/tables` | `OWNER` | `{ name, number, capacity?, zone? }` | Creates table, emits `table:updated`, logs `TABLE_CREATED`. |
| `PATCH` | `/api/tables/:id` | `OWNER` | `{ name?, number?, capacity?, zone?, isActive? }` | Updates table (blocks deactivating with `OPEN` order), emits `table:updated`, logs audit event. |
| `PATCH` | `/api/tables/:id/status` | `OWNER`, `CASHIER`, `WAITER` | `{ status: "OCCUPIED" \| "PAYING" }` | Marks table `OCCUPIED` or `PAYING` and emits `table:updated`. |

### 2.8. Orders, Rounds, Tips, Discounts, Splits & Voids (`src/modules/orders`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/orders/open` | `OWNER`, `CASHIER`, `WAITER` | — | Lists all `OPEN` orders in the active shift (`TABLE` and `QUICK_BAR`). |
| `GET` | `/api/orders/:id` | `OWNER`, `CASHIER`, `WAITER` | — | Full order detail: `items` (with `product`, `addedBy`), `payments`, `table`, `waiter`, `subtotalCop`, `discountCop`, `discountReason`, `tipCop`, `totalCop`, `paidCop`. |
| `POST` | `/api/orders` | `OWNER`, `CASHIER`, `WAITER` | `{ type: "TABLE" \| "QUICK_BAR", tableId?: string, notes?: string }` | Requires `OPEN` shift. Creates order, marks active `FREE` table `OCCUPIED`, emits `order:updated` & `table:updated`. |
| `POST` | `/api/orders/:id/items` | `OWNER`, `CASHIER`, `WAITER` | `{ items: [{ productId: string, quantity: number, notes?: string }] }` | Requires `OPEN` shift & `OPEN` order. Adds round (`roundNumber + 1`), decrements stock if `trackInventory`, recalculates totals, emits `kds:round_created` (if `sendToKds` items exist), `order:updated`, and `table:updated`. |
| `POST` | `/api/orders/:id/move` | `OWNER`, `CASHIER`, `WAITER` | `{ targetTableId: string }` | Moves order to active `FREE` table; frees source table; emits `table:updated` & `order:updated`. |
| `POST` | `/api/orders/:id/merge` | `OWNER`, `CASHIER`, `WAITER` | `{ targetOrderId: string }` | Merges items/payments/discounts/tips into `targetOrderId`, cancels source, frees source table, auto-closes target if covered, emits `table:updated` & `order:updated`. |
| `POST` | `/api/orders/:id/split` | `OWNER`, `CASHIER`, `WAITER` | `{ items: [{ orderItemId: string, quantity: number }] }` | Moves selected quantities into a new `QUICK_BAR` order; blocked if discount active, all units selected, or remaining total `< paidCop`. Auto-closes source if covered. Returns `{ sourceOrder, splitOrder }`. |
| `PATCH` | `/api/orders/:id/tip` | `OWNER`, `CASHIER`, `WAITER` | `{ tipCop: number }` | Updates voluntary tip ($\ge 0$); rejects if `subtotalCop === 0 && tipCop > 0` or `newTotal < paidCop`; auto-closes if `paidCop > 0 && totalCop <= paidCop`. |
| `POST` | `/api/orders/:id/discount` | `OWNER`, `CASHIER`, `WAITER` (5/min) | `{ type: "PERCENT" \| "AMOUNT", value: number, reason: string, adminPin: string }` | Verifies `OWNER` PIN, applies discount (100% clears tip and closes order), blocks if `newTotal < paidCop`, logs `ORDER_DISCOUNT_APPLIED` in `AuditLog`, emits `order:updated` & `table:updated`. |
| `POST` | `/api/orders/:id/items/:itemId/void` | `OWNER`, `CASHIER`, `WAITER` (5/min) | `{ adminPin: string, reason: string }` | Verifies `OWNER` PIN, blocks if `newTotal < paidCop`, marks `VOIDED`, creates `VoidLog`, restores stock only for `"Error de digitación"` / `"Cliente canceló"`, recalculates totals (auto-closes if covered/zero), emits `void:created`, `order:updated`, and `table:updated`. |
| `POST` | `/api/orders/:id/cancel` | `OWNER`, `CASHIER`, `WAITER` | — | Cancels empty `OPEN` order (no non-voided items and `paidCop === 0`), frees table, emits `order:updated` & `table:updated`. |

### 2.9. Payments (`src/core/payments`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/orders/:id/payments` | `OWNER`, `CASHIER` | `{ payments: [{ method: "CASH" \| "NEQUI" \| "CARD" \| "OTHER", amountCop: number, reference?: string }] }` | Registers mixed/partial payments. Non-cash methods are applied first (rejected if exceeding remaining balance); cash overpayment returns `changeCop`. If `paidCop >= totalCop`, closes order (`PAID`) and frees table. Emits `order:updated` & `table:updated`. |

### 2.10. Live Bar KDS (`src/modules/kds`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/kds/queue` | `OWNER`, `BARTENDER` | — | Returns all `PENDING` and `READY` items (`sendToKds === true`) from `OPEN` orders, grouped by `orderId` + `roundNumber`. |
| `PATCH` | `/api/kds/items/:itemId/ready` | `OWNER`, `BARTENDER` | — | Marks item `READY`, sets `readyAt`, emits `kds:item_ready`. |
| `PATCH` | `/api/kds/rounds/ready` | `OWNER`, `BARTENDER` | `{ orderId: string, roundNumber: number }` | 1-tap action: marks all `PENDING` items in that round as `READY` and emits `kds:item_ready`. |

### 2.11. Owner Dashboard (`src/modules/dashboard`)
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/dashboard/summary` | `OWNER` | Active shift KPIs: `activeShiftId`, `paidSalesCop`, `netSalesCop`, `tipsCop`, `discountsTotalCop`, `openTabsCop`, `byMethod: { CASH, NEQUI, CARD, OTHER }`, `expensesCop`, `voidsCount`, `voidsTotalCop`, `hourlySales`, `topProducts`. |
| `GET` | `/api/dashboard/voids` | `OWNER` | Live list of `VoidLog` entries for the active shift (newest first). |
| `GET` | `/api/dashboard/low-stock` | `OWNER` | Active products where `trackInventory === true` and `stock <= minStock`. |

### 2.12. Platform Super-Admin (`src/core/platform`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/platform/login` | Public (5/min) | `{ username: string, password: string }` | Authenticates against `SUPER_ADMIN_USERNAME`/`SUPER_ADMIN_PASSWORD` env vars; returns `{ accessToken, user: { username, role: "SUPER_ADMIN" } }`. |
| `GET` | `/api/platform/tenants` | `SUPER_ADMIN` | — | Lists all tenants with counts (`users`, `tables`, `products`, `orders`) and `hasOpenShift`. |
| `POST` | `/api/platform/tenants` | `SUPER_ADMIN` | `{ name, slug, planType?, status?, maxDevices?, maxStations?, ownerName, ownerUsername, ownerPassword, ownerPin, seedTemplate? }` | Creates tenant + initial `OWNER` + optional template tables & catalog. |
| `PATCH` | `/api/platform/tenants/:id` | `SUPER_ADMIN` | `{ name?, status?, planType?, maxDevices?, maxStations?, subscriptionEndsAt?, features? }` | Updates tenant config; setting `status: "SUSPENDED"` immediately disconnects all tenant sockets. |
| `POST` | `/api/platform/tenants/:id/reset-owner-credentials` | `SUPER_ADMIN` | `{ password?, pin? }` | Updates password and/or PIN of the earliest active `OWNER` of that tenant. |

### 2.13. Branches, Cash Registers & Stations (`src/core/branches`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/branches` | All | — | Accessible active branches for current user. |
| `GET` | `/api/branches/manage` | `OWNER` (`allBranches`) | — | `{ maxBranches, branches }` with counts & open shift count. |
| `POST` | `/api/branches` | `OWNER` (`allBranches`) | `{ name, code, city, address?, phone? }` | Enforces `Tenant.maxBranches`; provisions default register, `BAR` & `KITCHEN` stations, 6 tables, and `BranchProduct` entries. |
| `PATCH` | `/api/branches/:id` | `OWNER` (`allBranches`) | `{ name?, city?, address?, phone?, isActive? }` | Updates branch; blocks deactivating with open shifts or last active branch. |
| `GET` / `POST` / `PATCH` | `/api/registers` (`/:id`) | All (`GET`), `OWNER` | `{ name?, isActive? }` | Manages cash registers in current branch (blocks deactivating open/last register). |
| `GET` / `POST` / `PATCH` | `/api/stations` (`/:id`) | All (`GET`), `OWNER` | `{ name?, key?, sortOrder?, isActive? }` | Manages KDS stations in current branch (blocks deactivating last active station). |
| `GET` | `/api/shifts/active` | All | — | Returns `{ shifts, registers }` for all open shifts and active registers in the branch. |
| `PATCH` | `/api/catalog/products/:id/branch` | `OWNER` | `{ priceCopOverride?, stock?, minStock?, isActive?, stationId? }` | Updates branch-specific catalog price override, stock, and availability. |

### 2.14. Thermal Printers & Jobs (`src/core/printing`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/printers` | All | Query: `?limit=10` (`1..50`) | `{ agentOnline, printers, recentJobs }`. |
| `GET` | `/api/printers/jobs` | `OWNER` | Query: `?limit=30` (`1..50`) | Recent print job history for the active branch ordered by `createdAt DESC`. |
| `POST` / `PATCH` / `DELETE` | `/api/printers` (`/:id`) | `OWNER` | `{ name, type, host?, port?, widthMm?, role, stationId?, openCashDrawer?, isActive? }` | Manages printers (`NETWORK`, `USB`, `BROWSER`). |
| `POST` | `/api/branches/:id/print-agent-token` | `OWNER` | — | Generates one-time SHA-256 hashed agent token (`{ branchId, branchName, token }`). |
| `POST` | `/api/printers/:id/test` | `OWNER` | — | Enqueues `TEST` print job to online agent. |
| `POST` | `/api/printing/precheck/:orderId` | `OWNER`, `CASHIER`, `WAITER` | — | Dispatches `PRECHECK` job to active `CASHIER` thermal printer. |
| `POST` | `/api/printing/receipt/:orderId` | `OWNER`, `CASHIER` | — | Dispatches `RECEIPT` job (with cash drawer pulse if enabled). |
| `POST` | `/api/printing/z-report/:shiftId` | `OWNER` | — | Dispatches `Z_REPORT` closing summary for closed shift. |

### 2.15. Historical Reports & National HQ (`src/modules/reports`, `src/modules/hq`)
| Method | Endpoint | Roles | Query Params | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/reports/overview` | `OWNER` | `?from=&to=&branchId=&cashRegisterId=` | `{ range, kpis, dailySeries, byMethod, byCategory, topProducts }` (`branchId=ALL` requires `allBranches`). |
| `GET` | `/api/reports/staff` | `OWNER` | `?from=&to=&branchId=` | Per-staff orders, `netSalesCop`, `tipsCop`, `avgTicketCop`, `voidsRequestedCount`, `voidRatePct`. |
| `GET` | `/api/reports/export` | `OWNER` | `?format=xlsx\|csv&dataset=sales\|shifts\|staff\|voids&from=&to=&branchId=&cashRegisterId=` | Streams `.xlsx` (ExcelJS) or UTF-8 BOM `.csv` attachment. |
| `GET` | `/api/hq/overview` | `OWNER` (`allBranches`) | `?from=&to=&city=` | National `{ range, cities, kpis, branches, alerts }` across all active branches. |

### 2.16. DIAN Electronic Invoicing, Customers & Purchases (`src/core/dian`, `src/core/customers`, `src/core/purchases`) — v2.0.0
| Method | Endpoint | Roles | Body / Query | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `PATCH` | `/api/platform/tenants/:id/dian-config` | `SUPER_ADMIN` | `DianConfigSchema` | Encrypts API/technical keys (AES-256-GCM) and returns masked summary. |
| `POST` | `/api/platform/tenants/:id/dian-test-connection` | `SUPER_ADMIN` | `DianConfigSchema` | Tests MATIAS API auth/connectivity without mutating orders. |
| `GET` | `/api/dian/status` | Authenticated | — | `{ enabled, configured, environment, prefix, legalName, nit, taxType, taxRate, pendingCount, failedCount }`. |
| `GET` | `/api/dian/orders` | `OWNER`, `CASHIER` | `?status=` | Recent paid orders with DIAN status, number, CUDE, QR, credit note & customer. |
| `POST` | `/api/dian/orders/:id/retry` | `OWNER`, `CASHIER` | — | Runs `GET /status` check then retries MATIAS emission using reserved consecutive. |
| `POST` | `/api/dian/orders/:id/credit-note` | `OWNER` | `{ reason }` | Issues electronic credit note (`type_document_id: 5`) against issued order. |
| `GET` | `/api/customers` | `OWNER`, `CASHIER`, `WAITER` | `?search=` | Searches up to 15 tenant customers by document, name, or email. |
| `POST` | `/api/customers` | `OWNER`, `CASHIER` | `CreateCustomerSchema` | Upserts customer by `(tenantId, docType, docNumber)`. |
| `PATCH` | `/api/customers/:id` | `OWNER`, `CASHIER` | `UpdateCustomerSchema` | Updates tenant customer fields. |
| `GET` | `/api/purchases` | `OWNER`, `CASHIER` | `?from=&to=` | Lists branch purchase invoices with items and user. |
| `POST` | `/api/purchases` | `OWNER`, `CASHIER` | `CreatePurchaseSchema` | Increments stock, recalculates weighted average `costCop` (+ child portions), logs audit. |
| `GET` | `/api/shifts/bottle-targets` | `OWNER`, `CASHIER` | — | Lists `trackBottleCount` products blindly (no expected stock exposed). |

### 2.17. Nightclub V2.5: Covers, VIP Palcos, Promoters RRPP & Public QR Menu (`src/core/covers`, `src/core/promoters`, `src/modules/public-menu`) — v2.5.0
| Method | Endpoint | Roles | Body / Query | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/covers` | `OWNER`, `CASHIER` | `CreateCoverSchema` | Issues 1–50 `C-XXXX` cover tickets against open shift, increments shift gross, enqueues `COVER_TICKET` print job. |
| `GET` | `/api/covers/recent` | `OWNER`, `CASHIER` | `?limit=` | Lists recent branch covers with promoter & issuer. |
| `POST` | `/api/covers/:id/reprint` | `OWNER`, `CASHIER` | — | Re-enqueues `COVER_TICKET` thermal print job. |
| `GET` | `/api/covers/validate/:code` | Authenticated | — | Validates status/expiry/remaining balance (`isValid`, `reason?`). Auto-expires past-due tickets. |
| `POST` | `/api/orders/:id/redeem-cover` | `OWNER`, `CASHIER` | `RedeemCoverSchema` | Atomically applies up to `remainingBalanceCop` onto order, logs `CoverRedemption` + `Payment(OTHER)`. |
| `POST` | `/api/orders/:id/vip-penalty` | `OWNER`, `CASHIER`, `WAITER` | `ApplyVipPenaltySchema` | Appends shortfall line item when `minConsumptionCop` is unmet. |
| `POST` | `/api/orders/:id/waive-vip-penalty` | `OWNER`, `CASHIER`, `WAITER` | `WaiveVipPenaltySchema` | Requires Owner PIN + reason; lowers `minConsumptionCop` to current consumption and audits. |
| `PATCH` | `/api/orders/:id/promoter` | `OWNER`, `CASHIER`, `WAITER` | `AssignPromoterSchema` | Assigns or clears active `promoterId` on an order. |
| `GET` | `/api/promoters` | `OWNER`, `CASHIER`, `WAITER` | `?activeOnly=true` | Lists tenant promoters for Taquilla, Order selector & Settings. |
| `POST` | `/api/promoters` | `OWNER` | `CreatePromoterSchema` | Creates promoter with `commissionCoverPct` and `commissionVipPct`. |
| `PATCH` | `/api/promoters/:id` | `OWNER` | `UpdatePromoterSchema` | Updates promoter metadata, commissions, or active status. |
| `GET` | `/api/reports/promoters` | `OWNER` | `?from=&to=&branchId=` | Returns per-promoter cover + VIP sales & calculated dual commissions. |
| `GET` | `/api/public/menu/:tenantSlug/:branchCode` | Public (rate-limited) | — | Returns public active categories & products (no costs/stock exposed). |

### 2.18. Offline Sync & Telegram Bot Alerts (`src/core/sync`, `src/core/telegram`) — v3.0.0
| Method | Endpoint | Roles | Body / Query | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/sync/batch` | `OWNER`, `CASHIER`, `WAITER` | `SyncBatchSchema` | Processes ordered offline mutations (`CREATE_ORDER`, `ADD_ITEMS`, `CANCEL_ORDER`, `RECORD_PAYMENT`) idempotently by `clientUuid`/`idempotencyKey`. Returns `{ processed, mappings, errors }`. |
| `GET` | `/api/telegram/config` | `OWNER` | — | Returns Telegram Bot scope, masked token, chatId, alert toggles & thresholds. |
| `PATCH` | `/api/telegram/config` | `OWNER` | `UpdateTelegramConfigSchema` | Encrypts Bot Token (AES-256-GCM) and updates Tenant/Branch alert settings; emits `telegram:status`. |
| `POST` | `/api/telegram/test` | `OWNER` | `TestTelegramMessageSchema` | Sends diagnostic HTML message to Telegram with 4s timeout. |

---

## 3. Socket.io Real-Time Contracts

### Connection & Room Isolation
* **Endpoint:** `/socket.io` (proxied by Nginx with WebSocket Upgrade headers).
* **Auth:** Client sends JWT + optional `branchId` in handshake: `io("/", { auth: { token, branchId } })`. Client emits `"branch:switch"` `{ branchId }` to move between authorized branch rooms.
* **Room Joining:** Server joins sockets to `tenant:${tenantId}`, `tenant:${tenantId}:branch:${branchId}` (when branch access is verified), and `tenant:${tenantId}:hq` (when `role === "OWNER" && allBranches`).
* **Print Agent Namespace (`/print-agent`):** Authenticates via `{ branchId, token }`, joins branch agent room, receives `"print:job"`, and acknowledges `"print:ack"` `{ jobId, status: "PRINTED" | "FAILED", error? }`. Server emits `"printer:status"` and `"print:ack"` to branch room.
* **Client Reconnection:** Frontend enables automatic reconnection and re-fetches active state on `reconnect` event.

### Event Constants (`packages/shared/src/socket-events.ts`)

| Event Name | Direction | Payload | Triggered When |
| :--- | :--- | :--- | :--- |
| `table:updated` | Server $\rightarrow$ Client (Branch) | `{ tableId, status, orderId, totalCop }` | Table created/updated/opened/moved/merged/set to `PAYING`/freed. |
| `order:updated` | Server $\rightarrow$ Client (Branch) | `{ orderId, tableId, totalCop, paidCop, status }` | Order created, round added, tip/discount/split/void applied, cancelled, or payment registered. |
| `kds:round_created` | Server $\rightarrow$ Client (Branch) | `{ orderId, orderNumber, tableName, waiterName, roundNumber, stationId, stationName, items, sentAt }` | New round submitted with `sendToKds` items. |
| `kds:item_ready` | Server $\rightarrow$ Client (Branch) | `{ orderId, tableName, waiterId, roundNumber, itemIds }` | Station marks item/round ready. |
| `void:created` | Server $\rightarrow$ Client (Branch) | `{ voidLogId, tableName, productName, amountCop, reason, requestedByName, authorizedByName, createdAt }` | Item voided with Admin PIN. |
| `shift:updated` | Server $\rightarrow$ Client (Branch) | `{ shiftId, cashRegisterId, status }` | Cash shift opened, movement logged, or shift closed. |
| `printer:status` | Server $\rightarrow$ Client (Branch) | `{ branchId, online }` | Print agent connects or disconnects. |
| `print:ack` | Server $\rightarrow$ Client (Branch) | `{ jobId, status, error? }` | Print job succeeds or fails on local agent. |
| `hq:alert` | Server $\rightarrow$ Client (HQ) | `{ type, branchId, ... }` | Void created, negative shift shortage, or `BOTTLE_SHORTAGE`. |
| `dian:updated` | Server $\rightarrow$ Client (Branch) | `{ orderId, dianStatus, dianNumber, dianCude, dianQrCode, dianError }` | Asynchronous MATIAS DIAN issuance completes, retries, or fails. |
| `cover:updated` | Server $\rightarrow$ Client (Branch) | `{ action, code?, count?, remainingBalanceCop?, status? }` | Cover tickets emitted in Taquilla or redeemed at order payment. |
| `telegram:status` | Server $\rightarrow$ Client (Branch) | `{ enabled }` | Telegram bot alert configuration updated. |

---

## 4. `packages/shared` Mandatory Exports
1. **Enums & Zod Schemas:** `UserRole`, `TableStatus`, `OrderType`, `OrderStatus`, `OrderItemStatus`, `PaymentMethod`, `CashShiftStatus`, `CashMovementType`, `TenantStatus`, `PlanType`, `PrinterType`, `PrinterRole`, `PrintJobKind`, `PrintJobStatus`, `DianEnvironment`, `DianStatus`, `DianTaxType`, `CustomerDocType`, `CoverStatus`.
2. **Zod Request Schemas & DTOs:** `auth`, `branches`, `catalog`, `covers`, `customers`, `dian`, `orders`, `payments`, `platform`, `printers`, `promoters`, `purchases`, `reports`, `shifts`, `sync`, `tables`, `telegram`, `users`.
3. **Socket Constants:** `SOCKET_EVENTS` and `SocketEventName`.
4. **Utilities & DTO Interfaces:** `formatCop(amount: number): string`, `KdsItemDto`, `TableSummaryDto`.
