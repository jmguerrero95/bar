import { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useSocketEvent } from "../../lib/socket";
import { ORDER_ITEM_STATUS_LABELS } from "../../lib/labels";
import { formatCop, formatElapsed } from "../../lib/utils";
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
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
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
  items: OrderItem[];
  waiter?: { name: string } | null;
  openedAt: string;
}

interface Product {
  id: string;
  name: string;
  priceCop: number;
  categoryId: string;
  trackInventory: boolean;
  stock: number;
  minStock: number;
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
  const { user } = useAuth();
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

  async function fetchOrder() {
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
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function applyTip(tipCop: number) {
    if (!order) return;
    try {
      await api.patch(`/orders/${order.id}/tip`, { tipCop });
      await fetchOrder();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function fetchCatalog() {
    try {
      const res = await api.get("/catalog");
      setCatalog(res.data);
      if (res.data.length) setActiveCat(res.data[0].id);
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    fetchOrder();
    fetchCatalog();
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

  async function submitRound() {
    const items = Object.values(pending).map((p) => ({
      productId: p.product.id,
      quantity: p.qty,
      notes: p.notes || undefined,
    }));
    if (items.length === 0) return;
    setSubmitting(true);
    try {
      await api.post(`/orders/${id}/items`, { items });
      setPending({});
      await fetchOrder();
      toast.success("Ronda enviada a barra");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelOrder() {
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
  const remaining = order.totalCop - order.paidCop;
  const canCancel = order.status === "OPEN" && activeItems.length === 0 && order.paidCop === 0;

  const tableLabel = order.table?.name ?? (order.tableId ? "Mesa" : "Barra Rápida");

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate("/")} className="text-sm text-zinc-500 hover:text-zinc-300">
            ← Salón
          </button>
          <div>
            <h1 className="text-xl font-bold tracking-tight font-display">
              {tableLabel} · Comanda #{order.orderNumber}
            </h1>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
              <span className="tabular-nums">{formatElapsed(order.openedAt)}</span>
              {order.waiter?.name && <span>· {order.waiter.name}</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowPreCheck(true)}
            disabled={activeItems.length === 0}
          >
            <Receipt className="w-4 h-4" />
            Pre-cuenta
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowSplit(true)}
            disabled={
              order.status !== "OPEN" ||
              activeItems.length === 0 ||
              activeItems.reduce((sum, item) => sum + item.quantity, 0) <= 1
            }
            title="Se requieren al menos 2 unidades para dividir"
          >
            <Split className="w-4 h-4" />
            <span className="hidden sm:inline">Dividir</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowDiscount(true)}
            disabled={order.status !== "OPEN" || activeItems.length === 0}
          >
            <Percent className="w-4 h-4" />
            <span className="hidden sm:inline">Descuento</span>
          </Button>
          {order.tableId && order.status === "OPEN" && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setShowMove(true)}>
                <ArrowRightLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Mover</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setShowMerge(true)}>
                <Merge className="w-4 h-4" />
                <span className="hidden sm:inline">Fusionar</span>
              </Button>
            </>
          )}
          {canCancel && (
            <Button variant="ghost" size="sm" onClick={cancelOrder} className="text-rose-500 hover:bg-rose-500/10">
              Liberar mesa
            </Button>
          )}
        </div>
      </div>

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
              const lowStock = p.trackInventory && p.stock <= p.minStock;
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
                    <div className="text-sm font-semibold line-clamp-2">{p.name}</div>
                    <div className="text-sm font-bold tabular-nums mt-1">{formatCop(p.priceCop)}</div>
                    {lowStock && (
                      <div className={`text-[10px] mt-1 ${outOfStock ? "text-rose-500" : "text-amber-500"}`}>
                        {outOfStock ? "Sin stock" : `Quedan ${p.stock}`}
                      </div>
                    )}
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
                          onClick={() => setPendingQty(p.product.id, p.qty - 1)}
                          className="w-7 h-7 rounded bg-slate-100 dark:bg-zinc-800 flex items-center justify-center"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center text-sm tabular-nums">{p.qty}</span>
                        <button
                          onClick={() => setPendingQty(p.product.id, p.qty + 1)}
                          className="w-7 h-7 rounded bg-slate-100 dark:bg-zinc-800 flex items-center justify-center"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="text-sm font-semibold tabular-nums w-20 text-right">
                        {formatCop(p.product.priceCop * p.qty)}
                      </div>
                      <button
                        onClick={() =>
                          setPending((prev) => ({
                            ...prev,
                            [p.product.id]: { ...prev[p.product.id], showNote: !prev[p.product.id].showNote },
                          }))
                        }
                        className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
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
                <Button onClick={submitRound} disabled={submitting} className="w-full mt-2" size="lg">
                  <Send className="w-4 h-4" />
                  Enviar Ronda a Barra ({pendingQty})
                </Button>
              </div>
            )}

            <div className="flex-1 overflow-auto p-4 space-y-3">
              <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                Consumo en mesa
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
                              onClick={() => setShowVoid(it.id)}
                              className="text-zinc-400 hover:text-rose-500"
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
                      onClick={() => applyTip(0)}
                      className={`px-2.5 py-1 rounded-lg text-xs border transition ${
                        order.tipCop === 0
                          ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400"
                      }`}
                    >
                      0%
                    </button>
                    <button
                      onClick={() =>
                        applyTip(
                          Math.round(
                            Math.max(0, order.subtotalCop - order.discountCop) * 0.1,
                          ),
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs border transition ${
                        order.tipCop > 0 &&
                        order.tipCop ===
                          Math.round(
                            Math.max(0, order.subtotalCop - order.discountCop) * 0.1,
                          )
                          ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400"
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
              <div className="flex justify-between items-center">
                <span className="font-semibold">Saldo pendiente</span>
                <span className="text-2xl font-bold tabular-nums">{formatCop(remaining)}</span>
              </div>

              {order.status === "OPEN" ? (
                canCharge ? (
                  <Button
                    onClick={() => setShowPay(true)}
                    disabled={remaining <= 0}
                    className="w-full"
                    size="lg"
                  >
                    Cobrar {formatCop(remaining)}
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
      <div className="lg:hidden fixed bottom-16 inset-x-0 z-20 px-4">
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
            <Button onClick={() => setShowPay(true)} disabled={remaining <= 0} size="lg">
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
            await fetchOrder();
            try {
              const res = await api.get(`/orders/${id}`);
              if (res.data.status === "PAID") navigate("/");
            } catch {
              /* ignore */
            }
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
            await fetchOrder();
            try {
              const res = await api.get(`/orders/${id}`);
              if (res.data.status === "PAID") {
                toast.success("Comanda cerrada por cortesía");
                navigate("/");
              }
            } catch {
              /* ignore */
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
    </div>
  );
}