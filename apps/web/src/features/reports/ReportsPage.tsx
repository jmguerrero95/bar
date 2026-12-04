import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  Printer,
  DollarSign,
  TrendingUp,
  Receipt,
  ShieldAlert,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import api from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { formatCop } from "../../lib/utils";
import { USER_ROLE_LABELS } from "../../lib/labels";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { PageLoader } from "../../components/ui/Skeleton";
import { PurchasesTab } from "./components/PurchasesTab";
import { PromotersReportTab } from "./components/PromotersReportTab";

type Preset = "today" | "yesterday" | "7d" | "month" | "lastMonth" | "custom";
type ReportSubTab = "products" | "staff" | "tips" | "purchases" | "promoters";
type ExportDataset = "sales" | "shifts" | "staff" | "voids" | "promoters";

interface OverviewResponse {
  range: { from: string; to: string };
  kpis: {
    netSalesCop: number;
    cogsCop?: number;
    grossProfitCop?: number;
    grossMarginPct?: number;
    grossCollectedCop: number;
    tipsCop: number;
    discountsCop: number;
    expensesCop: number;
    voidsCount: number;
    voidsTotalCop: number;
    ordersCount: number;
    avgTicketCop: number;
  };
  dailySeries: {
    date: string;
    grossCollectedCop: number;
    tipsCop: number;
    netSalesCop: number;
  }[];
  byMethod: Record<string, number>;
  byCategory: { categoryName: string; quantity: number; totalCop: number }[];
  topProducts: {
    productName: string;
    categoryName: string;
    quantity: number;
    totalCop: number;
    costCop?: number;
    marginPct?: number;
  }[];
}

interface StaffRow {
  userId: string;
  name: string;
  role: string;
  ordersCount: number;
  netSalesCop: number;
  tipsCop: number;
  voidsRequestedCount: number;
  voidsAmountCop: number;
  avgTicketCop: number;
  voidRatePct: number;
}

interface RegisterOption {
  id: string;
  name: string;
}

function bogotaDateStr(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(d);
}

function computePresetRange(preset: Preset): { from: string; to: string } {
  const today = bogotaDateStr(new Date());
  const [y, m, day] = today.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, day, 12, 0, 0));

  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const prev = new Date(base.getTime() - 86400000);
    const s = prev.toISOString().slice(0, 10);
    return { from: s, to: s };
  }
  if (preset === "7d") {
    const start = new Date(base.getTime() - 6 * 86400000);
    return { from: start.toISOString().slice(0, 10), to: today };
  }
  if (preset === "month") {
    const first = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
    return { from: first, to: today };
  }
  if (preset === "lastMonth") {
    const firstCur = new Date(Date.UTC(y, m - 1, 1, 12, 0, 0));
    const lastPrev = new Date(firstCur.getTime() - 86400000);
    const firstPrev = new Date(
      Date.UTC(lastPrev.getUTCFullYear(), lastPrev.getUTCMonth(), 1, 12, 0, 0),
    );
    return {
      from: firstPrev.toISOString().slice(0, 10),
      to: lastPrev.toISOString().slice(0, 10),
    };
  }
  return { from: today, to: today };
}

const METHOD_LABELS: Record<string, string> = {
  CASH: "Efectivo",
  NEQUI: "Nequi",
  CARD: "Datáfono",
  OTHER: "Covers / Abonos",
};

const DATASET_OPTIONS: { value: ExportDataset; label: string }[] = [
  { value: "sales", label: "Ventas diarias" },
  { value: "shifts", label: "Turnos cerrados" },
  { value: "staff", label: "Equipo y propinas" },
  { value: "promoters", label: "Liquidación RRPP" },
  { value: "voids", label: "Anulaciones" },
];

export default function ReportsPage() {
  const { user, hasFeature } = useAuth();
  const inventoryEnabled = hasFeature("inventory");
  const nightclubEnabled = hasFeature("nightclub");
  const { branches, activeBranchId, activeBranch, isMultiBranch } = useBranch();
  const initialRange = useMemo(() => computePresetRange("7d"), []);
  const [preset, setPreset] = useState<Preset>("7d");
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [branchFilter, setBranchFilter] = useState<string>(() => activeBranchId ?? "ALL");
  const [registerFilter, setRegisterFilter] = useState<string>("");
  const [registers, setRegisters] = useState<RegisterOption[]>([]);
  const [subTab, setSubTab] = useState<ReportSubTab>("products");
  const [exportDataset, setExportDataset] = useState<ExportDataset>("sales");
  const [downloading, setDownloading] = useState<"xlsx" | "csv" | null>(null);
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [staff, setStaff] = useState<StaffRow[]>([]);

  useEffect(() => {
    setBranchFilter((prev) =>
      prev === "ALL" ? prev : activeBranchId ?? branches[0]?.id ?? "",
    );
  }, [activeBranchId, branches]);

  useEffect(() => {
    if (!branchFilter || branchFilter === "ALL") {
      setRegisters([]);
      setRegisterFilter("");
      return;
    }
    api
      .get("/registers", { headers: { "X-Branch-Id": branchFilter } })
      .then((res) => {
        const list = (res.data ?? []) as RegisterOption[];
        setRegisters(list);
        setRegisterFilter("");
      })
      .catch(() => setRegisters([]));
  }, [branchFilter]);

  function applyPreset(next: Preset) {
    setPreset(next);
    if (next !== "custom") {
      const r = computePresetRange(next);
      setFrom(r.from);
      setTo(r.to);
    }
  }

  const queryParams = useMemo(() => {
    const params = new URLSearchParams({ from, to });
    if (isMultiBranch && user?.allBranches && branchFilter) {
      params.set("branchId", branchFilter);
    } else if (activeBranchId) {
      params.set("branchId", activeBranchId);
    }
    if (registerFilter && branchFilter !== "ALL") {
      params.set("cashRegisterId", registerFilter);
    }
    return params.toString();
  }, [from, to, isMultiBranch, user?.allBranches, branchFilter, activeBranchId, registerFilter]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, stRes] = await Promise.all([
        api.get(`/reports/overview?${queryParams}`),
        api.get(`/reports/staff?${queryParams}`),
      ]);
      setOverview(ovRes.data as OverviewResponse);
      setStaff(stRes.data as StaffRow[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron cargar los reportes");
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  async function handleExport(format: "xlsx" | "csv") {
    setDownloading(format);
    try {
      const res = await api.get(
        `/reports/export?format=${format}&dataset=${exportDataset}&${queryParams}`,
        { responseType: "blob" },
      );
      const blob = new Blob([res.data], {
        type:
          format === "xlsx"
            ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            : "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `reporte-${exportDataset}-${from}-${to}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(`Archivo ${format.toUpperCase()} descargado`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al exportar");
    } finally {
      setDownloading(null);
    }
  }

  function printExecutiveReport() {
    delete document.body.dataset.printMode;
    window.print();
  }

  if (loading && !overview) {
    return <PageLoader variant="list" />;
  }

  const kpis = overview?.kpis;
  const methodEntries = Object.entries(overview?.byMethod ?? {});
  const methodSum = methodEntries.reduce((s, [, v]) => s + v, 0);
  const scopeBranchLabel =
    branchFilter === "ALL"
      ? "Todas las sedes"
      : branches.find((b) => b.id === branchFilter)?.name ??
        activeBranch?.name ??
        "Sede Principal";
  const scopeRegisterLabel = registerFilter
    ? registers.find((r) => r.id === registerFilter)?.name
    : null;

  return (
    <div className="space-y-5 printable-report">
      {/* Executive print-only header */}
      <div className="print-only border-b-2 border-slate-900 pb-3 mb-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xl font-bold font-display">
              {user?.tenantName ?? "NightFlow POS"} · Reporte Ejecutivo
            </div>
            <div className="text-xs text-slate-600 mt-0.5">
              {scopeBranchLabel}
              {scopeRegisterLabel ? ` · ${scopeRegisterLabel}` : ""} · Periodo: {from} al {to}
            </div>
          </div>
          <div className="text-right text-xs text-slate-600">
            <div>Generado por: {user?.name ?? "Dueño"}</div>
            <div>
              {new Intl.DateTimeFormat("es-CO", {
                timeZone: "America/Bogota",
                dateStyle: "short",
                timeStyle: "short",
              }).format(new Date())}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-amber-500" />
            Reportes e Historial
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Consulta ventas históricas, desempeño del equipo y exporta en Excel, CSV o PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Conjunto de datos a exportar"
            value={exportDataset}
            onChange={(e) => setExportDataset(e.target.value as ExportDataset)}
            className="w-full sm:w-auto px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs outline-none min-h-10"
          >
            {DATASET_OPTIONS.filter(
              (opt) => opt.value !== "promoters" || nightclubEnabled,
            ).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleExport("csv")}
            disabled={downloading !== null}
          >
            <Download className="w-4 h-4" />
            {downloading === "csv" ? "Generando..." : "CSV"}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => handleExport("xlsx")}
            disabled={downloading !== null}
          >
            <FileSpreadsheet className="w-4 h-4" />
            {downloading === "xlsx" ? "Generando..." : "Excel (.xlsx)"}
          </Button>
          <Button variant="outline" size="sm" onClick={printExecutiveReport}>
            <Printer className="w-4 h-4" />
            Imprimir / PDF
          </Button>
        </div>
      </div>

      {/* Filtros */}
      <Card className="p-3 space-y-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["today", "Hoy"],
              ["yesterday", "Ayer"],
              ["7d", "7 días"],
              ["month", "Este mes"],
              ["lastMonth", "Mes pasado"],
              ["custom", "Personalizado"],
            ] as [Preset, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => applyPreset(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition min-h-9 ${
                preset === key
                  ? "bg-amber-500 text-slate-950 border-amber-500 font-semibold"
                  : "bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Desde
            </label>
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setPreset("custom");
                setFrom(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Hasta
            </label>
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setPreset("custom");
                setTo(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          {isMultiBranch && user?.allBranches && (
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Sede
              </label>
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="ALL">Todas las sedes</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.city})
                  </option>
                ))}
              </select>
            </div>
          )}
          {registers.length >= 2 && branchFilter !== "ALL" && (
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Caja
              </label>
              <select
                value={registerFilter}
                onChange={(e) => setRegisterFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="">Todas las cajas</option>
                {registers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </Card>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 print-card">
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            <DollarSign className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Ventas Netas</span>
          </div>
          <div className="text-lg sm:text-2xl font-bold tabular-nums truncate">
            {formatCop(kpis?.netSalesCop ?? 0)}
          </div>
          <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Recaudo bruto: {formatCop(kpis?.grossCollectedCop ?? 0)}
          </div>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            <TrendingUp className="w-4 h-4 text-amber-500 shrink-0" />
            <span>Propinas</span>
          </div>
          <div className="text-lg sm:text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400 truncate">
            {formatCop(kpis?.tipsCop ?? 0)}
          </div>
          <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Descuentos: {formatCop(kpis?.discountsCop ?? 0)}
          </div>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            <Receipt className="w-4 h-4 text-sky-500 shrink-0" />
            <span>Ticket Promedio</span>
          </div>
          <div className="text-lg sm:text-2xl font-bold tabular-nums truncate">
            {formatCop(kpis?.avgTicketCop ?? 0)}
          </div>
          <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {kpis?.ordersCount ?? 0} comandas pagadas
          </div>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
            <span>Anulaciones / Gastos</span>
          </div>
          <div className="text-lg sm:text-2xl font-bold tabular-nums truncate">
            {formatCop(kpis?.voidsTotalCop ?? 0)}
          </div>
          <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {kpis?.voidsCount ?? 0} anul. · Gastos: {formatCop(kpis?.expensesCop ?? 0)}
          </div>
        </Card>
      </div>

      {/* Rentabilidad Real (COGS & Utilidad Bruta) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 print-card">
        <Card className="p-3 sm:p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            Costo de Inventario Vendido (COGS)
          </div>
          <div className="text-lg sm:text-xl font-bold tabular-nums">
            {formatCop(kpis?.cogsCop ?? 0)}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            Basado en costo promedio ponderado histórico
          </div>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            Utilidad Bruta Real
          </div>
          <div className="text-lg sm:text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatCop(kpis?.grossProfitCop ?? 0)}
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            Ventas Netas menos costo de mercancía
          </div>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            Margen Bruto Real
          </div>
          <div className="text-lg sm:text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {kpis?.grossMarginPct ?? 0}%
          </div>
          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
            Rentabilidad porcentual sobre ventas netas
          </div>
        </Card>
      </div>

      {/* Serie diaria + Métodos + Categorías */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 print-card">
        <Card className="lg:col-span-7 p-4 no-print">
          <h3 className="font-semibold mb-3">Ventas y Propinas por Día</h3>
          {overview && overview.dailySeries.length > 0 ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={overview.dailySeries}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => `$${Math.round(Number(v) / 1000)}k`}
                />
                <Tooltip
                  formatter={(v, name) => [
                    formatCop(Number(v)),
                    name === "netSalesCop" ? "Ventas Netas" : "Propinas",
                  ]}
                  contentStyle={{
                    backgroundColor: "var(--tooltip-bg, #fff)",
                    border: "1px solid var(--tooltip-border, #e2e8f0)",
                    color: "var(--tooltip-text, #0f172a)",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="netSalesCop" name="netSalesCop" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="tipsCop" name="tipsCop" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Sin ventas registradas en este periodo.
            </div>
          )}
        </Card>

        <div className="lg:col-span-5 space-y-4">
          <Card className="p-4">
            <h3 className="font-semibold mb-3">Recaudo por Método</h3>
            <div className="space-y-2.5">
              {methodEntries.map(([method, amount]) => {
                const pct = methodSum > 0 ? Math.round((amount / methodSum) * 100) : 0;
                return (
                  <div key={method}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-medium">{METHOD_LABELS[method] ?? method}</span>
                      <span className="tabular-nums font-semibold">
                        {formatCop(amount)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div className="h-full bg-amber-500 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="font-semibold mb-3">Por Categoría</h3>
            <div className="space-y-2 max-h-44 overflow-auto">
              {(overview?.byCategory ?? []).map((cat) => (
                <div
                  key={cat.categoryName}
                  className="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800 last:border-0"
                >
                  <span className="font-medium truncate pr-2">
                    {cat.categoryName} ({cat.quantity})
                  </span>
                  <span className="font-semibold tabular-nums">{formatCop(cat.totalCop)}</span>
                </div>
              ))}
              {(overview?.byCategory.length ?? 0) === 0 && (
                <div className="text-xs text-zinc-500 dark:text-zinc-400 text-center py-3">
                  Sin movimientos por categoría
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Tabs detalle interactivos (pantalla) */}
      <Card className="p-4 space-y-4 no-print">
        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl w-fit">
          {(
            [
              ["products", "Top Productos", true],
              ["staff", "Desempeño del Equipo", true],
              ["tips", "Propinas", true],
              ["purchases", "Compras y Proveedores", inventoryEnabled],
              ["promoters", "Liquidación RRPP", nightclubEnabled],
            ] as [ReportSubTab, string, boolean][]
          )
            .filter(([, , visible]) => visible)
            .map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSubTab(id);
                if (id === "promoters") setExportDataset("promoters");
                else if (id === "staff") setExportDataset("staff");
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                subTab === id
                  ? "bg-white dark:bg-zinc-700 shadow text-slate-900 dark:text-white"
                  : "text-zinc-500 dark:text-zinc-400"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab === "products" && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400 border-b border-slate-200 dark:border-slate-800">
                  <th className="text-left py-2 pr-2">#</th>
                  <th className="text-left py-2 px-2">Producto</th>
                  <th className="text-left py-2 px-2">Categoría</th>
                  <th className="text-right py-2 px-2">Unidades</th>
                  <th className="text-right py-2 px-2">Costo</th>
                  <th className="text-right py-2 px-2">Margen</th>
                  <th className="text-right py-2 pl-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {(overview?.topProducts ?? []).map((p, idx) => (
                  <tr key={`${p.productName}-${idx}`} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-2 pr-2 text-xs text-zinc-400 font-bold">{idx + 1}</td>
                    <td className="py-2 px-2 font-medium">{p.productName}</td>
                    <td className="py-2 px-2">
                      <Badge tone="neutral">{p.categoryName}</Badge>
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums">{p.quantity}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-zinc-500">
                      {formatCop(p.costCop ?? 0)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums">
                      <Badge tone={(p.marginPct ?? 0) >= 40 ? "success" : "neutral"}>
                        {p.marginPct ?? 0}%
                      </Badge>
                    </td>
                    <td className="py-2 pl-2 text-right font-bold tabular-nums">{formatCop(p.totalCop)}</td>
                  </tr>
                ))}
                {(overview?.topProducts.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-zinc-500 dark:text-zinc-400 text-xs">
                      Sin ventas en el periodo seleccionado
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === "staff" && (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400 border-b border-slate-200 dark:border-slate-800">
                    <th className="text-left py-2 pr-2">Integrante</th>
                    <th className="text-left py-2 px-2">Rol</th>
                    <th className="text-right py-2 px-2">Comandas</th>
                    <th className="text-right py-2 px-2">Ventas Netas</th>
                    <th className="text-right py-2 px-2">Ticket Prom.</th>
                    <th className="text-right py-2 px-2">Anulaciones</th>
                    <th className="text-right py-2 pl-2">% Anul.</th>
                  </tr>
                </thead>
                <tbody>
                  {staff.map((s) => (
                    <tr key={s.userId} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-2 pr-2 font-medium flex items-center gap-2">
                        <Users className="w-3.5 h-3.5 text-zinc-400" />
                        {s.name}
                      </td>
                      <td className="py-2 px-2">
                        <Badge tone="neutral">{USER_ROLE_LABELS[s.role] ?? s.role}</Badge>
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">{s.ordersCount}</td>
                      <td className="py-2 px-2 text-right font-semibold tabular-nums">{formatCop(s.netSalesCop)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatCop(s.avgTicketCop)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {s.voidsRequestedCount} ({formatCop(s.voidsAmountCop)})
                      </td>
                      <td className="py-2 pl-2 text-right">
                        <Badge tone={s.voidRatePct > 5 ? "danger" : "neutral"}>{s.voidRatePct}%</Badge>
                      </td>
                    </tr>
                  ))}
                  {staff.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-zinc-500 dark:text-zinc-400 text-xs">
                        Sin actividad de equipo en el periodo seleccionado
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="md:hidden space-y-2">
              {staff.map((s) => (
                <div
                  key={s.userId}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm">{s.name}</span>
                    <Badge tone="neutral">{USER_ROLE_LABELS[s.role] ?? s.role}</Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-xs text-zinc-600 dark:text-zinc-300">
                    <div>Comandas: <strong className="tabular-nums">{s.ordersCount}</strong></div>
                    <div>Ventas: <strong className="tabular-nums">{formatCop(s.netSalesCop)}</strong></div>
                    <div>Ticket prom.: <strong className="tabular-nums">{formatCop(s.avgTicketCop)}</strong></div>
                    <div>Anulaciones: <strong className="tabular-nums">{s.voidsRequestedCount} ({s.voidRatePct}%)</strong></div>
                  </div>
                </div>
              ))}
              {staff.length === 0 && (
                <div className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Sin actividad de equipo en el periodo seleccionado
                </div>
              )}
            </div>
          </>
        )}

        {subTab === "tips" && (
          <div className="space-y-3">
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 flex items-center justify-between">
              <span className="text-sm font-medium">Total propinas del periodo</span>
              <span className="text-lg font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {formatCop(kpis?.tipsCop ?? 0)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400 border-b border-slate-200 dark:border-slate-800">
                    <th className="text-left py-2 pr-2">Integrante</th>
                    <th className="text-right py-2 px-2">Comandas</th>
                    <th className="text-right py-2 pl-2">Propinas recaudadas</th>
                  </tr>
                </thead>
                <tbody>
                  {staff
                    .filter((s) => s.tipsCop > 0 || s.ordersCount > 0)
                    .map((s) => (
                      <tr key={s.userId} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="py-2 pr-2 font-medium">{s.name}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{s.ordersCount}</td>
                        <td className="py-2 pl-2 text-right font-bold tabular-nums text-amber-600 dark:text-amber-400">
                          {formatCop(s.tipsCop)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {subTab === "purchases" && <PurchasesTab branchId={branchFilter} />}

        {subTab === "promoters" && <PromotersReportTab queryParams={queryParams} />}
      </Card>

      {/* Consolidado completo para impresión / PDF */}
      <div className="print-only space-y-5 mt-4">
        <div className="print-card border border-slate-300 rounded-lg p-3">
          <h3 className="font-semibold text-sm mb-2">Ventas Diarias</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-300 uppercase">
                <th className="text-left py-1.5">Fecha</th>
                <th className="text-right py-1.5">Ventas Netas</th>
                <th className="text-right py-1.5">Propinas</th>
                <th className="text-right py-1.5">Total Recaudado</th>
              </tr>
            </thead>
            <tbody>
              {(overview?.dailySeries ?? []).map((d) => (
                <tr key={d.date} className="border-t border-slate-200">
                  <td className="py-1.5 tabular-nums">{d.date}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatCop(d.netSalesCop)}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatCop(d.tipsCop)}</td>
                  <td className="py-1.5 text-right font-semibold tabular-nums">{formatCop(d.grossCollectedCop)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="print-card border border-slate-300 rounded-lg p-3">
          <h3 className="font-semibold text-sm mb-2">Top Productos</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-300 uppercase">
                <th className="text-left py-1.5">#</th>
                <th className="text-left py-1.5">Producto</th>
                <th className="text-left py-1.5">Categoría</th>
                <th className="text-right py-1.5">Unidades</th>
                <th className="text-right py-1.5">Total</th>
              </tr>
            </thead>
            <tbody>
              {(overview?.topProducts ?? []).map((p, idx) => (
                <tr key={`print-${p.productName}-${idx}`} className="border-t border-slate-200">
                  <td className="py-1.5">{idx + 1}</td>
                  <td className="py-1.5 font-medium">{p.productName}</td>
                  <td className="py-1.5">{p.categoryName}</td>
                  <td className="py-1.5 text-right tabular-nums">{p.quantity}</td>
                  <td className="py-1.5 text-right font-semibold tabular-nums">{formatCop(p.totalCop)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="print-card border border-slate-300 rounded-lg p-3">
          <h3 className="font-semibold text-sm mb-2">Desempeño del Equipo y Propinas</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-300 uppercase">
                <th className="text-left py-1.5">Integrante</th>
                <th className="text-left py-1.5">Rol</th>
                <th className="text-right py-1.5">Comandas</th>
                <th className="text-right py-1.5">Ventas Netas</th>
                <th className="text-right py-1.5">Propinas</th>
                <th className="text-right py-1.5">% Anul.</th>
              </tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={`print-${s.userId}`} className="border-t border-slate-200">
                  <td className="py-1.5 font-medium">{s.name}</td>
                  <td className="py-1.5">{USER_ROLE_LABELS[s.role] ?? s.role}</td>
                  <td className="py-1.5 text-right tabular-nums">{s.ordersCount}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatCop(s.netSalesCop)}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatCop(s.tipsCop)}</td>
                  <td className="py-1.5 text-right tabular-nums">{s.voidRatePct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
