import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useSocketEvent } from "../../lib/socket";
import { formatCop, formatElapsed } from "../../lib/utils";
import {
  Wallet,
  EyeOff,
  ArrowDownCircle,
  ArrowUpCircle,
  History,
  CheckCircle2,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Modal } from "../../components/ui/Modal";
import { PageLoader } from "../../components/ui/Skeleton";
import api from "../../lib/api";
import { toast } from "sonner";

interface Shift {
  id: string;
  status: string;
  baseCashCop: number;
  openedAt: string;
  openedBy?: { id: string; name: string } | null;
  cashMovements?: {
    id: string;
    type: "EXPENSE" | "INCOME";
    amountCop: number;
    reason: string;
    createdAt: string;
    user?: { name: string } | null;
  }[];
}

interface ShiftHistory {
  id: string;
  closedAt: string;
  baseCashCop: number;
  tipsCop: number;
  openedBy?: { id: string; name: string } | null;
  closedBy?: { id: string; name: string } | null;
  expectedCashCop: number | null;
  expectedNequiCop: number | null;
  expectedCardCop: number | null;
  countedCashCop: number | null;
  countedNequiCop: number | null;
  countedCardCop: number | null;
  discrepancyCashCop: number | null;
  discrepancyNequiCop: number | null;
  discrepancyCardCop: number | null;
  notes: string | null;
}

interface CloseResult {
  id: string;
  status: string;
  closedAt: string | null;
  expectedCashCop?: number | null;
  expectedNequiCop?: number | null;
  expectedCardCop?: number | null;
  countedCashCop?: number | null;
  countedNequiCop?: number | null;
  countedCardCop?: number | null;
  discrepancyCashCop?: number | null;
  discrepancyNequiCop?: number | null;
  discrepancyCardCop?: number | null;
}

const QUICK_EXPENSES = ["Hielo", "Insumos barra", "Domicilio / Transporte", "Sencillo / Cambio"];

export default function ShiftsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [shift, setShift] = useState<Shift | null>(null);
  const [openOrders, setOpenOrders] = useState<{ id: string; type: string; orderNumber: number; tableName: string | null; totalCop: number; paidCop: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [baseCash, setBaseCash] = useState("0");
  const [expenseType, setExpenseType] = useState<"EXPENSE" | "INCOME">("EXPENSE");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseReason, setExpenseReason] = useState("");
  const [countedCash, setCountedCash] = useState("");
  const [countedNequi, setCountedNequi] = useState("");
  const [countedCard, setCountedCard] = useState("");
  const [notes, setNotes] = useState("");
  const [result, setResult] = useState<CloseResult | null>(null);
  const [history, setHistory] = useState<ShiftHistory[]>([]);
  const [showConfirm, setShowConfirm] = useState(false);
  const [detailShift, setDetailShift] = useState<ShiftHistory | null>(null);

  const canOpen = user?.role === "OWNER" || user?.role === "CASHIER";
  const isOwner = user?.role === "OWNER";

  async function fetchShift(showLoading = false) {
    if (showLoading) setLoading(true);
    try {
      const res = await api.get("/shifts/current");
      setShift(res.data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      if (showLoading) setLoading(false);
    }
  }

  async function fetchHistory() {
    if (!isOwner) return;
    try {
      const res = await api.get("/shifts/history?limit=20");
      setHistory(res.data);
    } catch {
      /* ignore */
    }
  }

  async function fetchOpenOrders() {
    try {
      const res = await api.get("/orders/open");
      setOpenOrders(res.data);
    } catch {
      /* ignore */
    }
  }

  function refreshAll() {
    fetchShift();
    fetchOpenOrders();
    fetchHistory();
  }

  useEffect(() => {
    fetchShift(true);
    fetchHistory();
    fetchOpenOrders();
  }, []);

  useSocketEvent("order:updated", refreshAll);
  useSocketEvent("table:updated", refreshAll);
  useSocketEvent("shift:updated", refreshAll);
  useSocketEvent("reconnect", refreshAll);

  async function openShift() {
    try {
      await api.post("/shifts/open", { baseCashCop: Number(baseCash) || 0 });
      toast.success("Turno abierto");
      fetchShift();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function addMovement() {
    const amount = Number(expenseAmount);
    if (!Number.isFinite(amount) || amount <= 0 || expenseReason.trim().length === 0) {
      toast.error("Ingresa un monto mayor a 0 y un motivo");
      return;
    }
    try {
      await api.post("/shifts/movements", {
        type: expenseType,
        amountCop: amount,
        reason: expenseReason.trim(),
      });
      toast.success("Movimiento registrado");
      setExpenseAmount("");
      setExpenseReason("");
      fetchShift();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function closeShift() {
    setShowConfirm(false);
    try {
      const res = await api.post("/shifts/close", {
        countedCashCop: Number(countedCash) || 0,
        countedNequiCop: Number(countedNequi) || 0,
        countedCardCop: Number(countedCard) || 0,
        notes,
      });
      setResult(res.data);
      toast.success("Turno cerrado");
      fetchShift();
      fetchHistory();
      fetchOpenOrders();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  if (loading) return <PageLoader variant="list" />;

  const declaredTotal = (Number(countedCash) || 0) + (Number(countedNequi) || 0) + (Number(countedCard) || 0);
  const detailTotalRecaudado = detailShift
    ? Math.max(
        0,
        (detailShift.expectedCashCop ?? 0) -
          detailShift.baseCashCop +
          (detailShift.expectedNequiCop ?? 0) +
          (detailShift.expectedCardCop ?? 0),
      )
    : 0;
  const detailNetSales = Math.max(0, detailTotalRecaudado - (detailShift?.tipsCop ?? 0));

  const shiftContent = !canOpen ? (
    <Card className="max-w-lg mx-auto p-8 text-center space-y-3">
      <Wallet className="w-10 h-10 mx-auto text-zinc-400" />
      <div className="font-semibold">No hay turno abierto</div>
      <div className="text-sm text-zinc-500 dark:text-zinc-400">
        Contacta al cajero o administrador para abrir un turno.
      </div>
    </Card>
  ) : (
    <Card className="max-w-lg mx-auto p-8 space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center">
          <Wallet className="w-5 h-5 text-amber-500" />
        </div>
        <div>
          <h2 className="text-lg font-semibold">Abrir Turno de Caja</h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Ingresa el efectivo base</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {["0", "100000", "200000", "500000"].map((v) => (
          <button
            key={v}
            onClick={() => setBaseCash(v)}
            className="px-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700"
          >
            ${Number(v).toLocaleString("es-CO")}
          </button>
        ))}
      </div>
      <input
        type="number"
        value={baseCash}
        onChange={(e) => setBaseCash(e.target.value)}
        className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
        placeholder="Efectivo base"
      />
      <Button onClick={openShift} className="w-full" size="lg">
        Abrir Turno de Caja
      </Button>
    </Card>
  );

  const movements = shift?.cashMovements ?? [];

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold tracking-tight font-display">Turno de Caja</h1>

      {/* Banner / sin turno */}
      {!shift ? (
        shiftContent
      ) : (
        <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Turno abierto
            </span>
            <div className="text-sm">
              <span className="text-zinc-500 dark:text-zinc-400">Abierto por </span>
              <span className="font-medium">{shift.openedBy?.name ?? "—"}</span>
              <span className="text-zinc-500 dark:text-zinc-400"> · {formatElapsed(shift.openedAt)}</span>
            </div>
          </div>
          <div className="text-sm">
            <span className="text-zinc-500 dark:text-zinc-400">Base inicial: </span>
            <span className="font-bold tabular-nums">{formatCop(shift.baseCashCop)}</span>
          </div>
        </Card>
      )}

      {result && (
        <Card className="p-4 border-emerald-500/30 bg-emerald-500/5">
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold">
            <CheckCircle2 className="w-5 h-5" />
            Turno cerrado correctamente
          </div>
          {isOwner && result.expectedCashCop != null && (
            <div className="mt-2 text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">Esperado (efectivo)</span>
                <span className="tabular-nums">{formatCop(result.expectedCashCop ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">Contado (efectivo)</span>
                <span className="tabular-nums">{formatCop(result.countedCashCop ?? 0)}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Diferencia</span>
                <span className={`tabular-nums ${(result.discrepancyCashCop ?? 0) < 0 ? "text-rose-500" : (result.discrepancyCashCop ?? 0) > 0 ? "text-amber-500" : "text-emerald-500"}`}>
                  {(result.discrepancyCashCop ?? 0) > 0 ? "+" : ""}
                  {formatCop(result.discrepancyCashCop ?? 0)}
                </span>
              </div>
            </div>
          )}
          {!isOwner && (
            <div className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              El cuadre fue enviado al reporte del administrador.
            </div>
          )}
        </Card>
      )}

      {shift && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: petty cash */}
        <Card className="lg:col-span-6 p-4 space-y-4">
          <h3 className="font-semibold">Caja Menor (Salidas y Entradas)</h3>
          <div className="flex gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl">
            <button
              onClick={() => setExpenseType("EXPENSE")}
              className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${expenseType === "EXPENSE" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"}`}
            >
              Gasto
            </button>
            <button
              onClick={() => setExpenseType("INCOME")}
              className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${expenseType === "INCOME" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"}`}
            >
              Ingreso
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {QUICK_EXPENSES.map((q) => (
              <button
                key={q}
                onClick={() => setExpenseReason(q)}
                className={`px-2.5 py-1 rounded-lg text-xs border transition ${
                  expenseReason === q
                    ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-600"
                }`}
              >
                {q}
              </button>
            ))}
          </div>
          <input
            type="number"
            value={expenseAmount}
            onChange={(e) => setExpenseAmount(e.target.value)}
            placeholder="Monto"
            className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
          />
          <input
            value={expenseReason}
            onChange={(e) => setExpenseReason(e.target.value)}
            placeholder="Motivo"
            className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
          />
          <Button onClick={addMovement} className="w-full" size="lg">
            Registrar movimiento
          </Button>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
            <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide mb-2">
              Movimientos del turno
            </div>
            <div className="space-y-2 max-h-64 overflow-auto">
              {movements.length === 0 && (
                <div className="text-sm text-zinc-500 dark:text-zinc-400 py-4 text-center">
                  Sin movimientos registrados
                </div>
              )}
              {movements.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 text-sm py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <div className="flex items-center gap-2 min-w-0">
                    {m.type === "EXPENSE" ? (
                      <ArrowDownCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    ) : (
                      <ArrowUpCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium truncate">{m.reason}</div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {m.user?.name ?? "—"} · {new Date(m.createdAt).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" })}
                      </div>
                    </div>
                  </div>
                  <div className={`font-bold tabular-nums ${m.type === "EXPENSE" ? "text-rose-500" : "text-emerald-500"}`}>
                    {m.type === "EXPENSE" ? "-" : "+"}
                    {formatCop(m.amountCop)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* Right: blind close */}
        <Card className="lg:col-span-6 p-4 space-y-4">
          <h3 className="font-semibold">Cierre de Caja Ciega</h3>
          <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-500/5 border border-amber-500/20">
            <EyeOff className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
            <div className="text-xs text-zinc-600 dark:text-zinc-300">
              Modo Caja Ciega activo: ingresa únicamente el dinero contado físicamente y en apps. Los totales esperados permanecen ocultos hasta cerrar el turno.
            </div>
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Efectivo contado en caja</label>
            <input
              type="number"
              value={countedCash}
              onChange={(e) => setCountedCash(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Total recibido en Nequi</label>
            <input
              type="number"
              value={countedNequi}
              onChange={(e) => setCountedNequi(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Total recibido en Datáfono</label>
            <input
              type="number"
              value={countedCard}
              onChange={(e) => setCountedCard(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Observaciones / Notas</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
            />
          </div>
          <div className="flex justify-between text-sm border-t border-slate-200 dark:border-slate-800 pt-3">
            <span className="text-zinc-500 dark:text-zinc-400">Total declarado</span>
            <span className="font-bold tabular-nums">{formatCop(declaredTotal)}</span>
          </div>
          {openOrders.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
              <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                Hay {openOrders.length} comanda(s) abierta(s). Resuélvelas antes de cerrar:
              </div>
              <div className="space-y-1">
                {openOrders.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => navigate(`/orders/${o.id}`)}
                    className="w-full flex items-center justify-between text-sm py-1.5 px-2 rounded-lg hover:bg-amber-500/10 transition"
                  >
                    <span>
                      {o.type === "QUICK_BAR" ? `Barra Rápida #${o.orderNumber}` : (o.tableName ?? "Mesa")} · {formatCop(Math.max(o.totalCop - o.paidCop, 0))}
                    </span>
                    <span className="text-amber-600 dark:text-amber-400">→</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <Button variant="danger" onClick={() => setShowConfirm(true)} className="w-full" size="lg" disabled={openOrders.length > 0}>
            Cerrar Turno
          </Button>
        </Card>
      </div>
      )}

      {/* History (owner) */}
      {isOwner && history.length > 0 && (
        <Card className="p-4">
          <h3 className="font-semibold mb-3 flex items-center gap-2">
            <History className="w-4 h-4" />
            Historial y Auditoría de Turnos
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-zinc-500 dark:text-zinc-400 text-xs uppercase">
                  <th className="text-left py-2 pr-2 whitespace-nowrap">Cierre</th>
                  <th className="text-left py-2 px-2 whitespace-nowrap">Responsable</th>
                  <th className="text-right py-2 px-2 whitespace-nowrap">Esperado</th>
                  <th className="text-right py-2 px-2 whitespace-nowrap">Contado</th>
                  <th className="text-right py-2 px-2 whitespace-nowrap">Propinas</th>
                  <th className="text-right py-2 px-2 whitespace-nowrap">Cuadre</th>
                  <th className="text-right py-2 pl-2 whitespace-nowrap"></th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => {
                  const exp = (h.expectedCashCop ?? 0) + (h.expectedNequiCop ?? 0) + (h.expectedCardCop ?? 0);
                  const cnt = (h.countedCashCop ?? 0) + (h.countedNequiCop ?? 0) + (h.countedCardCop ?? 0);
                  const diff = (h.discrepancyCashCop ?? 0) + (h.discrepancyNequiCop ?? 0) + (h.discrepancyCardCop ?? 0);
                  return (
                    <tr key={h.id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-2 pr-2 text-xs tabular-nums whitespace-nowrap">
                        {new Date(h.closedAt).toLocaleString("es-CO", { timeZone: "America/Bogota" })}
                      </td>
                      <td className="py-2 px-2 text-xs whitespace-nowrap">
                        {h.closedBy?.name ?? "—"}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">{formatCop(exp)}</td>
                      <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">{formatCop(cnt)}</td>
                      <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap text-amber-600 dark:text-amber-400">
                        {formatCop(h.tipsCop ?? 0)}
                      </td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">
                        {diff === 0 ? (
                          <Badge tone="success">Cuadrado</Badge>
                        ) : diff < 0 ? (
                          <Badge tone="danger">Faltante {formatCop(Math.abs(diff))}</Badge>
                        ) : (
                          <Badge tone="warning">Sobrante {formatCop(diff)}</Badge>
                        )}
                      </td>
                      <td className="py-2 pl-2 text-right whitespace-nowrap">
                        <button
                          onClick={() => setDetailShift(h)}
                          className="text-xs text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
                        >
                          Ver detalle
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Confirm close modal */}
      <Modal open={showConfirm} onClose={() => setShowConfirm(false)} title="Confirmar cierre de turno">
        <div className="space-y-3">
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            Esta acción cierra el turno y registra la auditoría definitiva.
          </p>
          <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 space-y-1 text-sm border border-slate-200 dark:border-slate-800">
            <div className="flex justify-between">
              <span>Efectivo</span>
              <span className="tabular-nums">{formatCop(Number(countedCash) || 0)}</span>
            </div>
            <div className="flex justify-between">
              <span>Nequi</span>
              <span className="tabular-nums">{formatCop(Number(countedNequi) || 0)}</span>
            </div>
            <div className="flex justify-between">
              <span>Datáfono</span>
              <span className="tabular-nums">{formatCop(Number(countedCard) || 0)}</span>
            </div>
            <div className="flex justify-between font-bold border-t border-slate-200 dark:border-slate-800 pt-1">
              <span>Total declarado</span>
              <span className="tabular-nums">{formatCop(declaredTotal)}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setShowConfirm(false)} className="flex-1">
              Revisar
            </Button>
            <Button variant="danger" onClick={closeShift} className="flex-1">
              Confirmar cierre
            </Button>
          </div>
        </div>
      </Modal>

      {/* Detail modal */}
      <Modal open={!!detailShift} onClose={() => setDetailShift(null)} title="Detalle del turno">
        {detailShift && (
          <div className="space-y-3">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              Abrió: {detailShift.openedBy?.name ?? "—"} · Cerró: {detailShift.closedBy?.name ?? "—"}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="rounded-xl bg-amber-500/5 border border-amber-500/20 px-3 py-2">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Propinas voluntarias del turno
                </div>
                <div className="font-bold tabular-nums text-amber-600 dark:text-amber-400">
                  {formatCop(detailShift.tipsCop ?? 0)}
                </div>
                <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                  A repartir entre el equipo
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-slate-800 px-3 py-2">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Total recaudado (sin base)
                </div>
                <div className="font-bold tabular-nums">{formatCop(detailTotalRecaudado)}</div>
                <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                  Incluye ventas y propinas
                </div>
              </div>
              <div className="rounded-xl bg-emerald-500/5 border border-emerald-500/20 px-3 py-2">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Venta neta estimada
                </div>
                <div className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatCop(detailNetSales)}
                </div>
                <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                  Ventas sin propinas
                </div>
              </div>
            </div>
            <div className="space-y-2">
              {[
                { label: "Efectivo", exp: detailShift.expectedCashCop, cnt: detailShift.countedCashCop, diff: detailShift.discrepancyCashCop },
                { label: "Nequi", exp: detailShift.expectedNequiCop, cnt: detailShift.countedNequiCop, diff: detailShift.discrepancyNequiCop },
                { label: "Datáfono", exp: detailShift.expectedCardCop, cnt: detailShift.countedCardCop, diff: detailShift.discrepancyCardCop },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between text-sm border-b border-slate-100 dark:border-slate-800 py-1.5">
                  <span className="font-medium">{row.label}</span>
                  <div className="flex gap-4 tabular-nums text-xs">
                    <span>Esp: {formatCop(row.exp ?? 0)}</span>
                    <span>Cont: {formatCop(row.cnt ?? 0)}</span>
                    <span className={(row.diff ?? 0) < 0 ? "text-rose-500" : (row.diff ?? 0) > 0 ? "text-amber-500" : "text-emerald-500"}>
                      {(row.diff ?? 0) > 0 ? "+" : ""}
                      {formatCop(row.diff ?? 0)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {detailShift.notes && (
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Notas: {detailShift.notes}</div>
            )}
            <Button variant="secondary" onClick={() => setDetailShift(null)} className="w-full">
              Cerrar
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}