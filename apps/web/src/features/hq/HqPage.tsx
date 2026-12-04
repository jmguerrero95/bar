import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Globe2,
  Building2,
  ArrowRight,
  AlertTriangle,
  DollarSign,
  TrendingUp,
  UtensilsCrossed,
  ArrowUpDown,
} from "lucide-react";
import { toast } from "sonner";
import api from "../../lib/api";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { formatCop } from "../../lib/utils";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { PageLoader } from "../../components/ui/Skeleton";

type HqPreset = "today" | "yesterday" | "7d" | "month";
type SortField = "netSalesCop" | "openTabsCop" | "voidRatePct" | "name";

interface HqBranchRow {
  branchId: string;
  name: string;
  code: string;
  city: string;
  netSalesCop: number;
  openTabsCop: number;
  tipsCop: number;
  discountsCop: number;
  ordersCount: number;
  avgTicketCop: number;
  voidsCount: number;
  voidsTotalCop: number;
  voidRatePct: number;
  discrepancyCop: number;
  occupiedTables: number;
  totalTables: number;
  openShiftsCount: number;
}

interface HqAlert {
  id: string;
  type: "VOID_CREATED" | "SHIFT_SHORTAGE" | "BOTTLE_SHORTAGE";
  branchId: string;
  branchName: string;
  title: string;
  detail: string;
  amountCop: number;
  createdAt: string;
}

interface HqOverview {
  range: { from: string; to: string };
  cities: string[];
  kpis: {
    totalNetSalesCop: number;
    totalOpenTabsCop: number;
    totalTipsCop: number;
    activeBranchesCount: number;
    openShiftsCount: number;
    totalOccupiedTables: number;
    totalTables: number;
  };
  branches: HqBranchRow[];
  alerts: HqAlert[];
}

function bogotaDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(d);
}

function presetDates(preset: HqPreset): { from: string; to: string } {
  const today = bogotaDate(new Date());
  const [y, m, day] = today.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, day, 12, 0, 0));

  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const d = new Date(utc.getTime() - 86400000).toISOString().slice(0, 10);
    return { from: d, to: d };
  }
  if (preset === "7d") {
    const start = new Date(utc.getTime() - 6 * 86400000).toISOString().slice(0, 10);
    return { from: start, to: today };
  }
  return { from: `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`, to: today };
}

export default function HqPage() {
  const navigate = useNavigate();
  const { setActiveBranchId, branches: accessibleBranches } = useBranch();
  const [preset, setPreset] = useState<HqPreset>("today");
  const [city, setCity] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<SortField>("netSalesCop");
  const [sortDesc, setSortDesc] = useState(true);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<HqOverview | null>(null);

  const range = useMemo(() => presetDates(preset), [preset]);

  const loadHq = useCallback(async () => {
    try {
      const params = new URLSearchParams({ from: range.from, to: range.to });
      if (city !== "ALL") params.set("city", city);
      const res = await api.get(`/hq/overview?${params.toString()}`);
      setData(res.data as HqOverview);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cargar la vista nacional");
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, city]);

  useEffect(() => {
    void loadHq();
  }, [loadHq]);

  useSocketEvent("hq:alert", (payload) => {
    const p = payload as {
      type?: "VOID_CREATED" | "SHIFT_SHORTAGE" | "BOTTLE_SHORTAGE";
      branchId?: string;
      reason?: string;
      amountCop?: number;
      discrepancyCop?: number;
      createdAt?: string;
    } | null;
    if (!p?.type || !p.branchId) return;
    const branchName =
      accessibleBranches.find((b) => b.id === p.branchId)?.name ?? "Sede";
    const title =
      p.type === "BOTTLE_SHORTAGE"
        ? "Faltante de botellas en inventario"
        : p.type === "SHIFT_SHORTAGE"
          ? "Faltante en cierre de caja"
          : "Anulación registrada";
    const alert: HqAlert = {
      id: `live-${Date.now()}`,
      type: p.type,
      branchId: p.branchId,
      branchName,
      title,
      detail: p.reason ?? "Alerta en vivo",
      amountCop: Math.abs(p.amountCop ?? p.discrepancyCop ?? 0),
      createdAt: p.createdAt ?? new Date().toISOString(),
    };
    setData((prev) =>
      prev ? { ...prev, alerts: [alert, ...prev.alerts].slice(0, 30) } : prev,
    );
    toast.warning(`${branchName}: ${alert.title}`);
  });

  function toggleSort(field: SortField) {
    if (sortBy === field) {
      setSortDesc((v) => !v);
    } else {
      setSortBy(field);
      setSortDesc(field !== "name");
    }
  }

  const sortedBranches = useMemo(() => {
    const list = [...(data?.branches ?? [])];
    list.sort((a, b) => {
      const cmp =
        sortBy === "name"
          ? a.name.localeCompare(b.name)
          : a[sortBy] - b[sortBy];
      return sortDesc ? -cmp : cmp;
    });
    return list;
  }, [data?.branches, sortBy, sortDesc]);

  function enterBranch(branchId: string) {
    setActiveBranchId(branchId);
    navigate("/dashboard");
  }

  if (loading && !data) {
    return <PageLoader variant="list" />;
  }

  const kpis = data?.kpis;

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display flex items-center gap-2">
            <Globe2 className="w-6 h-6 text-amber-500" />
            Consola Nacional (HQ)
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Consolidado operativo y financiero de todas tus sedes activas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl">
            {(
              [
                ["today", "Hoy"],
                ["yesterday", "Ayer"],
                ["7d", "7 días"],
                ["month", "Este mes"],
              ] as [HqPreset, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPreset(k)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  preset === k
                    ? "bg-white dark:bg-zinc-700 shadow font-semibold"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filtrar por ciudad"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs outline-none min-h-10"
          >
            <option value="ALL">Todas las ciudades</option>
            {(data?.cities ?? []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* National KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            <DollarSign className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Ventas Netas Nacionales</span>
          </div>
          <div className="text-lg sm:text-2xl font-bold tabular-nums truncate">
            {formatCop(kpis?.totalNetSalesCop ?? 0)}
          </div>
          <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {kpis?.activeBranchesCount ?? 0} sedes · {kpis?.openShiftsCount ?? 0} turnos abiertos
          </div>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            <TrendingUp className="w-4 h-4 text-amber-500 shrink-0" />
            <span>Propinas Consolidadas</span>
          </div>
          <div className="text-lg sm:text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400 truncate">
            {formatCop(kpis?.totalTipsCop ?? 0)}
          </div>
          <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Del {range.from} al {range.to}
          </div>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            <UtensilsCrossed className="w-4 h-4 text-sky-500 shrink-0" />
            <span>Mesas y Consumo Abierto</span>
          </div>
          <div className="text-lg sm:text-2xl font-bold tabular-nums truncate">
            {formatCop(kpis?.totalOpenTabsCop ?? 0)}
          </div>
          <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {kpis?.totalOccupiedTables ?? 0} / {kpis?.totalTables ?? 0} mesas ocupadas
          </div>
        </Card>
        <Card className="p-3 sm:p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>Alertas del Periodo</span>
          </div>
          <div className="text-lg sm:text-2xl font-bold tabular-nums">{data?.alerts.length ?? 0}</div>
          <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Anulaciones y descuadres
          </div>
        </Card>
      </div>

      {/* Ranking de sedes */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold flex items-center gap-2">
            <Building2 className="w-4 h-4 text-amber-500" />
            Comparativa por Sede
          </h2>
        </div>

        {/* Desktop */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400 border-b border-slate-200 dark:border-slate-800">
                <th className="text-left py-2 pr-2">
                  <button type="button" onClick={() => toggleSort("name")} className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white">
                    Sede <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-left py-2 px-2">Ciudad</th>
                <th className="text-center py-2 px-2">Estado</th>
                <th className="text-right py-2 px-2">
                  <button type="button" onClick={() => toggleSort("netSalesCop")} className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white">
                    Ventas Netas <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-right py-2 px-2">
                  <button type="button" onClick={() => toggleSort("openTabsCop")} className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white">
                    Por Cobrar <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-right py-2 px-2">
                  <button type="button" onClick={() => toggleSort("voidRatePct")} className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white">
                    % Anul. <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="text-right py-2 pl-2"></th>
              </tr>
            </thead>
            <tbody>
              {sortedBranches.map((b) => (
                <tr key={b.branchId} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-3 pr-2">
                    <div className="font-semibold">{b.name}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      {b.occupiedTables}/{b.totalTables} mesas · {b.ordersCount} comandas
                    </div>
                  </td>
                  <td className="py-3 px-2 text-xs text-zinc-500 dark:text-zinc-400">{b.city}</td>
                  <td className="py-3 px-2 text-center">
                    <Badge tone={b.openShiftsCount > 0 ? "success" : "neutral"}>
                      {b.openShiftsCount > 0 ? `${b.openShiftsCount} caja(s) abierta(s)` : "Cerrada"}
                    </Badge>
                  </td>
                  <td className="py-3 px-2 text-right font-bold tabular-nums">
                    {formatCop(b.netSalesCop)}
                  </td>
                  <td className="py-3 px-2 text-right tabular-nums">{formatCop(b.openTabsCop)}</td>
                  <td className="py-3 px-2 text-right">
                    <Badge tone={b.voidRatePct > 5 ? "danger" : "neutral"}>{b.voidRatePct}%</Badge>
                  </td>
                  <td className="py-3 pl-2 text-right">
                    <Button variant="secondary" size="sm" onClick={() => enterBranch(b.branchId)}>
                      Entrar a sede
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="md:hidden space-y-3">
          {sortedBranches.map((b) => (
            <div key={b.branchId} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{b.name}</div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">{b.city}</div>
                </div>
                <Badge tone={b.openShiftsCount > 0 ? "success" : "neutral"}>
                  {b.openShiftsCount > 0 ? "Abierta" : "Cerrada"}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Ventas: </span>
                  <strong className="tabular-nums">{formatCop(b.netSalesCop)}</strong>
                </div>
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Abierto: </span>
                  <strong className="tabular-nums">{formatCop(b.openTabsCop)}</strong>
                </div>
              </div>
              <Button variant="secondary" size="sm" className="w-full" onClick={() => enterBranch(b.branchId)}>
                Entrar a sede
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </Card>

      {/* Live alerts feed */}
      <Card className="p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-500" />
          Feed de Alertas Multi-Sede
        </h2>
        <div className="space-y-2 max-h-80 overflow-auto">
          {(data?.alerts ?? []).length === 0 ? (
            <div className="text-xs text-zinc-500 dark:text-zinc-400 text-center py-6">
              Sin alertas de anulaciones ni faltantes en este periodo.
            </div>
          ) : (
            data?.alerts.map((al) => (
              <div
                key={al.id}
                className="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-slate-800"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge tone={al.type === "SHIFT_SHORTAGE" ? "danger" : "warning"}>
                      {al.branchName}
                    </Badge>
                    <span className="font-medium text-sm">{al.title}</span>
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">{al.detail}</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    {new Date(al.createdAt).toLocaleString("es-CO", { timeZone: "America/Bogota" })}
                  </div>
                </div>
                <div className="font-bold tabular-nums text-rose-600 dark:text-rose-400 shrink-0">
                  {formatCop(al.amountCop)}
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
