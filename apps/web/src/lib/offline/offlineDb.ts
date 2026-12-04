export type OfflineStoreName =
  | "cached_catalog"
  | "cached_tables"
  | "cached_shift"
  | "offline_orders"
  | "offline_queue";

export interface OfflineProduct {
  id: string;
  name: string;
  priceCop: number;
  stock: number;
  trackInventory: boolean;
  isActive: boolean;
  sendToKds?: boolean;
  isCombo?: boolean;
  isPortion?: boolean;
}

export interface OfflineCategory {
  id: string;
  name: string;
  products: OfflineProduct[];
}

export interface CachedCatalogRecord {
  branchId: string;
  categories: OfflineCategory[];
  updatedAt: string;
}

export interface OfflineTableRecord {
  id: string;
  name: string;
  number: number;
  status: "FREE" | "OCCUPIED" | "PAYING";
  orderId: string | null;
  openedAt: string | null;
  totalCop: number;
  paidCop: number;
  waiterName: string | null;
  itemsCount: number;
  pendingKdsCount: number;
  zone: string;
  capacity: number;
  isVip?: boolean;
  minConsumptionCop?: number;
  depositCop?: number;
  orderMinConsumptionCop?: number;
  netConsumptionCop?: number;
}

export interface OfflineOrderSummaryRecord {
  id: string;
  type: string;
  status: string;
  orderNumber: number;
  tableName: string | null;
  totalCop: number;
  paidCop: number;
  openedAt: string;
}

export interface CachedTablesRecord {
  branchId: string;
  tables: OfflineTableRecord[];
  openOrders: OfflineOrderSummaryRecord[];
  updatedAt: string;
}

export interface OfflineShiftRecord {
  id: string;
  cashRegisterId: string;
  status: string;
  baseCashCop: number;
}

export interface OfflineRegisterRecord {
  id: string;
  name: string;
  isActive: boolean;
}

export interface CachedShiftRecord {
  branchId: string;
  shifts: OfflineShiftRecord[];
  registers: OfflineRegisterRecord[];
  updatedAt: string;
}

export interface OfflineOrderItemSnapshot {
  id: string;
  productId: string;
  productName?: string;
  quantity: number;
  unitPriceCop: number;
  totalPriceCop: number;
  notes: string | null;
  status: string;
  roundNumber: number;
  product?: { name: string; sendToKds: boolean };
}

export interface OfflineOrderSnapshot {
  id: string;
  clientUuid?: string;
  orderNumber: number;
  type: string;
  tableId: string | null;
  table?: { name: string } | null;
  tableName?: string;
  status: string;
  subtotalCop: number;
  discountCop: number;
  discountReason: string | null;
  tipCop: number;
  totalCop: number;
  paidCop: number;
  minConsumptionCop?: number;
  promoterId?: string | null;
  promoter?: { id: string; name: string } | null;
  items: OfflineOrderItemSnapshot[];
  waiter?: { name: string } | null;
  openedAt: string;
  isOffline?: boolean;
}

export interface OfflineOrderEnvelope {
  id: string;
  branchId: string;
  order: OfflineOrderSnapshot;
  updatedAt: string;
}

export type OfflineMutationAction =
  | "CREATE_ORDER"
  | "ADD_ITEMS"
  | "CANCEL_ORDER"
  | "RECORD_PAYMENT";

export interface OfflineQueueItem {
  id: string;
  tenantId?: string;
  userId?: string;
  branchId: string;
  seq?: number;
  idempotencyKey: string;
  action: OfflineMutationAction;
  clientUuid: string;
  payloadJson: Record<string, unknown>;
  timestamp: string;
  status: "PENDING" | "FAILED";
  lastError?: string;
}

let inMemorySeq = 0;

export function getCurrentOfflineIdentity(): {
  tenantId: string | null;
  userId: string | null;
} {
  if (typeof localStorage === "undefined") {
    return { tenantId: null, userId: null };
  }
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return { tenantId: null, userId: null };
    const parsed = JSON.parse(raw) as { id?: unknown; tenantId?: unknown };
    return {
      tenantId: typeof parsed.tenantId === "string" ? parsed.tenantId : null,
      userId: typeof parsed.id === "string" ? parsed.id : null,
    };
  } catch {
    return { tenantId: null, userId: null };
  }
}

export function nextOfflineSeq(): number {
  const nowBase = Date.now() * 100;
  try {
    if (typeof localStorage !== "undefined") {
      const prev = Number(localStorage.getItem("offline_seq_counter") ?? "0") || 0;
      const next = Math.max(nowBase, prev + 1);
      localStorage.setItem("offline_seq_counter", String(next));
      inMemorySeq = next;
      return next;
    }
  } catch {
    /* ignore storage quota */
  }
  inMemorySeq = Math.max(nowBase, inMemorySeq + 1);
  return inMemorySeq;
}

const DB_NAME = "bar_tomadero_offline";
const DB_VERSION = 1;
const STORES: { name: OfflineStoreName; keyPath: string }[] = [
  { name: "cached_catalog", keyPath: "branchId" },
  { name: "cached_tables", keyPath: "branchId" },
  { name: "cached_shift", keyPath: "branchId" },
  { name: "offline_orders", keyPath: "id" },
  { name: "offline_queue", keyPath: "id" },
];

const memoryFallback = new Map<OfflineStoreName, Map<string, unknown>>(
  STORES.map((s) => [s.name, new Map<string, unknown>()]),
);

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const spec of STORES) {
          if (!db.objectStoreNames.contains(spec.name)) {
            db.createObjectStore(spec.name, { keyPath: spec.keyPath });
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export async function idbGet<T>(
  storeName: OfflineStoreName,
  key: string,
): Promise<T | null> {
  const db = await openOfflineDb();
  if (!db) {
    return (memoryFallback.get(storeName)?.get(key) as T | undefined) ?? null;
  }

  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbPut<T extends object>(
  storeName: OfflineStoreName,
  value: T,
): Promise<void> {
  const keyField = STORES.find((s) => s.name === storeName)?.keyPath ?? "id";
  const keyVal = String((value as Record<string, unknown>)[keyField] ?? "");
  if (keyVal) {
    memoryFallback.get(storeName)?.set(keyVal, value);
  }

  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbDelete(
  storeName: OfflineStoreName,
  key: string,
): Promise<void> {
  memoryFallback.get(storeName)?.delete(key);

  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbGetAll<T>(storeName: OfflineStoreName): Promise<T[]> {
  const db = await openOfflineDb();
  if (!db) {
    return Array.from(memoryFallback.get(storeName)?.values() ?? []) as T[];
  }

  return new Promise<T[]>((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () =>
        resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function clearAllOfflineData(): Promise<void> {
  for (const map of memoryFallback.values()) {
    map.clear();
  }
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(
        STORES.map((s) => s.name),
        "readwrite",
      );
      for (const s of STORES) {
        tx.objectStore(s.name).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
