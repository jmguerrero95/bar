import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useBranch } from "../lib/branch";
import { useSocketEvent } from "../lib/socket";
import api from "../lib/api";
import { idbGet, idbPut, type CachedShiftRecord } from "../lib/offline/offlineDb";
import { isNetworkError } from "../lib/offline/offlineSync";
import { Button } from "./ui/Button";
import { PageLoader } from "./ui/Skeleton";
import {
  Archive,
  BarChart3,
  BookmarkCheck,
  CalendarDays,
  LayoutDashboard,
  Package,
  Settings,
  Wallet,
} from "lucide-react";

interface Shift {
  id: string;
  cashRegisterId: string;
  status: string;
  baseCashCop: number;
}

interface RegisterSummary {
  id: string;
  name: string;
  isActive: boolean;
}

export default function ShiftGate({ children }: { children: React.ReactNode }) {
  const { user, hasFeature } = useAuth();
  const { activeBranchId, activeBranch } = useBranch();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [registers, setRegisters] = useState<RegisterSummary[]>([]);
  const [selectedRegisterId, setSelectedRegisterId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [baseCash, setBaseCash] = useState("0");
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canOpen = user?.role === "OWNER" || user?.role === "CASHIER";

  async function fetchActive(showLoading = true) {
    if (showLoading) setLoading(true);
    const branchKey = activeBranchId ?? "default";
    try {
      const res = await api.get("/shifts/active");
      const data = res.data as {
        shifts?: Shift[];
        registers?: RegisterSummary[];
      };
      const nextShifts = Array.isArray(data?.shifts) ? data.shifts : [];
      const nextRegisters = Array.isArray(data?.registers) ? data.registers : [];
      setShifts(nextShifts);
      setRegisters(nextRegisters);
      setSelectedRegisterId((prev) =>
        prev && nextRegisters.some((r) => r.id === prev)
          ? prev
          : nextRegisters[0]?.id ?? "",
      );
      await idbPut<CachedShiftRecord>("cached_shift", {
        branchId: branchKey,
        shifts: nextShifts,
        registers: nextRegisters,
        updatedAt: new Date().toISOString(),
      });
    } catch (e) {
      if (isNetworkError(e)) {
        const cached = await idbGet<CachedShiftRecord>("cached_shift", branchKey);
        if (cached) {
          setShifts(cached.shifts);
          setRegisters(cached.registers);
          setSelectedRegisterId(cached.registers[0]?.id ?? "");
          setError(null);
          return;
        }
      }
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      if (showLoading) setLoading(false);
    }
  }

  useEffect(() => {
    fetchActive();
  }, [activeBranchId]);

  useSocketEvent("shift:updated", () => fetchActive(false));
  useSocketEvent("reconnect", () => fetchActive(false));

  async function handleOpen() {
    setOpening(true);
    setError(null);
    try {
      const payload: { baseCashCop: number; cashRegisterId?: string } = {
        baseCashCop: Number(baseCash) || 0,
      };
      if (registers.length > 1 && selectedRegisterId) {
        payload.cashRegisterId = selectedRegisterId;
      } else if (registers.length === 1) {
        payload.cashRegisterId = registers[0].id;
      }
      await api.post("/shifts/open", payload);
      await fetchActive(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setOpening(false);
    }
  }

  if (loading) return <PageLoader variant="default" />;

  if (shifts.length === 0) {
    if (!canOpen) {
      return (
        <div className="p-4 text-center text-amber-600 dark:text-amber-400">
          No hay turno abierto en {activeBranch?.name ?? "esta sede"}. Contacta al cajero o administrador.
        </div>
      );
    }

    const isOwner = user?.role === "OWNER";

    if (isOwner) {
      return (
        <div className="max-w-4xl mx-auto py-4 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center">
                  <Wallet className="w-5 h-5 text-amber-500" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">Abrir Turno de Servicio</h2>
                  <p className="text-xs text-zinc-500">
                    Para tomar comandas o cobrar en {activeBranch?.name ?? "esta sede"}
                  </p>
                </div>
              </div>
              {error && <div className="text-sm text-rose-500">{error}</div>}
              {registers.length > 1 && (
                <div>
                  <label className="block text-xs text-zinc-500 mb-1.5">Caja</label>
                  <select
                    value={selectedRegisterId}
                    onChange={(e) => setSelectedRegisterId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
                  >
                    {registers.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs text-zinc-500 mb-1.5">Efectivo base (COP)</label>
                <input
                  type="number"
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
                  value={baseCash}
                  onChange={(e) => setBaseCash(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {["0", "100000", "200000", "500000"].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setBaseCash(v)}
                    className="py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 tabular-nums"
                  >
                    ${Number(v).toLocaleString("es-CO")}
                  </button>
                ))}
              </div>
              <Button onClick={handleOpen} disabled={opening} className="w-full" size="lg">
                {opening ? "Abriendo..." : "Abrir Turno"}
              </Button>
            </div>

            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-sm">
              <div>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  Modo Alistamiento / Fuera de Horario
                </span>
                <h2 className="text-lg font-semibold mt-2">Gestión sin abrir caja</h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Administra inventario, compras a proveedor, mesas y personal sin iniciar turno POS.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Link
                  to="/catalog"
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 hover:border-amber-500/60 transition flex items-start gap-3"
                >
                  <Package className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold">Menú y Compras</div>
                    <div className="text-xs text-zinc-500">Stock, precios y facturas</div>
                  </div>
                </Link>
                <Link
                  to="/settings"
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 hover:border-amber-500/60 transition flex items-start gap-3"
                >
                  <Settings className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold">Mesas, Plano y Equipo</div>
                    <div className="text-xs text-zinc-500">Zonas, pisos y PIN rápido</div>
                  </div>
                </Link>
                <Link
                  to="/dashboard"
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 hover:border-amber-500/60 transition flex items-start gap-3"
                >
                  <LayoutDashboard className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold">Resumen Gerencial</div>
                    <div className="text-xs text-zinc-500">Indicadores y alertas</div>
                  </div>
                </Link>
                <Link
                  to="/reports"
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 hover:border-amber-500/60 transition flex items-start gap-3"
                >
                  <BarChart3 className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold">Reportes y Turnos</div>
                    <div className="text-xs text-zinc-500">Exportar Excel y auditorías</div>
                  </div>
                </Link>
                {hasFeature("events") && (
                  <Link
                    to="/events"
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 hover:border-amber-500/60 transition flex items-start gap-3"
                  >
                    <CalendarDays className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold">Eventos y Artistas</div>
                      <div className="text-xs text-zinc-500">Agenda DJs, boletas y P&amp;L</div>
                    </div>
                  </Link>
                )}
                {hasFeature("reservations") && (
                  <Link
                    to="/reservations"
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 hover:border-amber-500/60 transition flex items-start gap-3"
                  >
                    <BookmarkCheck className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold">Reservas y Palcos</div>
                      <div className="text-xs text-zinc-500">Agenda previa y abonos</div>
                    </div>
                  </Link>
                )}
                {hasFeature("bottleKeep") && (
                  <Link
                    to="/bottle-keep"
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 hover:border-amber-500/60 transition flex items-start gap-3"
                  >
                    <Archive className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold">Guarda de Botellas</div>
                      <div className="text-xs text-zinc-500">Custodia VIP con código BK</div>
                    </div>
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 w-full max-w-sm space-y-4 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center">
              <Wallet className="w-5 h-5 text-amber-500" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">Abrir Turno</h2>
              <p className="text-xs text-zinc-500">
                No hay turno activo{activeBranch ? ` en ${activeBranch.name}` : ""}
              </p>
            </div>
          </div>
          {error && <div className="text-sm text-rose-500">{error}</div>}
          {registers.length > 1 && (
            <div>
              <label className="block text-xs text-zinc-500 mb-1.5">Caja</label>
              <select
                value={selectedRegisterId}
                onChange={(e) => setSelectedRegisterId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
              >
                {registers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs text-zinc-500 mb-1.5">Efectivo base (COP)</label>
            <input
              type="number"
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
              value={baseCash}
              onChange={(e) => setBaseCash(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {["0", "100000", "200000", "500000"].map((v) => (
              <button
                key={v}
                onClick={() => setBaseCash(v)}
                className="py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 tabular-nums"
              >
                ${Number(v).toLocaleString("es-CO")}
              </button>
            ))}
          </div>
          <Button onClick={handleOpen} disabled={opening} className="w-full" size="lg">
            {opening ? "Abriendo..." : "Abrir Turno"}
          </Button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
