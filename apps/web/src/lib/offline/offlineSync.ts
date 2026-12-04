import { useEffect, useState } from "react";
import { toast } from "sonner";
import api from "../api";
import {
  getCurrentOfflineIdentity,
  idbDelete,
  idbGetAll,
  idbPut,
  nextOfflineSeq,
  type OfflineMutationAction,
  type OfflineQueueItem,
} from "./offlineDb";

const MAX_SYNC_BATCH = 50;

export interface SyncBatchResponse {
  processed: number;
  mappings: { clientUuid: string; serverId: string }[];
  errors: { idempotencyKey: string; action: string; message: string }[];
}

export const OFFLINE_QUEUE_EVENT = "offline:queue-changed";
export const OFFLINE_SYNCED_EVENT = "offline:synced";

let activeSyncPromise: Promise<SyncBatchResponse> | null = null;
let listenersBound = false;

export function isBrowserOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

export function isNetworkError(err: unknown): boolean {
  if (!isBrowserOnline()) return true;
  if (!(err instanceof Error)) return false;
  return /network error|failed to fetch|error de red|timeout|err_network|econnrefused/i.test(
    err.message,
  );
}

export function generateClientUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `off-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function notifyQueueChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(OFFLINE_QUEUE_EVENT));
  }
}

function belongsToCurrentIdentity(item: OfflineQueueItem): boolean {
  const identity = getCurrentOfflineIdentity();
  if (item.tenantId && identity.tenantId && item.tenantId !== identity.tenantId) {
    return false;
  }
  if (item.userId && identity.userId && item.userId !== identity.userId) {
    return false;
  }
  return true;
}

function sortMutations(items: OfflineQueueItem[]): OfflineQueueItem[] {
  return [...items].sort((a, b) => {
    const seqA = a.seq ?? 0;
    const seqB = b.seq ?? 0;
    if (seqA !== seqB) return seqA - seqB;
    return a.timestamp.localeCompare(b.timestamp);
  });
}

export async function getPendingQueue(
  branchId?: string,
): Promise<OfflineQueueItem[]> {
  const all = await idbGetAll<OfflineQueueItem>("offline_queue");
  const filtered = all.filter(
    (item) =>
      item.status === "PENDING" &&
      belongsToCurrentIdentity(item) &&
      (!branchId || item.branchId === branchId),
  );
  return sortMutations(filtered);
}

export async function listFailedMutations(
  branchId?: string,
): Promise<OfflineQueueItem[]> {
  const all = await idbGetAll<OfflineQueueItem>("offline_queue");
  const filtered = all.filter(
    (item) =>
      item.status === "FAILED" &&
      belongsToCurrentIdentity(item) &&
      (!branchId || item.branchId === branchId),
  );
  return sortMutations(filtered);
}

export async function getPendingQueueCount(branchId?: string): Promise<number> {
  const items = await getPendingQueue(branchId);
  return items.length;
}

export async function getFailedQueueCount(branchId?: string): Promise<number> {
  const items = await listFailedMutations(branchId);
  return items.length;
}

export async function retryFailedMutation(id: string): Promise<void> {
  const all = await idbGetAll<OfflineQueueItem>("offline_queue");
  const item = all.find((x) => x.id === id);
  if (!item) return;
  await idbPut("offline_queue", {
    ...item,
    status: "PENDING",
    lastError: undefined,
  });
  notifyQueueChanged();
}

export async function discardFailedMutation(id: string): Promise<void> {
  await idbDelete("offline_queue", id);
  notifyQueueChanged();
}

export async function enqueueOfflineMutation(input: {
  branchId: string;
  action: OfflineMutationAction;
  clientUuid?: string;
  payloadJson: Record<string, unknown>;
}): Promise<OfflineQueueItem> {
  const identity = getCurrentOfflineIdentity();
  const idempotencyKey = input.clientUuid ?? generateClientUuid();
  const item: OfflineQueueItem = {
    id: `${Date.now()}-${idempotencyKey}`,
    tenantId: identity.tenantId ?? undefined,
    userId: identity.userId ?? undefined,
    branchId: input.branchId,
    seq: nextOfflineSeq(),
    idempotencyKey,
    action: input.action,
    clientUuid: idempotencyKey,
    payloadJson: input.payloadJson,
    timestamp: new Date().toISOString(),
    status: "PENDING",
  };
  await idbPut("offline_queue", item);
  notifyQueueChanged();
  return item;
}

export async function syncOfflineQueue(
  branchFilter?: string,
): Promise<SyncBatchResponse> {
  if (!isBrowserOnline()) {
    return { processed: 0, mappings: [], errors: [] };
  }
  if (!localStorage.getItem("token")) {
    return { processed: 0, mappings: [], errors: [] };
  }
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const queue = await getPendingQueue(branchFilter);
    if (queue.length === 0) {
      return { processed: 0, mappings: [], errors: [] };
    }

    const byBranch = new Map<string, OfflineQueueItem[]>();
    for (const item of queue) {
      const list = byBranch.get(item.branchId) ?? [];
      list.push(item);
      byBranch.set(item.branchId, list);
    }

    let totalProcessed = 0;
    const allMappings: { clientUuid: string; serverId: string }[] = [];
    const allErrors: { idempotencyKey: string; action: string; message: string }[] = [];

    for (const [branchId, branchItems] of byBranch.entries()) {
      for (let offset = 0; offset < branchItems.length; offset += MAX_SYNC_BATCH) {
        const chunk = branchItems.slice(offset, offset + MAX_SYNC_BATCH);
        try {
          const res = await api.post<SyncBatchResponse>(
            "/sync/batch",
            {
              mutations: chunk.map((m) => ({
                idempotencyKey: m.idempotencyKey,
                action: m.action,
                timestamp: m.timestamp,
                payloadJson: m.payloadJson,
              })),
            },
            branchId && branchId !== "default"
              ? { headers: { "X-Branch-Id": branchId } }
              : undefined,
          );

          const data = res.data;
          const failedMap = new Map(
            (data.errors ?? []).map((e) => [e.idempotencyKey, e.message]),
          );

          for (const item of chunk) {
            const errMsg = failedMap.get(item.idempotencyKey);
            if (errMsg) {
              await idbPut("offline_queue", {
                ...item,
                status: "FAILED",
                lastError: errMsg,
              });
            } else {
              await idbDelete("offline_queue", item.id);
            }
          }

          for (const map of data.mappings ?? []) {
            await idbDelete("offline_orders", `offline:${map.clientUuid}`);
          }

          totalProcessed += data.processed ?? 0;
          allMappings.push(...(data.mappings ?? []));
          allErrors.push(...(data.errors ?? []));
        } catch (err) {
          if (isNetworkError(err)) {
            break;
          }
          const message =
            err instanceof Error ? err.message : "Error de sincronización";
          const status = (err as { status?: number; response?: { status?: number } })?.status
            ?? (err as { response?: { status?: number } })?.response?.status;
          if (status && status >= 400 && status < 500) {
            for (const item of chunk) {
              await idbPut("offline_queue", {
                ...item,
                status: "FAILED",
                lastError: message,
              });
            }
          }
          allErrors.push({
            idempotencyKey: chunk[0]?.idempotencyKey ?? "batch",
            action: "BATCH",
            message,
          });
        }
      }
    }

    notifyQueueChanged();

    if (totalProcessed > 0) {
      toast.success(
        `Conexión restablecida: ${totalProcessed} ${
          totalProcessed === 1 ? "operación sincronizada" : "operaciones sincronizadas"
        } con éxito`,
      );
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(OFFLINE_SYNCED_EVENT, {
            detail: { mappings: allMappings },
          }),
        );
      }
    }

    if (allErrors.length > 0) {
      toast.warning(
        `${allErrors.length} operación(es) requieren revisión al sincronizar: ${allErrors[0].message}`,
      );
    }

    return {
      processed: totalProcessed,
      mappings: allMappings,
      errors: allErrors,
    };
  })().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

export function bindOfflineListeners() {
  if (typeof window === "undefined" || listenersBound) return;
  listenersBound = true;
  window.addEventListener("online", () => {
    void syncOfflineQueue();
  });
}

export function useOfflineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(isBrowserOnline());
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [failedCount, setFailedCount] = useState<number>(0);
  const [syncing, setSyncing] = useState<boolean>(false);

  useEffect(() => {
    bindOfflineListeners();

    const refreshCount = () => {
      void getPendingQueueCount().then(setPendingCount);
      void getFailedQueueCount().then(setFailedCount);
    };
    const handleOnline = () => {
      setIsOnline(true);
      setSyncing(true);
      void syncOfflineQueue().finally(() => {
        setSyncing(false);
        refreshCount();
      });
    };
    const handleOffline = () => {
      setIsOnline(false);
      refreshCount();
    };

    refreshCount();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, refreshCount);
    window.addEventListener(OFFLINE_SYNCED_EVENT, refreshCount);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, refreshCount);
      window.removeEventListener(OFFLINE_SYNCED_EVENT, refreshCount);
    };
  }, []);

  async function triggerSync() {
    if (!isBrowserOnline()) return;
    setSyncing(true);
    try {
      await syncOfflineQueue();
    } finally {
      setSyncing(false);
      setPendingCount(await getPendingQueueCount());
      setFailedCount(await getFailedQueueCount());
    }
  }

  return { isOnline, pendingCount, failedCount, syncing, triggerSync };
}
