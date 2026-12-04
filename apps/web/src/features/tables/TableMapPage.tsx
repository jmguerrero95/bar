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
import { Plus, Clock, Users, AlertTriangle, ChevronRight, Crown, Layers, LayoutGrid, Map as MapIcon } from "lucide-react";
import { triggerHaptic } from "../../lib/haptics";
import { FloorPlanView, type FloorTableNode, type FloorZoneInfo } from "./FloorPlanView";
import { JoinTablesModal } from "./JoinTablesModal";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { PageLoader } from "../../components/ui/Skeleton";
import api from "../../lib/api";
import { toast } from "sonner";

type Table = FloorTableNode;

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
  const [zoneRecords, setZoneRecords] = useState<FloorZoneInfo[]>([]);
  const [openOrders, setOpenOrders] = useState<{ id: string; type: string; status: string; orderNumber: number; tableName: string | null; totalCop: number; paidCop: number; openedAt: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"ALL" | "FREE" | "OCCUPIED">("ALL");
  const [zoneFilter, setZoneFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"cards" | "floor">(() =>
    localStorage.getItem("tableViewMode") === "floor" ? "floor" : "cards",
  );
  const [includeAllZones, setIncludeAllZones] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [tick, setTick] = useState(0);

  const isZoneRestrictedWaiter = user?.role === "WAITER" && user?.allZones === false;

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
      const [tablesRes, ordersRes, zonesRes] = await Promise.all([
        api.get(`/tables${includeAllZones ? "?includeAll=true" : ""}`),
        api.get("/orders/open"),
        api.get("/zones").catch(() => ({ data: [] })),
      ]);
      const baseTables = tablesRes.data as OfflineTableRecord[];
      const baseOrders = ordersRes.data as OfflineOrderSummaryRecord[];
      setZoneRecords((zonesRes.data ?? []) as FloorZoneInfo[]);
      await idbPut<CachedTablesRecord>("cached_tables", {
        branchId: branchKey,
        tables: baseTables,
        openOrders: baseOrders,
        updatedAt: new Date().toISOString(),
      });
      const overlaid = await applyOfflineOverlay(branchKey, baseTables, baseOrders);
      setTables(overlaid.tables as Table[]);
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
          setTables(overlaid.tables as Table[]);
          setOpenOrders(overlaid.openOrders);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [activeBranchId, applyOfflineOverlay, includeAllZones]);

  useEffect(() => {
    void fetchTables();
  }, [fetchTables]);

  useEffect(() => {
    const onSynced = () => void fetchTables();
    window.addEventListener(OFFLINE_SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(OFFLINE_SYNCED_EVENT, onSynced);
  }, [fetchTables]);

  useSocketEvent("table:updated", () => fetchTables());
  useSocketEvent("zone:updated", () => fetchTables());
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
  const tablesOpenMoney = tables.reduce((s, t) => s + Math.max(0, t.totalCop - t.paidCop), 0);
  const quickBarOpenMoney = quickBarOrders.reduce((s, o) => s + Math.max(0, o.totalCop - o.paidCop), 0);
  const openMoney = tablesOpenMoney + quickBarOpenMoney;
  const emptyOpen = tables.filter((t) => t.status !== "FREE" && t.totalCop === 0 && t.paidCop === 0).length;

  const activeOrders = tables
    .filter((t) => t.status !== "FREE" && t.orderId)
    .sort((a, b) => Math.max(0, b.totalCop - b.paidCop) - Math.max(0, a.totalCop - a.paidCop));

  function handleSelectTable(t: Table) {
    triggerHaptic("tap");
    if (t.status === "FREE") void openTable(t);
    else if (t.orderId) navigate(`/orders/${t.orderId}`);
  }

  function switchViewMode(mode: "cards" | "floor") {
    triggerHaptic("tap");
    setViewMode(mode);
    localStorage.setItem("tableViewMode", mode);
  }

  function renderTable(t: Table) {
    const creditAvailable = Math.max(0, t.paidCop - t.totalCop);
    const pendingDue = Math.max(0, t.totalCop - t.paidCop);
    const noConsumption = t.status !== "FREE" && t.totalCop === 0 && t.paidCop === 0;
    const vipGoal = t.orderMinConsumptionCop ?? t.minConsumptionCop ?? 0;
    const vipNet = t.netConsumptionCop ?? 0;
    const vipPct = vipGoal > 0 ? Math.min(100, Math.round((vipNet / vipGoal) * 100)) : 0;
    const staleRef = t.lastItemAddedAt ?? t.openedAt;
    const isStale =
      t.status !== "FREE" &&
      Boolean(staleRef) &&
      Date.now() - new Date(staleRef!).getTime() >= 25 * 60 * 1000;

    return (
      <Card
        key={t.id}
        onClick={() => handleSelectTable(t)}
        className={`p-3.5 sm:p-4 cursor-pointer hover:shadow-md transition-all relative overflow-hidden min-h-[148px] flex flex-col justify-between ${t.status === "FREE" ? "bg-white/80 dark:bg-[#111827]/60 border-dashed border-slate-300 dark:border-slate-700/80" : ""}`}
      >
        <div className={`absolute top-0 left-0 right-0 h-1 ${STATUS_STRIPE[t.status]}`} />
        <div className="flex items-start justify-between gap-1 mb-2">
          <span className="font-display font-semibold text-sm sm:text-[15px] leading-tight flex items-center gap-1 min-w-0">
            {t.isVip && <Crown className="w-4 h-4 text-amber-500 shrink-0" />}
            <span className="break-words">{t.name}</span>
          </span>
          <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
            {t.tableGroupName && <Badge tone="info">{t.tableGroupName}</Badge>}
            {t.isVip && <Badge tone="warning">VIP</Badge>}
            <Badge tone={STATUS_BADGE[t.status]}>{TABLE_STATUS_LABELS[t.status]}</Badge>
          </div>
        </div>
        <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 mb-2">
          <span className="flex items-center gap-1">
            <Users className="w-3 h-3" />
            <span>{t.capacity}</span>
          </span>
          {t.isVip && vipGoal > 0 && (
            <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 tabular-nums whitespace-nowrap">
              Meta {formatCop(vipGoal)}
            </span>
          )}
        </div>
        {t.status !== "FREE" ? (
          <div className="space-y-1.5">
            {creditAvailable > 0 ? (
              <div className="space-y-1">
                <div className="text-xl font-bold tabular-nums">{formatCop(t.totalCop)}</div>
                <div className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 tabular-nums">
                  Abono a favor: {formatCop(creditAvailable)}
                </div>
              </div>
            ) : (
              <div className="text-xl sm:text-2xl font-bold tabular-nums">
                {formatCop(pendingDue > 0 && t.paidCop > 0 ? pendingDue : t.totalCop)}
              </div>
            )}
            {t.isVip && vipGoal > 0 && (
              <div className="space-y-0.5">
                <div className="h-1.5 w-full rounded-full bg-amber-500/20 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${vipNet >= vipGoal ? "bg-emerald-500" : "bg-amber-500"}`}
                    style={{ width: `${vipPct}%` }}
                  />
                </div>
              </div>
            )}
            {noConsumption && (
              <Badge tone="warning">
                <AlertTriangle className="w-3 h-3" />
                Sin consumo
              </Badge>
            )}
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="w-3 h-3" />
                {formatElapsed(t.openedAt)}
              </span>
              <span>· {formatItemsCount(t.itemsCount)}</span>
              {(t.openTabsCount ?? 0) > 1 && (
                <Badge tone="info">{t.openTabsCount} cuentas</Badge>
              )}
              {isStale && (
                <Badge tone="warning">+25m sin pedir</Badge>
              )}
              {t.pendingKdsCount > 0 && (
                <Badge tone="info">{t.pendingKdsCount} barra</Badge>
              )}
            </div>
            {t.waiterName && (
              <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">{t.waiterName}</div>
            )}
          </div>
        ) : (
          <div className="space-y-1 mt-3">
            {t.isVip && (t.depositCop ?? 0) > 0 && (
              <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
                Reserva: {formatCop(t.depositCop ?? 0)}
              </div>
            )}
            <div className="text-sm text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Plus className="w-4 h-4" />
              {t.zone.toLowerCase().includes("barra") ? "Abrir barra" : "Abrir mesa"}
            </div>
          </div>
        )}
      </Card>
    );
  }

  if (loading) {
    return <PageLoader variant="grid" />;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Main column */}
      <div className="lg:col-span-8 xl:col-span-9 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight font-display">Salón y Barra</h1>
            <p className="text-zinc-500 dark:text-zinc-400 text-sm capitalize">
              {new Date().toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isZoneRestrictedWaiter && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => setIncludeAllZones((v) => !v)}
              >
                {includeAllZones ? "Solo mis zonas" : "Ver todas las zonas"}
              </Button>
            )}
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                triggerHaptic("tap");
                setJoinOpen(true);
              }}
            >
              <Layers className="w-4 h-4" />
              Unir Mesas
            </Button>
            <Button onClick={quickBarSale} size="lg" className="shrink-0">
              <Plus className="w-4 h-4" />
              Venta Rápida Barra
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(["ALL", "FREE", "OCCUPIED"] as const).map((f) => {
              const count =
                f === "ALL" ? tables.length : f === "FREE" ? tables.filter((t) => t.status === "FREE").length : tables.filter((t) => t.status !== "FREE").length;
              return (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`min-h-10 px-3.5 py-2 rounded-full text-xs font-medium border transition whitespace-nowrap ${
                    filter === f
                      ? "bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100"
                      : "bg-white text-slate-600 border-slate-200 hover:border-slate-300 dark:bg-[#111827] dark:text-slate-300 dark:border-slate-800"
                  }`}
                >
                  {f === "ALL" ? "Todas" : f === "FREE" ? "Libres" : "Ocupadas"} ({count})
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-slate-800/80 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => switchViewMode("cards")}
              className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition ${
                viewMode === "cards"
                  ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Tarjetas
            </button>
            <button
              type="button"
              onClick={() => switchViewMode("floor")}
              className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition ${
                viewMode === "floor"
                  ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              Plano 2D
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 bg-slate-200/70 dark:bg-slate-800/80 p-1 rounded-xl">
          {["ALL", ...zones].map((z) => {
            const meta = zoneRecords.find((zr) => zr.name === z);
            const zTables = z === "ALL" ? tables : tables.filter((t) => t.zone === z);
            const zOcc = zTables.filter((t) => t.status !== "FREE").length;
            return (
              <button
                key={z}
                onClick={() => setZoneFilter(z)}
                className={`min-h-10 px-3.5 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  zoneFilter === z
                    ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                {z === "ALL"
                  ? `Todas las zonas (${zOcc}/${zTables.length})`
                  : `${meta && meta.floorNumber > 1 ? `P${meta.floorNumber} · ` : ""}${z} (${zOcc}/${zTables.length})`}
              </button>
            );
          })}
        </div>

        {zoneFilter === "ALL" ? (
          <div className="space-y-5">
            {tablesByZone
              .filter((group) => group.tables.length > 0)
              .map((group) => {
                const zMeta = zoneRecords.find((zr) => zr.name === group.zone) ?? null;
                return (
                  <section key={group.zone}>
                    <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400 mb-3 flex items-center gap-2">
                      {zMeta && (
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: zMeta.color }}
                        />
                      )}
                      {zMeta ? `Piso ${zMeta.floorNumber} · ${group.zone}` : group.zone}
                    </h2>
                    {viewMode === "floor" ? (
                      <FloorPlanView
                        zone={zMeta}
                        tables={group.tables}
                        onSelectTable={handleSelectTable}
                        renderFallbackCard={renderTable}
                      />
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                        {group.tables.map(renderTable)}
                      </div>
                    )}
                  </section>
                );
              })}
          </div>
        ) : viewMode === "floor" ? (
          <FloorPlanView
            zone={zoneRecords.find((zr) => zr.name === zoneFilter) ?? null}
            tables={filtered}
            onSelectTable={handleSelectTable}
            renderFallbackCard={renderTable}
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {filtered.map(renderTable)}
          </div>
        )}
      </div>

      {/* Side panel */}
      <aside className="lg:col-span-4 xl:col-span-3 lg:sticky lg:top-6 space-y-4">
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
              <div className="text-base xl:text-lg font-bold tabular-nums whitespace-nowrap">{formatCop(openMoney)}</div>
            </div>
            <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 border border-slate-200 dark:border-zinc-800">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Sin pedido</div>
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

            {activeOrders.map((t) => {
              const due = Math.max(0, t.totalCop - t.paidCop);
              const credit = Math.max(0, t.paidCop - t.totalCop);
              return (
                <button
                  key={t.id}
                  onClick={() => t.orderId && navigate(`/orders/${t.orderId}`)}
                  className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-zinc-800/60 transition text-left"
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{t.name}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {formatElapsed(t.openedAt)} · {formatItemsCount(t.itemsCount)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-bold tabular-nums">
                        {formatCop(due)}
                      </div>
                      {credit > 0 && (
                        <div className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                          Abono {formatCop(credit)}
                        </div>
                      )}
                    </div>
                    <ChevronRight className="w-4 h-4 text-zinc-400" />
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      </aside>
      <span className="hidden">{tick}</span>
      <JoinTablesModal
        open={joinOpen}
        tables={tables}
        onClose={() => setJoinOpen(false)}
        onJoined={(orderId) => {
          setJoinOpen(false);
          navigate(`/orders/${orderId}`);
        }}
      />
    </div>
  );
}