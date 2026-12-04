import { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { ORDER_ITEM_STATUS_LABELS } from "../../lib/labels";
import { formatCop, formatElapsed } from "../../lib/utils";
import {
  idbDelete,
  idbGet,
  idbPut,
  type CachedCatalogRecord,
  type CachedTablesRecord,
  type OfflineOrderEnvelope,
  type OfflineOrderSnapshot,
} from "../../lib/offline/offlineDb";
import {
  enqueueOfflineMutation,
  generateClientUuid,
  isBrowserOnline,
  isNetworkError,
  OFFLINE_SYNCED_EVENT,
} from "../../lib/offline/offlineSync";
import {
  Search,
  Plus,
  Minus,
  Send,
  Receipt,
  ArrowRightLeft,
  Merge,
  Trash2,
  MessageSquarePlus,
  X,
  Split,
  Percent,
  Crown,
  ShieldAlert,
  UserCheck,
  MoreHorizontal,
  Zap,
  Layers,
  RotateCw,
  UserPlus,
} from "lucide-react";
import { triggerHaptic } from "../../lib/haptics";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Modal } from "../../components/ui/Modal";
import { PageLoader } from "../../components/ui/Skeleton";
import api from "../../lib/api";
import { toast } from "sonner";
import VoidModal from "./VoidModal";
import PaymentModal from "./PaymentModal";
import PreCheckModal from "./PreCheckModal";
import MoveTableModal from "./MoveTableModal";
import MergeTableModal from "./MergeTableModal";
import DiscountModal from "./DiscountModal";
import SplitOrderModal from "./SplitOrderModal";

interface OrderItem {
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

interface Order {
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
  tabName?: string | null;
  isSubTab?: boolean;
  tableGroupId?: string | null;
  tableGroup?: {
    id: string;
    name: string;
    primaryTableId: string;
    tables: { id: string; name: string; number: number; isVip: boolean }[];
  } | null;
  siblingTabs?: {
    id: string;
    orderNumber: number;
    tabName: string | null;
    isSubTab: boolean;
    totalCop: number;
    paidCop: number;
  }[];
  items: OrderItem[];
  waiter?: { name: string } | null;
  openedAt: string;
  isOffline?: boolean;
}

interface PromoterOption {
  id: string;
  name: string;
  commissionCoverPct: number;
  commissionVipPct: number;
}

interface Product {
  id: string;
  name: string;
  priceCop: number;
  categoryId?: string;
  trackInventory: boolean;
  stock: number;
  minStock?: number;
}

interface Category {
  id: string;
  name: string;
  products: Product[];
}

const CAT_BG_CLASSES = ["bg-amber-500", "bg-sky-500", "bg-violet-500", "bg-emerald-500", "bg-rose-500", "bg-orange-500"];
function catBgClass(i: number) {
  return CAT_BG_CLASSES[i % CAT_BG_CLASSES.length];
}

const STATUS_BADGE: Record<string, "warning" | "success" | "danger" | "neutral"> = {
  PENDING: "warning",
  READY: "success",
  DELIVERED: "neutral",
  VOIDED: "danger",
};

export default function OrderPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, hasFeature } = useAuth();
  const nightclubEnabled = hasFeature("nightclub");
  const { activeBranchId } = useBranch();
  const branchKey = activeBranchId ?? "default";
  const canCharge = user?.role === "OWNER" || user?.role === "CASHIER";
  const [order, setOrder] = useState<Order | null>(null);
  const [catalog, setCatalog] = useState<Category[]>([]);
  const [activeCat, setActiveCat] = useState<string>("");
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<Record<string, { product: Product; qty: number; notes: string; showNote: boolean }>>({});
  const [submitting, setSubmitting] = useState(false);
  const [mobileTab, setMobileTab] = useState<"menu" | "ticket">("menu");
  const [showVoid, setShowVoid] = useState<string | null>(null);
  const [showPay, setShowPay] = useState(false);
  const [showMove, setShowMove] = useState(false);
  const [showMerge, setShowMerge] = useState(false);
  const [showPreCheck, setShowPreCheck] = useState(false);
  const [showDiscount, setShowDiscount] = useState(false);
  const [showSplit, setShowSplit] = useState(false);
  const [promoters, setPromoters] = useState<PromoterOption[]>([]);
  const [vipShortfallAction, setVipShortfallAction] = useState<"PAY" | "PRECHECK" | null>(null);
  const [vipPin, setVipPin] = useState("");
  const [vipWaiveReason, setVipWaiveReason] = useState("");
  const [vipLoading, setVipLoading] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [subTabModalOpen, setSubTabModalOpen] = useState(false);
  const [subTabName, setSubTabName] = useState("");
  const [creatingSubTab, setCreatingSubTab] = useState(false);
  const [repeatingRound, setRepeatingRound] = useState(false);

  async function fetchOrder(): Promise<Order | null> {
    if (!id) return null;
    if (id.startsWith("offline:") || !isBrowserOnline()) {
      const localEnv = await idbGet<OfflineOrderEnvelope>("offline_orders", id);
      if (localEnv) {
        setOrder(localEnv.order);
        return localEnv.order as unknown as Order;
      }
      if (id.startsWith("offline:")) {
        toast.error("Comanda offline no encontrada");
        navigate("/");
        return null;
      }
    }
    try {
      const res = await api.get(`/orders/${id}`);
      const o = res.data;
      if (o.items) {
        o.items = o.items.map((it: OrderItem) => ({
          ...it,
          productName: it.product?.name ?? it.productName,
        }));
      }
      setOrder(o);
      await idbPut<OfflineOrderEnvelope>("offline_orders", {
        id: o.id,
        branchId: branchKey,
        order: o as OfflineOrderSnapshot,
        updatedAt: new Date().toISOString(),
      });
      return o as Order;
    } catch (e) {
      if (isNetworkError(e)) {
        const localEnv = await idbGet<OfflineOrderEnvelope>("offline_orders", id);
        if (localEnv) {
          setOrder(localEnv.order);
          return localEnv.order as unknown as Order;
        }
      }
      toast.error(e instanceof Error ? e.message : "Error");
      return null;
    }
  }

  async function applyTip(tipCop: number) {
    if (!order) return;
    if (order.id.startsWith("offline:") || !isBrowserOnline()) {
      toast.warning("Sin señal: la propina solo puede ajustarse al estar en línea");
      return;
    }
    try {
      await api.patch(`/orders/${order.id}/tip`, { tipCop });
      await fetchOrder();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function fetchCatalog() {
    if (!isBrowserOnline()) {
      const cached = await idbGet<CachedCatalogRecord>("cached_catalog", branchKey);
      if (cached) {
        setCatalog(cached.categories as unknown as Category[]);
        if (cached.categories.length) setActiveCat(cached.categories[0].id);
        return;
      }
    }
    try {
      const res = await api.get("/catalog");
      const cats = res.data as Category[];
      setCatalog(cats);
      if (cats.length) setActiveCat(cats[0].id);
      await idbPut<CachedCatalogRecord>("cached_catalog", {
        branchId: branchKey,
        categories: cats.map((c) => ({
          id: c.id,
          name: c.name,
          products: c.products.map((p) => ({
            id: p.id,
            name: p.name,
            priceCop: p.priceCop,
            stock: p.stock,
            trackInventory: p.trackInventory,
            isActive: true,
          })),
        })),
        updatedAt: new Date().toISOString(),
      });
    } catch (e) {
      if (isNetworkError(e)) {
        const cached = await idbGet<CachedCatalogRecord>("cached_catalog", branchKey);
        if (cached) {
          setCatalog(cached.categories as unknown as Category[]);
          if (cached.categories.length) setActiveCat(cached.categories[0].id);
        }
      }
    }
  }

  async function fetchPromoters() {
    if (!nightclubEnabled) {
      setPromoters([]);
      return;
    }
    try {
      const res = await api.get("/promoters?activeOnly=true");
      setPromoters(Array.isArray(res.data) ? res.data : []);
    } catch {
      /* ignore */
    }
  }

  async function assignPromoter(promoterId: string) {
    if (!order) return;
    try {
      await api.patch(`/orders/${order.id}/promoter`, {
        promoterId: promoterId || null,
      });
      await fetchOrder();
      toast.success(promoterId ? "Promotor asignado" : "Promotor desvinculado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error asignando promotor");
    }
  }

  useEffect(() => {
    void fetchOrder();
    void fetchCatalog();
    void fetchPromoters();
  }, [id, branchKey]);

  useEffect(() => {
    const onSynced = (ev: Event) => {
      const detail = (ev as CustomEvent<{ mappings?: { clientUuid: string; serverId: string }[] }>).detail;
      if (id?.startsWith("offline:") && detail?.mappings) {
        const localClientUuid = id.slice("offline:".length);
        const mapped = detail.mappings.find((m) => m.clientUuid === localClientUuid);
        if (mapped) {
          navigate(`/orders/${mapped.serverId}`, { replace: true });
          return;
        }
      }
      void fetchOrder();
    };
    window.addEventListener(OFFLINE_SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(OFFLINE_SYNCED_EVENT, onSynced);
  }, [id]);

  useSocketEvent("order:updated", () => fetchOrder());
  useSocketEvent("reconnect", () => fetchOrder());

  function addPending(p: Product) {
    setPending((prev) => {
      const cur = prev[p.id];
      return {
        ...prev,
        [p.id]: { product: p, qty: (cur?.qty ?? 0) + 1, notes: cur?.notes ?? "", showNote: cur?.showNote ?? false },
      };
    });
  }

  function setPendingQty(pid: string, qty: number) {
    setPending((prev) => {
      if (qty <= 0) {
        const copy = { ...prev };
        delete copy[pid];
        return copy;
      }
      return { ...prev, [pid]: { ...prev[pid], qty } };
    });
  }

  async function submitOfflineRound(
    items: { productId: string; quantity: number; notes?: string }[],
  ) {
    if (!order) return;
    const entries = Object.values(pending);
    const maxRound = order.items.reduce(
      (max, it) => Math.max(max, it.roundNumber),
      0,
    );
    const nextRound = maxRound + 1;
    const optimisticItems: OrderItem[] = entries.map((p, idx) => ({
      id: `off-item-${Date.now()}-${idx}`,
      productId: p.product.id,
      productName: p.product.name,
      quantity: p.qty,
      unitPriceCop: p.product.priceCop,
      totalPriceCop: p.product.priceCop * p.qty,
      notes: p.notes || null,
      status: "PENDING",
      roundNumber: nextRound,
      product: { name: p.product.name, sendToKds: true },
    }));

    const nextItems = [...order.items, ...optimisticItems];
    const subtotalCop = nextItems
      .filter((i) => i.status !== "VOIDED")
      .reduce((s, i) => s + i.totalPriceCop, 0);
    const totalCop =
      Math.max(0, subtotalCop - order.discountCop) + order.tipCop;

    const updatedOrder: Order = {
      ...order,
      items: nextItems,
      subtotalCop,
      totalCop,
      isOffline: true,
    };

    setOrder(updatedOrder);
    await idbPut<OfflineOrderEnvelope>("offline_orders", {
      id: updatedOrder.id,
      branchId: branchKey,
      order: updatedOrder as OfflineOrderSnapshot,
      updatedAt: new Date().toISOString(),
    });

    const qtyByProduct = new Map<string, number>();
    for (const p of entries) {
      qtyByProduct.set(p.product.id, (qtyByProduct.get(p.product.id) ?? 0) + p.qty);
    }
    const nextCatalog = catalog.map((cat) => ({
      ...cat,
      products: cat.products.map((prod) => {
        const used = qtyByProduct.get(prod.id) ?? 0;
        if (!used || !prod.trackInventory) return prod;
        return { ...prod, stock: Math.max(0, prod.stock - used) };
      }),
    }));
    setCatalog(nextCatalog);
    await idbPut<CachedCatalogRecord>("cached_catalog", {
      branchId: branchKey,
      categories: nextCatalog.map((c) => ({
        id: c.id,
        name: c.name,
        products: c.products.map((p) => ({
          id: p.id,
          name: p.name,
          priceCop: p.priceCop,
          stock: p.stock,
          trackInventory: p.trackInventory,
          isActive: true,
        })),
      })),
      updatedAt: new Date().toISOString(),
    });

    await enqueueOfflineMutation({
      branchId: branchKey,
      action: "ADD_ITEMS",
      clientUuid: generateClientUuid(),
      payloadJson: {
        orderId: order.id,
        ...(order.clientUuid ? { orderClientUuid: order.clientUuid } : {}),
        items,
      },
    });

    setPending({});
    toast.success("Ronda guardada en modo offline (pendiente de subir)");
  }

  async function submitRound() {
    const items = Object.values(pending).map((p) => ({
      productId: p.product.id,
      quantity: p.qty,
      notes: p.notes || undefined,
    }));
    if (items.length === 0) return;
    setSubmitting(true);
    try {
      if (!isBrowserOnline() || id?.startsWith("offline:")) {
        await submitOfflineRound(items);
        return;
      }
      await api.post(`/orders/${id}/items`, { items });
      setPending({});
      await fetchOrder();
      toast.success("Ronda enviada a barra");
    } catch (e) {
      if (isNetworkError(e)) {
        await submitOfflineRound(items);
        return;
      }
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitAndPay() {
    const items = Object.values(pending).map((p) => ({
      productId: p.product.id,
      quantity: p.qty,
      notes: p.notes || undefined,
    }));
    if (items.length === 0) return;
    setSubmitting(true);
    try {
      if (!isBrowserOnline() || id?.startsWith("offline:")) {
        await submitOfflineRound(items);
        setShowPay(true);
        return;
      }
      await api.post(`/orders/${id}/items`, { items });
      setPending({});
      await fetchOrder();
      toast.success("Ronda enviada · abre cobro rápido");
      setShowPay(true);
    } catch (e) {
      if (isNetworkError(e)) {
        await submitOfflineRound(items);
        setShowPay(true);
        return;
      }
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelOrder() {
    if (!id) return;
    if (!isBrowserOnline() || id.startsWith("offline:")) {
      await enqueueOfflineMutation({
        branchId: branchKey,
        action: "CANCEL_ORDER",
        clientUuid: generateClientUuid(),
        payloadJson: {
          orderId: id,
          ...(order?.clientUuid ? { orderClientUuid: order.clientUuid } : {}),
        },
      });
      await idbDelete("offline_orders", id);
      if (order?.tableId) {
        const cachedTables = await idbGet<CachedTablesRecord>("cached_tables", branchKey);
        if (cachedTables) {
          await idbPut<CachedTablesRecord>("cached_tables", {
            ...cachedTables,
            tables: cachedTables.tables.map((t) =>
              t.id === order.tableId ? { ...t, status: "FREE", orderId: null } : t,
            ),
            updatedAt: new Date().toISOString(),
          });
        }
      }
      toast.success("Mesa liberada en modo offline");
      navigate("/");
      return;
    }
    try {
      await api.post(`/orders/${id}/cancel`);
      toast.success("Mesa liberada");
      navigate("/");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = catalog.flatMap((c) => c.products.map((p) => ({ ...p, catName: c.name, catIndex: catalog.indexOf(c) })));
    if (!q) return null;
    return all.filter((p) => p.name.toLowerCase().includes(q));
  }, [catalog, search]);

  if (!order) return <PageLoader variant="order" />;

  const pendingList = Object.values(pending);
  const pendingQty = pendingList.reduce((s, p) => s + p.qty, 0);
  const activeItems = (order.items || []).filter((i) => i.status !== "VOIDED");
  const remaining = Math.max(0, order.totalCop - order.paidCop);
  const creditBalance = Math.max(0, order.paidCop - order.totalCop);
  const canCancel = order.status === "OPEN" && activeItems.length === 0 && order.paidCop === 0;
  const vipGoalCop = order.minConsumptionCop ?? 0;
  const netConsumptionCop = Math.max(0, order.subtotalCop - order.discountCop);
  const vipShortfallCop = vipGoalCop > 0 ? Math.max(0, vipGoalCop - netConsumptionCop) : 0;
  const vipPct = vipGoalCop > 0 ? Math.min(100, Math.round((netConsumptionCop / vipGoalCop) * 100)) : 0;

  function handleOpenPreCheck() {
    if (order?.status === "OPEN" && vipShortfallCop > 0) {
      setVipShortfallAction("PRECHECK");
      return;
    }
    setShowPreCheck(true);
  }

  function handleOpenPay() {
    if (order?.status === "OPEN" && vipShortfallCop > 0) {
      setVipShortfallAction("PAY");
      return;
    }
    setShowPay(true);
  }

  async function handleChargeVipPenalty() {
    if (!order) return;
    setVipLoading(true);
    try {
      await api.post(`/orders/${order.id}/vip-penalty`, {});
      const pendingAction = vipShortfallAction;
      setVipShortfallAction(null);
      await fetchOrder();
      toast.success("Faltante por consumo mínimo cargado a la cuenta");
      if (pendingAction === "PRECHECK") setShowPreCheck(true);
      else if (pendingAction === "PAY") setShowPay(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo aplicar el cargo VIP");
    } finally {
      setVipLoading(false);
    }
  }

  async function handleRepeatLastRound() {
    if (!order) return;
    if (order.id.startsWith("offline:") || !isBrowserOnline()) {
      toast.warning("Repetir última ronda requiere conexión activa");
      return;
    }
    setRepeatingRound(true);
    try {
      await api.post(`/orders/${order.id}/repeat-last-round`, {});
      triggerHaptic("success");
      toast.success("Última ronda repetida y enviada a barra");
      await fetchOrder();
    } catch (e) {
      triggerHaptic("error");
      toast.error(e instanceof Error ? e.message : "No se pudo repetir la ronda");
    } finally {
      setRepeatingRound(false);
    }
  }

  async function handleCreateSubTab() {
    if (!order?.tableId) return;
    setCreatingSubTab(true);
    try {
      const res = await api.post<{ id: string }>("/orders", {
        type: "TABLE",
        tableId: order.tableId,
        isSubTab: true,
        tabName: subTabName.trim() || "Personal",
      });
      triggerHaptic("success");
      setSubTabModalOpen(false);
      setSubTabName("");
      toast.success("Cuenta personal creada en la mesa");
      navigate(`/orders/${res.data.id}`);
    } catch (e) {
      triggerHaptic("error");
      toast.error(e instanceof Error ? e.message : "No se pudo abrir cuenta aparte");
    } finally {
      setCreatingSubTab(false);
    }
  }

  async function handleDetachTable(tableId: string) {
    if (!order?.tableGroupId) return;
    try {
      await api.post(`/tables/groups/${order.tableGroupId}/detach`, { tableId });
      triggerHaptic("success");
      toast.success("Mesa separada del grupo");
      await fetchOrder();
    } catch (e) {
      triggerHaptic("error");
      toast.error(e instanceof Error ? e.message : "No se pudo separar la mesa");
    }
  }

  async function handleWaiveVipPenalty() {
    if (!order) return;
    if (vipPin.trim().length < 4 || vipWaiveReason.trim().length < 3) {
      toast.error("Ingresa PIN de Dueño (4 dígitos) y motivo válido");
      return;
    }
    setVipLoading(true);
    try {
      await api.post(`/orders/${order.id}/waive-vip-penalty`, {
        adminPin: vipPin.trim(),
        reason: vipWaiveReason.trim(),
      });
      const pendingAction = vipShortfallAction;
      setVipShortfallAction(null);
      setVipPin("");
      setVipWaiveReason("");
      await fetchOrder();
      toast.success("Meta de consumo mínimo exonerada");
      if (pendingAction === "PRECHECK") setShowPreCheck(true);
      else if (pendingAction === "PAY") setShowPay(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "PIN inválido o error al exonerar");
    } finally {
      setVipLoading(false);
    }
  }

  const tableLabel = order.table?.name ?? (order.tableId ? "Mesa" : "Barra Rápida");

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/")}
            className="text-sm text-zinc-500 hover:text-zinc-300 whitespace-nowrap shrink-0"
          >
            ← Salón
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold tracking-tight font-display">
                {tableLabel} · Comanda #{order.orderNumber}
              </h1>
              {vipGoalCop > 0 && (
                <Badge tone="warning" className="gap-1">
                  <Crown className="w-3 h-3" />
                  Palco VIP
                </Badge>
              )}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center gap-2 mt-0.5">
              <span className="tabular-nums">{formatElapsed(order.openedAt)}</span>
              {order.waiter?.name && <span>· {order.waiter.name}</span>}
              {nightclubEnabled && order.status === "OPEN" && promoters.length > 0 && (
                <label className="inline-flex items-center gap-1 text-xs">
                  <UserCheck className="w-3.5 h-3.5 text-amber-500" />
                  <select
                    value={order.promoterId ?? ""}
                    onChange={(e) => assignPromoter(e.target.value)}
                    aria-label="Promotor RRPP"
                    className="px-2 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs text-slate-900 dark:text-zinc-100 outline-none"
                  >
                    <option value="">Sin promotor RRPP</option>
                    {promoters.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        RRPP: {pr.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {order.status !== "OPEN" && order.promoter?.name && (
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                  · RRPP: {order.promoter.name}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleOpenPreCheck}
            disabled={activeItems.length === 0}
            className="whitespace-nowrap"
          >
            <Receipt className="w-4 h-4" />
            Pre-cuenta
          </Button>

          {/* Desktop XL+: full inline actions */}
          <div className="hidden xl:flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowSplit(true)}
              disabled={order.status !== "OPEN" || activeItems.length === 0}
              title="Dividir unidades o fraccionar ítems compartidos"
            >
              <Split className="w-4 h-4" />
              Dividir
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowDiscount(true)}
              disabled={order.status !== "OPEN" || activeItems.length === 0}
            >
              <Percent className="w-4 h-4" />
              Descuento
            </Button>
            {order.tableId && order.status === "OPEN" && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setShowMove(true)}>
                  <ArrowRightLeft className="w-4 h-4" />
                  Mover
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setShowMerge(true)}>
                  <Merge className="w-4 h-4" />
                  Fusionar
                </Button>
              </>
            )}
            {canCancel && (
              <Button variant="outline" size="sm" onClick={cancelOrder} className="text-rose-500 border-rose-500/30 hover:bg-rose-500/10">
                Liberar mesa
              </Button>
            )}
          </div>

          {/* Mobile & Tablet (< xl): crisp labeled dropdown menu */}
          <div className="relative xl:hidden">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setActionsMenuOpen((v) => !v)}
              aria-expanded={actionsMenuOpen}
            >
              <MoreHorizontal className="w-4 h-4" />
              Acciones
            </Button>
            {actionsMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl z-30 py-1.5 text-sm">
                <button
                  type="button"
                  disabled={order.status !== "OPEN" || activeItems.length === 0}
                  onClick={() => {
                    setActionsMenuOpen(false);
                    setShowSplit(true);
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:pointer-events-none"
                >
                  <Split className="w-4 h-4 text-zinc-500" />
                  <span>Dividir cuenta</span>
                </button>
                <button
                  type="button"
                  disabled={order.status !== "OPEN" || activeItems.length === 0}
                  onClick={() => {
                    setActionsMenuOpen(false);
                    setShowDiscount(true);
                  }}
                  className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:pointer-events-none"
                >
                  <Percent className="w-4 h-4 text-zinc-500" />
                  <span>Aplicar descuento</span>
                </button>
                {order.tableId && order.status === "OPEN" && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setActionsMenuOpen(false);
                        setShowMove(true);
                      }}
                      className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <ArrowRightLeft className="w-4 h-4 text-zinc-500" />
                      <span>Mover de mesa</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActionsMenuOpen(false);
                        setShowMerge(true);
                      }}
                      className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Merge className="w-4 h-4 text-zinc-500" />
                      <span>Fusionar mesas</span>
                    </button>
                  </>
                )}
                {canCancel && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      void cancelOrder();
                    }}
                    className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-rose-500 hover:bg-rose-500/10 border-t border-slate-100 dark:border-slate-800 mt-1"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Liberar mesa</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Grupo físico de mesas + Sub-cuentas personales en la misma mesa */}
      {order.tableGroup && order.tableGroup.tables.length > 1 && (
        <div className="rounded-xl px-3.5 py-2.5 bg-sky-500/10 border border-sky-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <Layers className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="font-semibold text-sky-700 dark:text-sky-300">
              {order.tableGroup.name}:
            </span>
            {order.tableGroup.tables.map((gt) => (
              <span
                key={gt.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-zinc-900 border border-sky-500/30 font-medium"
              >
                {gt.name}
                {gt.id !== order.tableGroup!.primaryTableId && order.status === "OPEN" && (
                  <button
                    type="button"
                    onClick={() => void handleDetachTable(gt.id)}
                    className="ml-1 text-rose-500 hover:text-rose-400 font-bold"
                    title={`Separar ${gt.name}`}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {order.tableId && !order.id.startsWith("offline:") && (
        <div className="flex flex-wrap items-center gap-1.5">
          {(order.siblingTabs ?? []).map((tab) => {
            const isCurrent = tab.id === order.id;
            const due = Math.max(0, tab.totalCop - tab.paidCop);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (!isCurrent) navigate(`/orders/${tab.id}`);
                }}
                className={`min-h-9 px-3 py-1.5 rounded-xl text-xs font-medium border transition inline-flex items-center gap-1.5 ${
                  isCurrent
                    ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : "border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:border-amber-500/50"
                }`}
              >
                <span>
                  {tab.isSubTab ? (tab.tabName || "Personal") : "Cuenta Mesa"}
                </span>
                <span className="tabular-nums opacity-80">{formatCop(due)}</span>
              </button>
            );
          })}
          {order.status === "OPEN" && (
            <button
              type="button"
              onClick={() => setSubTabModalOpen(true)}
              className="min-h-9 px-3 py-1.5 rounded-xl text-xs font-medium border border-dashed border-amber-500/60 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 inline-flex items-center gap-1"
            >
              <UserPlus className="w-3.5 h-3.5" />
              + Cuenta aparte
            </button>
          )}
        </div>
      )}

      {/* Mobile tabs */}
      <div className="lg:hidden flex gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl">
        <button
          onClick={() => setMobileTab("menu")}
          className={`flex-1 py-2 rounded-lg text-sm font-medium ${mobileTab === "menu" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"}`}
        >
          Menú
        </button>
        <button
          onClick={() => setMobileTab("ticket")}
          className={`flex-1 py-2 rounded-lg text-sm font-medium ${mobileTab === "ticket" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"}`}
        >
          Cuenta ({activeItems.length + pendingQty})
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Catalog column */}
        <div className={`lg:col-span-7 xl:col-span-8 space-y-4 ${mobileTab === "ticket" ? "hidden lg:block" : ""}`}>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto..."
              className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 outline-none text-sm focus:ring-2 focus:ring-amber-500/30"
            />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {!search && (
            <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {catalog.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setActiveCat(c.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition ${
                    activeCat === c.id
                      ? "bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100"
                      : "bg-white text-zinc-600 border-slate-200 hover:border-slate-300 dark:bg-[#111827] dark:text-zinc-400 dark:border-slate-800"
                  }`}
                >
                  {c.name} ({c.products.length})
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {(search ? filteredProducts ?? [] : catalog.find((c) => c.id === activeCat)?.products ?? []).map((p) => {
              const catIndex = search ? catalog.findIndex((c) => c.products.some((pp) => pp.id === p.id)) : catalog.findIndex((c) => c.id === activeCat);
              const pendingItem = pending[p.id];
              const lowStock = p.trackInventory && p.stock <= (p.minStock ?? 5);
              const outOfStock = p.trackInventory && p.stock <= 0;
              return (
                <button
                  key={p.id}
                  onClick={() => !outOfStock && addPending(p)}
                  disabled={outOfStock}
                  className={`relative text-left rounded-xl border p-3 transition active:scale-[0.98] ${
                    pendingItem
                      ? "border-amber-500 ring-1 ring-amber-500/30 bg-amber-500/5"
                      : "bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                  } ${outOfStock ? "opacity-40 cursor-not-allowed" : ""}`}
                >
                  <div className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${catBgClass(catIndex >= 0 ? catIndex : 0)}`} />
                  <div className="pl-2">
                    <div className="text-sm font-semibold line-clamp-2 leading-snug">{p.name}</div>
                    <div className="flex items-center justify-between gap-1 mt-1.5">
                      <span className="text-sm font-bold tabular-nums whitespace-nowrap">{formatCop(p.priceCop)}</span>
                      {p.trackInventory && (
                        <span className={`text-[10px] tabular-nums ${outOfStock ? "text-rose-500 font-semibold" : lowStock ? "text-amber-500 font-semibold" : "text-zinc-400"}`}>
                          {outOfStock ? "Agotado" : `${p.stock} disp.`}
                        </span>
                      )}
                    </div>
                  </div>
                  {pendingItem && (
                    <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-amber-500 text-slate-950 text-xs font-bold flex items-center justify-center">
                      {pendingItem.qty}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Ticket column */}
        <div className={`lg:col-span-5 xl:col-span-4 lg:sticky lg:top-6 ${mobileTab === "menu" ? "hidden lg:block" : ""}`}>
          <Card className="flex flex-col lg:max-h-[calc(100vh-140px)] overflow-hidden">
            {vipGoalCop > 0 && (
              <div className="p-3.5 bg-amber-500/10 border-b border-amber-500/20 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
                    <Crown className="w-3.5 h-3.5" />
                    Consumo Mínimo VIP
                  </span>
                  <span className="tabular-nums font-bold">
                    {formatCop(netConsumptionCop)} / {formatCop(vipGoalCop)} ({vipPct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-amber-500/20 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      vipShortfallCop === 0 ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                    style={{ width: `${vipPct}%` }}
                  />
                </div>
                <div className="text-[11px] flex justify-between">
                  {vipShortfallCop === 0 ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      Meta VIP cumplida
                    </span>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-300 font-medium tabular-nums">
                      Faltan {formatCop(vipShortfallCop)} para la meta
                    </span>
                  )}
                </div>
              </div>
            )}
            {pendingList.length > 0 && (
              <div className="p-4 bg-amber-500/5 border-b border-amber-500/20">
                <div className="text-xs font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wide mb-2">
                  Ronda por enviar
                </div>
                <div className="space-y-2">
                  {pendingList.map((p) => (
                    <div key={p.product.id} className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">{p.product.name}</div>
                        {p.showNote && (
                          <input
                            value={p.notes}
                            onChange={(e) =>
                              setPending((prev) => ({
                                ...prev,
                                [p.product.id]: { ...prev[p.product.id], notes: e.target.value },
                              }))
                            }
                            placeholder="Nota (sin hielo...)"
                            className="mt-1 w-full px-2 py-1 text-xs rounded bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700"
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPendingQty(p.product.id, p.qty - 1)}
                          className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 flex items-center justify-center"
                          aria-label={`Quitar 1 a ${p.product.name}`}
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="w-6 text-center text-sm tabular-nums">{p.qty}</span>
                        <button
                          type="button"
                          onClick={() => setPendingQty(p.product.id, p.qty + 1)}
                          className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 flex items-center justify-center"
                          aria-label={`Sumar 1 a ${p.product.name}`}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="text-sm font-semibold tabular-nums w-20 text-right">
                        {formatCop(p.product.priceCop * p.qty)}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPending((prev) => ({
                            ...prev,
                            [p.product.id]: { ...prev[p.product.id], showNote: !prev[p.product.id].showNote },
                          }))
                        }
                        className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                        aria-label={`Agregar nota a ${p.product.name}`}
                      >
                        <MessageSquarePlus className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between mt-3 pt-2 border-t border-amber-500/20">
                  <span className="text-sm font-medium">Subtotal ronda</span>
                  <span className="font-bold tabular-nums">
                    {formatCop(pendingList.reduce((s, p) => s + p.product.priceCop * p.qty, 0))}
                  </span>
                </div>
                <div className="flex gap-2 mt-2">
                  <Button onClick={submitRound} disabled={submitting} className="flex-1" size="lg">
                    <Send className="w-4 h-4" />
                    Enviar ({pendingQty})
                  </Button>
                  {order.type === "QUICK_BAR" && canCharge && (
                    <Button
                      variant="secondary"
                      onClick={submitAndPay}
                      disabled={submitting}
                      size="lg"
                      title="Enviar a barra y cobrar de una vez"
                    >
                      <Zap className="w-4 h-4 text-amber-500" />
                      Cobrar ya
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="flex-1 overflow-auto p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                  Consumo en mesa
                </div>
                {order.status === "OPEN" && activeItems.length > 0 && (
                  <button
                    type="button"
                    disabled={repeatingRound}
                    onClick={() => void handleRepeatLastRound()}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 inline-flex items-center gap-1 transition disabled:opacity-50"
                  >
                    <RotateCw className={`w-3 h-3 ${repeatingRound ? "animate-spin" : ""}`} />
                    Repetir ronda
                  </button>
                )}
              </div>
              {order.items.length === 0 && (
                <div className="text-sm text-zinc-400 dark:text-zinc-500 py-6 text-center">
                  Toca productos del menú para armar la primera ronda
                </div>
              )}
              {Array.from(new Set(order.items.map((i) => i.roundNumber))).sort((a, b) => a - b).map((rn) => (
                <div key={rn} className="space-y-1">
                  <div className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500 uppercase">
                    Ronda {rn}
                  </div>
                  {order.items
                    .filter((i) => i.roundNumber === rn)
                    .map((it) => (
                      <div
                        key={it.id}
                        className={`flex items-start justify-between gap-2 py-1.5 ${it.status === "VOIDED" ? "opacity-40 line-through" : ""}`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="text-sm">
                            {it.quantity}× {it.productName ?? it.product?.name}
                          </div>
                          {it.notes && <div className="text-xs text-zinc-500 dark:text-zinc-400">{it.notes}</div>}
                          <Badge tone={STATUS_BADGE[it.status] ?? "neutral"} className="mt-0.5">
                            {ORDER_ITEM_STATUS_LABELS[it.status] ?? it.status}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="text-sm font-semibold tabular-nums">{formatCop(it.totalPriceCop)}</div>
                          {it.status !== "VOIDED" && order.status === "OPEN" && (
                            <button
                              type="button"
                              onClick={() => setShowVoid(it.id)}
                              className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-300 hover:text-rose-500"
                              aria-label={`Anular ${it.productName ?? it.product?.name ?? "ítem"}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              ))}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 p-4 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-zinc-500 dark:text-zinc-400">Subtotal</span>
                <span className="tabular-nums">{formatCop(order.subtotalCop)}</span>
              </div>
              {order.discountCop > 0 && (
                <div className="flex justify-between text-sm gap-3">
                  <div className="min-w-0">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      Descuento
                    </span>
                    {order.discountReason && (
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {order.discountReason}
                      </div>
                    )}
                  </div>
                  <span className="tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                    -{formatCop(order.discountCop)}
                  </span>
                </div>
              )}
              {order.status === "OPEN" && activeItems.length > 0 && (
                <div className="flex items-center justify-between text-sm gap-2">
                  <div className="min-w-0">
                    <span className="text-zinc-500 dark:text-zinc-400">Propina voluntaria</span>
                    {order.tipCop > 0 && (
                      <div className="text-[11px] text-amber-600 dark:text-amber-400 tabular-nums">
                        {formatCop(order.tipCop)}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => applyTip(0)}
                      className={`min-h-10 px-3 py-1.5 rounded-lg text-xs border transition ${
                        order.tipCop === 0
                          ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          : "border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      0%
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyTip(
                          Math.round(
                            Math.max(0, order.subtotalCop - order.discountCop) * 0.1,
                          ),
                        )
                      }
                      className={`min-h-10 px-3 py-1.5 rounded-lg text-xs border transition ${
                        order.tipCop > 0 &&
                        order.tipCop ===
                          Math.round(
                            Math.max(0, order.subtotalCop - order.discountCop) * 0.1,
                          )
                          ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          : "border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      10%
                    </button>
                  </div>
                </div>
              )}
              {order.tipCop > 0 && order.status !== "OPEN" && (
                <div className="flex justify-between text-sm">
                  <span className="text-zinc-500 dark:text-zinc-400">Propina voluntaria</span>
                  <span className="tabular-nums">{formatCop(order.tipCop)}</span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1">
                <span className="font-semibold">Total</span>
                <span className="text-lg font-bold tabular-nums">{formatCop(order.totalCop)}</span>
              </div>
              {order.paidCop > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-zinc-500 dark:text-zinc-400">Abonado</span>
                  <span className="tabular-nums text-emerald-600 dark:text-emerald-400">{formatCop(order.paidCop)}</span>
                </div>
              )}
              {creditBalance > 0 ? (
                <div className="flex justify-between items-center gap-2">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Saldo a favor (abono)
                  </span>
                  <span className="text-2xl font-bold tabular-nums whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                    {formatCop(creditBalance)}
                  </span>
                </div>
              ) : (
                <div className="flex justify-between items-center gap-2">
                  <span className="font-semibold">Saldo pendiente</span>
                  <span className="text-2xl font-bold tabular-nums whitespace-nowrap">{formatCop(remaining)}</span>
                </div>
              )}

              {order.status === "OPEN" ? (
                canCharge ? (
                  <Button
                    onClick={handleOpenPay}
                    disabled={remaining <= 0 && vipShortfallCop === 0}
                    className="w-full"
                    size="lg"
                  >
                    {vipGoalCop > 0 && vipShortfallCop > 0
                      ? "Validar meta VIP"
                      : `Cobrar ${formatCop(remaining)}`}
                  </Button>
                ) : (
                  <div className="text-center text-sm text-zinc-500 dark:text-zinc-400 py-2">
                    Solicita cobro en caja
                  </div>
                )
              ) : (
                <div className="text-center text-sm text-zinc-500 dark:text-zinc-400 py-2">
                  Comanda {order.status === "PAID" ? "pagada" : "cancelada"}
                  <Button variant="secondary" onClick={() => navigate("/")} className="w-full mt-2">
                    Volver al Salón
                  </Button>
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Mobile floating bar */}
      <div className="lg:hidden fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] inset-x-0 z-20 px-4">
        <div className="bg-white/95 dark:bg-[#111827]/95 backdrop-blur border border-slate-200 dark:border-slate-800 rounded-2xl shadow-lg p-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Total</div>
            <div className="text-lg font-bold tabular-nums">{formatCop(order.totalCop)}</div>
          </div>
          {pendingList.length > 0 ? (
            <Button onClick={submitRound} disabled={submitting} size="lg">
              <Send className="w-4 h-4" />
              Enviar ({pendingQty})
            </Button>
          ) : canCharge ? (
            <Button onClick={handleOpenPay} disabled={remaining <= 0 && vipShortfallCop === 0} size="lg">
              Cobrar
            </Button>
          ) : (
            <span className="text-xs text-zinc-500 dark:text-zinc-400 text-right">
              Solicita cobro en caja
            </span>
          )}
        </div>
      </div>

      {showVoid && (
        <VoidModal
          orderId={order.id}
          itemId={showVoid}
          productName={order.items.find((i) => i.id === showVoid)?.productName ?? ""}
          quantity={order.items.find((i) => i.id === showVoid)?.quantity ?? 0}
          totalCop={order.items.find((i) => i.id === showVoid)?.totalPriceCop ?? 0}
          onClose={() => setShowVoid(null)}
          onDone={() => {
            setShowVoid(null);
            fetchOrder();
          }}
        />
      )}
      {showPay && (
        <PaymentModal
          order={order}
          onClose={() => setShowPay(false)}
          onDone={async () => {
            setShowPay(false);
            const updated = await fetchOrder();
            if (updated?.status === "PAID") navigate("/");
          }}
        />
      )}
      {showPreCheck && <PreCheckModal order={order} onClose={() => setShowPreCheck(false)} />}
      {showDiscount && (
        <DiscountModal
          order={order}
          onClose={() => setShowDiscount(false)}
          onDone={async () => {
            setShowDiscount(false);
            const updated = await fetchOrder();
            if (updated?.status === "PAID") {
              toast.success("Comanda cerrada por cortesía");
              navigate("/");
            }
          }}
        />
      )}
      {showSplit && (
        <SplitOrderModal
          order={order}
          onClose={() => setShowSplit(false)}
          onDone={() => {
            setShowSplit(false);
            fetchOrder();
          }}
        />
      )}
      {showMove && (
        <MoveTableModal
          orderId={order.id}
          onClose={() => setShowMove(false)}
          onDone={() => {
            setShowMove(false);
            fetchOrder();
          }}
        />
      )}
      {showMerge && (
        <MergeTableModal
          orderId={order.id}
          onClose={() => setShowMerge(false)}
          onDone={(targetOrderId) => {
            setShowMerge(false);
            navigate(`/orders/${targetOrderId}`);
          }}
        />
      )}
      {vipShortfallAction && vipShortfallCop > 0 && (
        <Modal
          open
          onClose={() => {
            setVipShortfallAction(null);
            setVipPin("");
            setVipWaiveReason("");
          }}
          title="Meta de Consumo VIP pendiente"
          closeOnBackdrop={false}
          closeOnEscape={false}
        >
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="text-sm space-y-1">
                <div className="font-semibold text-amber-700 dark:text-amber-300">
                  El palco aún no completa el consumo mínimo pactado
                </div>
                <div className="text-xs text-slate-600 dark:text-zinc-300 space-y-0.5 tabular-nums">
                  <div>Meta pactada: {formatCop(vipGoalCop)}</div>
                  <div>Consumo actual: {formatCop(netConsumptionCop)}</div>
                  <div className="font-bold text-amber-600 dark:text-amber-400">
                    Faltante: {formatCop(vipShortfallCop)}
                  </div>
                </div>
              </div>
            </div>

            {canCharge ? (
              <Button
                variant="primary"
                onClick={handleChargeVipPenalty}
                disabled={vipLoading}
                className="w-full"
              >
                {vipLoading
                  ? "Aplicando cargo..."
                  : `Cargar excedente (${formatCop(vipShortfallCop)}) y continuar`}
              </Button>
            ) : (
              <div className="text-xs text-amber-600 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                Solo Cajero o Dueño puede cargar el excedente VIP; o solicita exoneración con PIN de Dueño.
              </div>
            )}

            <div className="border-t border-slate-200 dark:border-zinc-800 pt-3 space-y-2.5">
              <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                O exonerar meta con PIN de Dueño
              </div>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={vipPin}
                onChange={(e) => setVipPin(e.target.value)}
                placeholder="PIN de administrador *"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
              />
              <input
                value={vipWaiveReason}
                onChange={(e) => setVipWaiveReason(e.target.value)}
                placeholder="Motivo de exoneración (ej. Cortesía VIP / Autorizado por gerencia)"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
              />
              <Button
                variant="secondary"
                onClick={handleWaiveVipPenalty}
                disabled={vipLoading}
                className="w-full"
              >
                Exonerar consumo mínimo y continuar
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {subTabModalOpen && (
        <Modal
          open
          onClose={() => setSubTabModalOpen(false)}
          title="Nueva cuenta aparte en mesa"
        >
          <div className="space-y-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Crea una cuenta personal ligada a esta misma mesa sin liberar la mesa hasta que todas las cuentas se cobren.
            </p>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Nombre / Etiqueta del cliente</label>
              <input
                value={subTabName}
                onChange={(e) => setSubTabName(e.target.value)}
                placeholder="Ej. Andrés / Silla 3"
                maxLength={50}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
              />
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => setSubTabModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                className="flex-1"
                disabled={creatingSubTab}
                onClick={() => void handleCreateSubTab()}
              >
                {creatingSubTab ? "Creando..." : "Abrir cuenta"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}