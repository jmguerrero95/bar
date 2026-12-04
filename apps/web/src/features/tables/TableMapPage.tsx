import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { TABLE_STATUS_LABELS } from "../../lib/labels";
import { formatCop, formatElapsed, formatItemsCount } from "../../lib/utils";
import {
  idbGet,
  idbGetAll,
  idbPut,
  type CachedTablesRecord,
  type OfflineOrderEnvelope,
  type OfflineOrderSummaryRecord,
  type OfflineTableRecord,
} from "../../lib/offline/offlineDb";
import {
  enqueueOfflineMutation,
  generateClientUuid,
  isBrowserOnline,
  isNetworkError,
  OFFLINE_SYNCED_EVENT,
} from "../../lib/offline/offlineSync";
import { Plus, Clock, Users, AlertTriangle, ChevronRight, Crown } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { PageLoader } from "../../components/ui/Skeleton";
import api from "../../lib/api";
import { toast } from "sonner";

interface Table {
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

const STATUS_STRIPE: Record<string, string> = {
  FREE: "bg-emerald-500",
  OCCUPIED: "bg-amber-500",
  PAYING: "bg-violet-500",
};

const STATUS_BADGE: Record<string, "success" | "warning" | "info"> = {
  FREE: "success",
  OCCUPIED: "warning",
  PAYING: "info",
};

export default function TableMapPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeBranchId } = useBranch();
  const [tables, setTables] = useState<Table[]>([]);
  const [openOrders, setOpenOrders] = useState<{ id: string; type: string; status: string; orderNumber: number; tableName: string | null; totalCop: number; paidCop: number; openedAt: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"ALL" | "FREE" | "OCCUPIED">("ALL");
  const [zoneFilter, setZoneFilter] = useState<string>("ALL");
  const [tick, setTick] = useState(0);

  const applyOfflineOverlay = useCallback(
    async (
      branchKey: string,
      baseTables: OfflineTableRecord[],
      baseOrders: OfflineOrderSummaryRecord[],
    ) => {
      const envs = await idbGetAll<OfflineOrderEnvelope>("offline_orders");
      const branchEnvs = envs.filter(
        (e) => e.branchId === branchKey && e.id.startsWith("offline:") && e.order.status === "OPEN",
      );
      const mergedTables = baseTables.map((t) => {
        const off = branchEnvs.find((e) => e.order.tableId === t.id);
        if (!off) return t;
        const activeItems = (off.order.items ?? []).filter((i) => i.status !== "VOIDED");
        return {
          ...t,
          status: "OCCUPIED" as const,
          orderId: off.order.id,
          openedAt: off.order.openedAt,
          totalCop: off.order.totalCop,
          paidCop: off.order.paidCop,
          waiterName: off.order.waiter?.name ?? t.waiterName,
          itemsCount: activeItems.reduce((s, i) => s + i.quantity, 0),
        };
      });
      const offlineQuick = branchEnvs
        .filter((e) => e.order.type === "QUICK_BAR")
        .map((e) => ({
          id: e.order.id,
          type: "QUICK_BAR",
          status: e.order.status,
          orderNumber: e.order.orderNumber,
          tableName: null,
          totalCop: e.order.totalCop,
          paidCop: e.order.paidCop,
          openedAt: e.order.openedAt,
        }));
      return {
        tables: mergedTables,
        openOrders: [...baseOrders, ...offlineQuick],
      };
    },
    [],
  );

  const fetchTables = useCallback(async () => {
    const branchKey = activeBranchId ?? "default";
    try {
      if (!isBrowserOnline()) {
        throw new Error("Error de red");
      }
      const [tablesRes, ordersRes] = await Promise.all([
        api.get("/tables"),
        api.get("/orders/open"),
      ]);
      const baseTables = tablesRes.data as OfflineTableRecord[];
      const baseOrders = ordersRes.data as OfflineOrderSummaryRecord[];
      await idbPut<CachedTablesRecord>("cached_tables", {
        branchId: branchKey,
        tables: baseTables,
        openOrders: baseOrders,
        updatedAt: new Date().toISOString(),
      });
      const overlaid = await applyOfflineOverlay(branchKey, baseTables, baseOrders);
      setTables(overlaid.tables);
      setOpenOrders(overlaid.openOrders);
    } catch (e) {
      if (isNetworkError(e)) {
        const cached = await idbGet<CachedTablesRecord>("cached_tables", branchKey);
        if (cached) {
          const overlaid = await applyOfflineOverlay(
            branchKey,
            cached.tables,
            cached.openOrders,
          );
          setTables(overlaid.tables);
          setOpenOrders(overlaid.openOrders);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [activeBranchId, applyOfflineOverlay]);

  useEffect(() => {
    void fetchTables();
  }, [fetchTables]);

  useEffect(() => {
    const onSynced = () => void fetchTables();
    window.addEventListener(OFFLINE_SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(OFFLINE_SYNCED_EVENT, onSynced);
  }, [fetchTables]);

  useSocketEvent("table:updated", () => fetchTables());
  useSocketEvent("order:updated", () => fetchTables());
  useSocketEvent("reconnect", () => fetchTables());

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  async function createOfflineOrder(type: "TABLE" | "QUICK_BAR", table?: Table) {
    const branchKey = activeBranchId ?? "default";
    const clientUuid = generateClientUuid();
    const orderId = `offline:${clientUuid}`;
    const minConsumptionCop =
      table && table.isVip ? Math.max(0, table.minConsumptionCop ?? 0) : 0;
    const depositCop =
      table && table.isVip ? Math.max(0, table.depositCop ?? 0) : 0;

    await idbPut<OfflineOrderEnvelope>("offline_orders", {
      id: orderId,
      branchId: branchKey,
      updatedAt: new Date().toISOString(),
      order: {
        id: orderId,
        clientUuid,
        orderNumber: 0,
        type,
        tableId: table?.id ?? null,
        table: table ? { name: table.name } : null,
        tableName: table?.name,
        status: "OPEN",
        subtotalCop: 0,
        discountCop: 0,
        discountReason: null,
        tipCop: 0,
        totalCop: 0,
        paidCop: depositCop,
        minConsumptionCop,
        items: [],
        waiter: user ? { name: user.name } : null,
        openedAt: new Date().toISOString(),
        isOffline: true,
      },
    });

    if (table) {
      const cached = await idbGet<CachedTablesRecord>("cached_tables", branchKey);
      if (cached) {
        await idbPut<CachedTablesRecord>("cached_tables", {
          ...cached,
          tables: cached.tables.map((ct) =>
            ct.id === table.id ? { ...ct, status: "OCCUPIED", orderId } : ct,
          ),
          updatedAt: new Date().toISOString(),
        });
      }
    }

    await enqueueOfflineMutation({
      branchId: branchKey,
      action: "CREATE_ORDER",
      clientUuid,
      payloadJson: {
        type,
        ...(table ? { tableId: table.id } : {}),
        clientUuid,
      },
    });

    toast.success(
      table
        ? `${table.name} abierta en modo offline (pendiente de subir)`
        : "Venta rápida abierta en modo offline",
    );
    navigate(`/orders/${orderId}`);
  }

  async function openTable(t: Table) {
    if (!isBrowserOnline()) {
      await createOfflineOrder("TABLE", t);
      return;
    }
    try {
      const res = await api.post("/orders", { type: "TABLE", tableId: t.id });
      navigate(`/orders/${res.data.id}`);
    } catch (e) {
      if (isNetworkError(e)) {
        await createOfflineOrder("TABLE", t);
        return;
      }
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function quickBarSale() {
    if (!isBrowserOnline()) {
      await createOfflineOrder("QUICK_BAR");
      return;
    }
    try {
      const res = await api.post("/orders", { type: "QUICK_BAR" });
      navigate(`/orders/${res.data.id}`);
    } catch (e) {
      if (isNetworkError(e)) {
        await createOfflineOrder("QUICK_BAR");
        return;
      }
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  const filtered = tables.filter((t) => {
    if (filter === "FREE" && t.status !== "FREE") return false;
    if (filter === "OCCUPIED" && t.status === "FREE") return false;
    if (zoneFilter !== "ALL" && t.zone !== zoneFilter) return false;
    return true;
  });

  const zones = Array.from(new Set(tables.map((t) => t.zone))).sort((a, b) => {
    if (a === "Salón Principal") return -1;
    if (b === "Salón Principal") return 1;
    return a.localeCompare(b);
  });
  const tablesByZone = zones.map((zone) => ({
    zone,
    tables: filtered.filter((t) => t.zone === zone),
  }));

  const quickBarOrders = openOrders.filter((o) => o.type === "QUICK_BAR" && o.status === "OPEN");

  const occupied = tables.filter((t) => t.status !== "FREE").length;
  const tablesOpenMoney = tables.reduce((s, t) => s + (t.totalCop - t.paidCop), 0);
  const quickBarOpenMoney = quickBarOrders.reduce((s, o) => s + (o.totalCop - o.paidCop), 0);
  const openMoney = tablesOpenMoney + quickBarOpenMoney;
  const emptyOpen = tables.filter((t) => t.status !== "FREE" && t.totalCop === 0).length;

  const activeOrders = tables
    .filter((t) => t.status !== "FREE" && t.orderId)
    .sort((a, b) => (b.totalCop - b.paidCop) - (a.totalCop - a.paidCop));

  function renderTable(t: Table) {
    const noConsumption = t.status !== "FREE" && t.totalCop === 0;
    return (
      <Card
        key={t.id}
        onClick={() => {
          if (t.status === "FREE") openTable(t);
          else if (t.orderId) navigate(`/orders/${t.orderId}`);
        }}
        className={`p-4 cursor-pointer hover:shadow-md transition-all relative overflow-hidden min-h-[148px] flex flex-col justify-between ${t.status === "FREE" ? "bg-white/70 dark:bg-[#111827]/60 border-dashed border-slate-300 dark:border-slate-700/80" : ""}`}
      >
        <div className={`absolute top-0 left-0 right-0 h-1 ${STATUS_STRIPE[t.status]}`} />
        <div className="flex items-center justify-between mb-2">
          <span className="font-display font-semibold text-base flex items-center gap-1.5">
            {t.isVip && <Crown className="w-4 h-4 text-amber-500 shrink-0" />}
            {t.name}
          </span>
          <div className="flex items-center gap-1">
            {t.isVip && <Badge tone="warning">VIP</Badge>}
            <Badge tone={STATUS_BADGE[t.status]}>{TABLE_STATUS_LABELS[t.status]}</Badge>
          </div>
        </div>
        <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 mb-2">
          <span className="flex items-center gap-1">
            <Users className="w-3 h-3" />
            <span>{t.capacity}</span>
          </span>
          {t.isVip && (t.orderMinConsumptionCop ?? t.minConsumptionCop ?? 0) > 0 && (
            <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 tabular-nums">
              Meta {formatCop(t.orderMinConsumptionCop ?? t.minConsumptionCop ?? 0)}
            </span>
          )}
        </div>
        {t.status !== "FREE" ? (
          <div className="space-y-1.5">
            <div className="text-2xl font-bold tabular-nums">{formatCop(t.totalCop)}</div>
            {noConsumption && (
              <Badge tone="warning">
                <AlertTriangle className="w-3 h-3" />
                Sin consumo
              </Badge>
            )}
            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <Clock className="w-3 h-3" />
              <span className="tabular-nums">{formatElapsed(t.openedAt)}</span>
              <span>· {formatItemsCount(t.itemsCount)}</span>
              {t.pendingKdsCount > 0 && (
                <Badge tone="info">{t.pendingKdsCount} en barra</Badge>
              )}
            </div>
            {t.waiterName && (
              <div className="text-xs text-zinc-500 dark:text-zinc-400">{t.waiterName}</div>
            )}
          </div>
        ) : (
          <div className="text-sm text-zinc-400 dark:text-zinc-500 mt-3 flex items-center gap-1">
            <Plus className="w-4 h-4" />
            {t.zone.toLowerCase().includes("barra") ? "Abrir barra" : "Abrir mesa"}
          </div>
        )}
      </Card>
    );
  }

  if (loading) {
    return <PageLoader variant="grid" />;
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Main column */}
      <div className="xl:col-span-8 2xl:col-span-9 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight font-display">Salón y Barra</h1>
            <p className="text-zinc-500 dark:text-zinc-400 text-sm">
              {new Date().toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" })}
            </p>
          </div>
          <Button onClick={quickBarSale} size="lg">
            <Plus className="w-4 h-4" />
            Venta Rápida Barra
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["ALL", "FREE", "OCCUPIED"] as const).map((f) => {
            const count =
              f === "ALL" ? tables.length : f === "FREE" ? tables.filter((t) => t.status === "FREE").length : tables.filter((t) => t.status !== "FREE").length;
            return (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                  filter === f
                    ? "bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100"
                    : "bg-white text-zinc-600 border-slate-200 hover:border-slate-300 dark:bg-[#111827] dark:text-zinc-400 dark:border-slate-800"
                }`}
              >
                {f === "ALL" ? "Todas" : f === "FREE" ? "Libres" : "Ocupadas"} ({count})
              </button>
            );
          })}
          <div className="flex flex-wrap gap-1 bg-slate-200/70 dark:bg-slate-800/80 p-1 rounded-xl">
            {["ALL", ...zones].map((z) => (
              <button
                key={z}
                onClick={() => setZoneFilter(z)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                  zoneFilter === z
                    ? "bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100"
                    : "bg-white text-zinc-600 border-slate-200 hover:border-slate-300 dark:bg-[#111827] dark:text-zinc-400 dark:border-slate-800"
                }`}
              >
                {z === "ALL" ? "Todas" : z}
              </button>
            ))}
          </div>
        </div>

        {zoneFilter === "ALL" ? (
          <div className="space-y-5">
            {tablesByZone
              .filter((group) => group.tables.length > 0)
              .map((group) => (
                <section key={group.zone}>
                  <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400 mb-3">
                    {group.zone}
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {group.tables.map(renderTable)}
                  </div>
                </section>
              ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {filtered.map(renderTable)}
          </div>
        )}
      </div>

      {/* Side panel */}
      <aside className="xl:col-span-4 2xl:col-span-3 space-y-4">
        <Card className="p-4">
          <h3 className="font-semibold mb-3">Resumen del Salón</h3>
          <div className="mb-3">
            <div className="flex justify-between text-sm mb-1">
              <span className="text-zinc-500 dark:text-zinc-400">Ocupación</span>
              <span className="tabular-nums font-medium">
                {occupied} / {tables.length}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-amber-500 rounded-full transition-all"
                style={{ width: `${tables.length ? (occupied / tables.length) * 100 : 0}%` }}
              />
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {tables.length ? Math.round((occupied / tables.length) * 100) : 0}% ocupado
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 border border-slate-200 dark:border-zinc-800">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Por cobrar</div>
              <div className="text-lg font-bold tabular-nums">{formatCop(openMoney)}</div>
            </div>
            <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 border border-slate-200 dark:border-zinc-800">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Mesas sin pedido</div>
              <div className="text-lg font-bold tabular-nums">{emptyOpen}</div>
            </div>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="font-semibold mb-3">Cuentas Activas</h3>
          <div className="space-y-2 max-h-80 overflow-auto">
            {activeOrders.length === 0 && quickBarOrders.length === 0 && (
              <div className="text-sm text-zinc-500 dark:text-zinc-400 py-6 text-center">
                Sin cuentas abiertas
              </div>
            )}

            {quickBarOrders.length > 0 && (
              <div className="space-y-2">
                {quickBarOrders.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => navigate(`/orders/${o.id}`)}
                    className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-zinc-800/60 transition text-left"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium flex items-center gap-2">
                        <Badge tone="info">Barra Rápida</Badge>
                        <span>#{o.orderNumber}</span>
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {formatCop(o.totalCop)} · {formatElapsed(o.openedAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <ChevronRight className="w-4 h-4 text-zinc-400" />
                    </div>
                  </button>
                ))}
              </div>
            )}

            {quickBarOrders.length > 0 && activeOrders.length > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800" />
            )}

            {activeOrders.map((t) => (
              <button
                key={t.id}
                onClick={() => t.orderId && navigate(`/orders/${t.orderId}`)}
                className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-zinc-800/60 transition text-left"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium">{t.name}</div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {formatElapsed(t.openedAt)} · {formatItemsCount(t.itemsCount)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-sm font-bold tabular-nums">{formatCop(t.totalCop)}</div>
                  <ChevronRight className="w-4 h-4 text-zinc-400" />
                </div>
              </button>
            ))}
          </div>
        </Card>
      </aside>
      <span className="hidden">{tick}</span>
    </div>
  );
}