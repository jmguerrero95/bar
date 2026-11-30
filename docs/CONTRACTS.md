# CONTRACTS.md - API REST & Socket.io Contracts (Bar/Tomadero MVP)

All shared Zod schemas, TypeScript types, enums, and Socket.io event name constants MUST live in `packages/shared` and be imported by both `apps/api` and `apps/web`.

## 1. General API Conventions

* **Base URL:** `/api` (proxied by Nginx to `apps/api`).
* **Authentication:** `Authorization: Bearer <jwt_token>` header on all endpoints except `/api/health` and `/api/auth/login`.
* **Tenant Isolation:** `tenantId` is **NEVER** accepted in request body or query params. It is always extracted from `req.user.tenantId` inside the JWT.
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
| Method | Endpoint | Roles | Request Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | `{ tenantSlug: string, username: string, password: string }` | `{ accessToken: string, user: { id, name, username, role, tenantId, tenantName } }` |
| `GET` | `/api/auth/me` | All | — | Current user profile + tenant features/plan info. |
| `POST` | `/api/auth/verify-pin` | All | `{ pin: string }` | `{ valid: boolean, authorizedById?: string, authorizedByName?: string }` |

### 2.3. Cash Shifts & Petty Cash (`src/core/cash-shifts`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/shifts/current` | All | — | Returns the active `OPEN` `CashShift` or `null`. **NEVER** returns `expected*` totals. |
| `POST` | `/api/shifts/open` | `OWNER`, `CASHIER` | `{ baseCashCop: number }` | Opens a new shift. Fails with `409` if a shift is already `OPEN`. |
| `POST` | `/api/shifts/movements` | `OWNER`, `CASHIER` | `{ type: "EXPENSE" \| "INCOME", amountCop: number, reason: string }` | Logs a petty cash movement on the active shift. |
| `POST` | `/api/shifts/close` | `OWNER`, `CASHIER` | `{ countedCashCop: number, countedNequiCop: number, countedCardCop: number, notes?: string }` | Fails with `409` if `OPEN` orders exist. For `CASHIER`, returns `{ id, status: "CLOSED", closedAt }` **WITHOUT** expected/discrepancy fields. For `OWNER`, returns full breakdown. |
| `GET` | `/api/shifts/history` | `OWNER` | Query: `?limit=20` | List of closed shifts with `expected*`, `counted*`, and `discrepancy*` fields. |

### 2.4. Catalog & Simple Inventory (`src/core/catalog` & `src/modules/inventory`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/catalog` | All | — | Returns active `categories` with their active `products` (ordered by `sortOrder`). |
| `POST` | `/api/catalog/products` | `OWNER` | `{ categoryId, name, priceCop, trackInventory, stock, minStock, sendToKds }` | Creates a product. |
| `PATCH` | `/api/catalog/products/:id` | `OWNER` | Partial product fields | Updates product details or price. |
| `PATCH` | `/api/catalog/products/:id/stock` | `OWNER` | `{ stock: number }` | Direct stock adjustment. |

### 2.5. Tables (`src/modules/tables`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/tables` | `OWNER`, `CASHIER`, `WAITER` | — | Returns all active tables with their current `status` and summary of active `OPEN` order (if any: `orderId`, `openedAt`, `totalCop`, `paidCop`, `waiterName`). |
| `PATCH` | `/api/tables/:id/status` | `OWNER`, `CASHIER`, `WAITER` | `{ status: "OCCUPIED" \| "PAYING" }` | Used to mark a table as `PAYING` when pre-check is requested. |

### 2.6. Orders, Rounds & Voids (`src/modules/orders`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/orders/open` | `OWNER`, `CASHIER`, `WAITER` | — | Lists all `OPEN` orders in the active shift (both `TABLE` and `QUICK_BAR`). |
| `GET` | `/api/orders/:id` | `OWNER`, `CASHIER`, `WAITER` | — | Full order detail: `items`, `payments`, `table`, `waiter`, totals. |
| `POST` | `/api/orders` | `OWNER`, `CASHIER`, `WAITER` | `{ type: "TABLE" \| "QUICK_BAR", tableId?: string, notes?: string }` | Requires `OPEN` shift. Creates order and marks table `OCCUPIED`. |
| `POST` | `/api/orders/:id/items` | `OWNER`, `CASHIER`, `WAITER` | `{ items: [{ productId: string, quantity: number, notes?: string }] }` | Adds a new round (`roundNumber + 1`), decrements stock if `trackInventory`, recalculates order totals, emits KDS event. |
| `POST` | `/api/orders/:id/move` | `OWNER`, `CASHIER`, `WAITER` | `{ targetTableId: string }` | Moves order to a `FREE` table. |
| `POST` | `/api/orders/:id/merge` | `OWNER`, `CASHIER`, `WAITER` | `{ targetOrderId: string }` | Merges current order into `targetOrderId`, cancels source, frees source table. |
| `POST` | `/api/orders/:id/items/:itemId/void` | `OWNER`, `CASHIER`, `WAITER` | `{ adminPin: string, reason: string }` | Verifies `OWNER` PIN, marks item `VOIDED`, creates `VoidLog`, restores stock, recalculates totals, emits `void:created`. |

### 2.7. Payments (`src/core/payments`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/orders/:id/payments` | `OWNER`, `CASHIER` | `{ payments: [{ method: "CASH" \| "NEQUI" \| "CARD" \| "OTHER", amountCop: number, reference?: string }] }` | Registers one or more payments (supports mixed & partial/split payments). If `paidCop >= totalCop`, marks order `PAID` and frees table. |

### 2.8. Live Bar KDS (`src/modules/kds`)
| Method | Endpoint | Roles | Request Body | Response / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/kds/queue` | `OWNER`, `BARTENDER` | — | Returns all `PENDING` and `READY` items (`sendToKds === true`) from `OPEN` orders, grouped by `orderId` + `roundNumber`. |
| `PATCH` | `/api/kds/items/:itemId/ready` | `OWNER`, `BARTENDER` | — | Marks item `READY`, sets `readyAt`, emits `kds:item_ready`. |
| `PATCH` | `/api/kds/rounds/ready` | `OWNER`, `BARTENDER` | `{ orderId: string, roundNumber: number }` | 1-tap action: marks all `PENDING` items in that round as `READY` and emits `kds:item_ready`. |

### 2.9. Owner Dashboard (`src/modules/dashboard`)
| Method | Endpoint | Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/dashboard/summary` | `OWNER` | Active shift KPIs: `paidSalesCop`, `openTabsCop`, `byMethod: { CASH, NEQUI, CARD, OTHER }`, `expensesCop`, `voidsCount`, `voidsTotalCop`. |
| `GET` | `/api/dashboard/voids` | `OWNER` | Live list of `VoidLog` entries for the active shift (newest first). |
| `GET` | `/api/dashboard/low-stock` | `OWNER` | Products where `trackInventory === true` and `stock <= minStock`. |

---

## 3. Socket.io Real-Time Contracts

### Connection & Room Isolation
* **Endpoint:** `/socket.io` (proxied by Nginx with WebSocket Upgrade headers).
* **Auth:** Client sends JWT in handshake: `io({ auth: { token } })`.
* **Room Joining:** On successful JWT verification, server automatically joins the socket to room `tenant:${user.tenantId}`.
* **Client Reconnection:** Frontend MUST enable automatic reconnection and re-fetch active state (`GET /api/tables` or `GET /api/kds/queue`) on `reconnect` to prevent stale UI after Wi-Fi drops.

### Event Constants (`packages/shared/src/socket-events.ts`)

| Event Name | Direction | Payload | Triggered When |
| :--- | :--- | :--- | :--- |
| `table:updated` | Server $\rightarrow$ Client | `{ tableId: string, status: TableStatus, orderId: string \| null, totalCop: number }` | Table opened, moved, merged, set to `PAYING`, or freed. |
| `order:updated` | Server $\rightarrow$ Client | `{ orderId: string, tableId: string \| null, totalCop: number, paidCop: number, status: OrderStatus }` | Round added, item voided, or partial payment registered. |
| `kds:round_created` | Server $\rightarrow$ Client | `{ orderId: string, orderNumber: number, tableName: string, waiterName: string, roundNumber: number, items: KdsItemDto[], sentAt: string }` | New round submitted with `sendToKds` items. Triggers KDS sound alert. |
| `kds:item_ready` | Server $\rightarrow$ Client | `{ orderId: string, tableName: string, waiterId: string, roundNumber: number, itemIds: string[] }` | Bartender marks item/round ready. Triggers toast/vibration on Waiter's phone. |
| `void:created` | Server $\rightarrow$ Client | `{ voidLogId: string, tableName: string, productName: string, amountCop: number, reason: string, requestedByName: string, authorizedByName: string, createdAt: string }` | Item voided with Admin PIN. Updates Owner Dashboard live feed. |
| `shift:updated` | Server $\rightarrow$ Client | `{ shiftId: string, status: CashShiftStatus }` | Cash shift opened or closed. |

---

## 4. `packages/shared` Mandatory Exports

Before building `apps/api` or `apps/web` features, `packages/shared` MUST export:
1. **Enums:** `UserRole`, `TableStatus`, `OrderType`, `OrderStatus`, `OrderItemStatus`, `PaymentMethod`, `CashShiftStatus`, `CashMovementType`.
2. **Zod Schemas & Inferred Types:** For all request bodies listed in Section 2 (`LoginSchema`, `OpenShiftSchema`, `CloseShiftSchema`, `CreateOrderSchema`, `AddOrderItemsSchema`, `VoidItemSchema`, `CreatePaymentsSchema`, etc.).
3. **Socket Constants:** `SOCKET_EVENTS` object containing the exact strings from Section 3.
4. **Utilities:** `formatCop(amount: number): string` (e.g., `12000` $\rightarrow$ `"$ 12.000"`).