import { useEffect, useState } from "react";
import { useAuth } from "../../lib/auth";
import { useSocketEvent } from "../../lib/socket";
import { formatCop } from "../../lib/utils";
import {
  DollarSign,
  Clock,
  TrendingDown,
  ShieldAlert,
  RefreshCw,
  Banknote,
  Smartphone,
  CreditCard,
  Ticket,
  ShieldCheck,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { PageLoader } from "../../components/ui/Skeleton";
import api from "../../lib/api";
import { toast } from "sonner";

interface Summary {
  activeShiftId: string | null;
  openShiftsCount?: number;
  byRegister?: { registerId: string; registerName: string; shiftId: string; paidSalesCop: number }[];
  paidSalesCop: number;
  netSalesCop: number;
  cogsCop?: number;
  grossProfitCop?: number;
  grossMarginPct?: number;
  tipsCop: number;
  discountsTotalCop: number;
  openTabsCop: number;
  expensesCop: number;
  voidsCount: number;
  voidsTotalCop: number;
  byMethod: Record<string, number>;
  hourlySales: { hour: string; totalCop: number }[];
  topProducts: { productName: string; quantity: number; totalCop: number }[];
}

interface VoidLog {
  id: string;
  tableName: string;
  productName: string;
  amountCop: number;
  reason: string;
  requestedByName: string;
  authorizedByName: string;
  createdAt: string;
}

interface LowStockProduct {
  id: string;
  name: string;
  stock: number;
  minStock: number;
  trackInventory: boolean;
}

const METHOD_META: Record<string, { label: string; icon: typeof Banknote; color: string; bar: string }> = {
  CASH: { label: "Efectivo", icon: Banknote, color: "text-emerald-600 dark:text-emerald-400", bar: "bg-emerald-500" },
  NEQUI: { label: "Nequi", icon: Smartphone, color: "text-violet-600 dark:text-violet-400", bar: "bg-violet-500" },
  CARD: { label: "Datáfono", icon: CreditCard, color: "text-sky-600 dark:text-sky-400", bar: "bg-sky-500" },
  OTHER: { label: "Covers / Abonos", icon: Ticket, color: "text-amber-600 dark:text-amber-400", bar: "bg-amber-500" },
};

export default function DashboardPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [voids, setVoids] = useState<VoidLog[]>([]);
  const [lowStock, setLowStock] = useState<LowStockProduct[]>([]);
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});
  const [savingStock, setSavingStock] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  async function fetchAll() {
    try {
      const [s, v, l] = await Promise.all([
        api.get("/dashboard/summary"),
        api.get("/dashboard/voids"),
        api.get("/dashboard/low-stock"),
      ]);
      setSummary(s.data);
      setVoids(v.data);
      setLowStock(l.data);
      const drafts: Record<string, string> = {};
      (l.data as LowStockProduct[]).forEach((p) => {
        drafts[p.id] = String(p.stock);
      });
      setStockDrafts(drafts);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchAll();
  }, []);

  useSocketEvent("void:created", () => fetchAll());
  useSocketEvent("order:updated", () => fetchAll());
  useSocketEvent("shift:updated", () => fetchAll());
  useSocketEvent("reconnect", () => fetchAll());

  async function refresh() {
    setRefreshing(true);
    await fetchAll();
    setRefreshing(false);
  }

  async function updateStock(id: string, stock: number) {
    setSavingStock(id);
    try {
      await api.patch(`/catalog/products/${id}/stock`, { stock });
      toast.success("Stock actualizado");
      fetchAll();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSavingStock(null);
    }
  }

  if (user?.role !== "OWNER") {
    return <div className="p-4 text-rose-500">Acceso restringido</div>;
  }

  if (loading) {
    return <PageLoader variant="dashboard" />;
  }

  const methodTotal = Object.values(summary?.byMethod ?? {}).reduce((s, v) => s + v, 0);
  const topMax = summary?.topProducts?.[0]?.totalCop ?? 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display">Panel del Dueño</h1>
          <div className="flex items-center gap-2 mt-1">
            {summary?.activeShiftId ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Turno en curso
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                Sin turno abierto
              </span>
            )}
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={refresh} disabled={refreshing}>
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          Actualizar
        </Button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 flex items-center justify-center shrink-0">
              <DollarSign className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Ventas Netas</div>
          </div>
          <div className="text-xl sm:text-2xl font-bold tabular-nums truncate">{formatCop(summary?.netSalesCop ?? 0)}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 flex flex-wrap gap-x-1.5">
            <span className="whitespace-nowrap">Recaudado: {formatCop(summary?.paidSalesCop ?? 0)}</span>
            <span>·</span>
            <span className="whitespace-nowrap">Propinas: {formatCop(summary?.tipsCop ?? 0)}</span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">En Mesas Abiertas</div>
          </div>
          <div className="text-xl sm:text-2xl font-bold tabular-nums truncate">{formatCop(summary?.openTabsCop ?? 0)}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Por cobrar en salón</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-orange-500/10 flex items-center justify-center shrink-0">
              <TrendingDown className="w-5 h-5 text-orange-600 dark:text-orange-400" />
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Gastos de Caja Menor</div>
          </div>
          <div className="text-xl sm:text-2xl font-bold tabular-nums truncate">{formatCop(summary?.expensesCop ?? 0)}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">Salidas registradas</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400" />
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Anulaciones Auditadas</div>
          </div>
          <div className="text-xl sm:text-2xl font-bold tabular-nums truncate">{formatCop(summary?.voidsTotalCop ?? 0)}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {summary?.voidsCount ?? 0} {summary?.voidsCount === 1 ? "anulación" : "anulaciones"} en el turno
          </div>
        </Card>
      </div>

      {/* Tips & discounts mini indicators */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="success">
          Utilidad bruta: {formatCop(summary?.grossProfitCop ?? 0)} ({summary?.grossMarginPct ?? 0}%)
        </Badge>
        <Badge tone="neutral">Costo inventario (COGS): {formatCop(summary?.cogsCop ?? 0)}</Badge>
        {(summary?.cogsCop ?? 0) === 0 && (summary?.netSalesCop ?? 0) > 0 && (
          <Badge tone="info">Registra compras en Menú para calcular margen real</Badge>
        )}
        <Badge tone="warning">Propinas del turno: {formatCop(summary?.tipsCop ?? 0)}</Badge>
        <Badge tone="neutral">Descuentos aplicados: {formatCop(summary?.discountsTotalCop ?? 0)}</Badge>
        {(summary?.byRegister?.length ?? 0) >= 2 &&
          summary?.byRegister?.map((reg) => (
            <Badge key={reg.registerId} tone="info">
              {reg.registerName}: {formatCop(reg.paidSalesCop)}
            </Badge>
          ))}
      </div>

      {/* Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7 p-4">
          <h3 className="font-semibold mb-3">Ventas por Hora</h3>
          {summary?.hourlySales && summary.hourlySales.length > 0 ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={summary.hourlySales}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                <XAxis dataKey="hour" tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => `$${Math.round(v / 1000)}k`}
                />
                <Tooltip
                  formatter={(v) => [formatCop(Number(v)), "Ventas"]}
                  cursor={{ fill: "var(--tooltip-cursor)" }}
                  labelStyle={{ color: "var(--tooltip-text)", fontWeight: 600 }}
                  itemStyle={{ color: "#f59e0b" }}
                  contentStyle={{
                    backgroundColor: "var(--tooltip-bg, #fff)",
                    border: "1px solid var(--tooltip-border, #e2e8f0)",
                    color: "var(--tooltip-text, #0f172a)",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="totalCop" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-zinc-400 dark:text-zinc-500">
              <Clock className="w-8 h-8 mb-2" />
              <div className="text-sm">Las ventas del turno aparecerán aquí por hora</div>
            </div>
          )}
        </Card>

        <div className="lg:col-span-5 space-y-4">
          <Card className="p-4">
            <h3 className="font-semibold mb-3">Recaudo por Método</h3>
            <div className="space-y-3">
              {Object.entries(METHOD_META).map(([key, meta]) => {
                const amount = summary?.byMethod?.[key] ?? 0;
                const pct = methodTotal > 0 ? Math.round((amount / methodTotal) * 100) : 0;
                const Icon = meta.icon;
                return (
                  <div key={key}>
                    <div className="flex items-center justify-between text-sm mb-1">
                      <div className="flex items-center gap-2">
                        <Icon className={`w-4 h-4 ${meta.color}`} />
                        <span>{meta.label}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">{pct}%</span>
                        <span className="font-semibold tabular-nums">{formatCop(amount)}</span>
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div className={`h-full rounded-full ${meta.bar}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="font-semibold mb-3">Top 5 Productos</h3>
            <div className="space-y-2">
              {(summary?.topProducts ?? []).map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="text-xs font-bold text-zinc-400 w-5">#{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{p.productName}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">{p.quantity} uds</div>
                  </div>
                  <div className="text-sm font-bold tabular-nums">{formatCop(p.totalCop)}</div>
                  <div className="w-16 h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                    <div className="h-full bg-amber-500 rounded-full" style={{ width: `${topMax > 0 ? (p.totalCop / topMax) * 100 : 0}%` }} />
                  </div>
                </div>
              ))}
              {(summary?.topProducts ?? []).length === 0 && (
                <div className="text-sm text-zinc-500 dark:text-zinc-400 py-4 text-center">Sin ventas aún</div>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Anti-fraud + stock */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7 p-4">
          <h3 className="font-semibold mb-3">Alertas de Anulación (En Vivo)</h3>
          <div className="space-y-2 max-h-72 overflow-auto">
            {voids.map((v) => (
              <div key={v.id} className="border-l-2 border-rose-500 pl-3 py-2 bg-rose-500/5 rounded-r-lg">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">
                    {v.tableName} · {v.productName}
                  </span>
                  <span className="text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400">
                    {formatCop(v.amountCop)}
                  </span>
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  <Badge tone="danger">{v.reason}</Badge>
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  Solicitó: {v.requestedByName} · Autorizó PIN: {v.authorizedByName} ·{" "}
                  {new Date(v.createdAt).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" })}
                </div>
              </div>
            ))}
            {voids.length === 0 && (
              <div className="flex flex-col items-center justify-center py-10 text-zinc-400 dark:text-zinc-500">
                <ShieldCheck className="w-8 h-8 mb-2 text-emerald-500" />
                <div className="text-sm">Sin anulaciones en este turno</div>
              </div>
            )}
          </div>
        </Card>

        <Card className="lg:col-span-5 p-4">
          <h3 className="font-semibold mb-3">Alertas de Stock Bajo</h3>
          <div className="space-y-2">
            {lowStock.map((p) => {
              const draft = stockDrafts[p.id] ?? String(p.stock);
              const changed = Number(draft) !== p.stock;
              return (
                <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{p.name}</div>
                    <Badge tone={p.stock <= 0 ? "danger" : "warning"}>
                      {p.stock <= 0 ? "Sin stock" : `Quedan ${p.stock} / mín ${p.minStock}`}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={draft}
                      onChange={(e) => setStockDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                      className="w-16 px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm tabular-nums"
                    />
                    <Button
                      size="sm"
                      disabled={!changed || savingStock === p.id}
                      onClick={() => updateStock(p.id, Number(draft))}
                    >
                      {savingStock === p.id ? "..." : "Guardar"}
                    </Button>
                  </div>
                </div>
              );
            })}
            {lowStock.length === 0 && (
              <div className="text-sm text-zinc-500 dark:text-zinc-400 py-4 text-center">
                Sin alertas de stock
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}