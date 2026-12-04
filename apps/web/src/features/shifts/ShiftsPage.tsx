import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { formatCop, formatElapsed } from "../../lib/utils";
import {
  Wallet,
  EyeOff,
  ArrowDownCircle,
  ArrowUpCircle,
  History,
  CheckCircle2,
  Printer,
  Calculator,
  Clock,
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
  cashRegisterId: string;
  cashRegister?: { id: string; name: string } | null;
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

interface RegisterInfo {
  id: string;
  name: string;
  isActive: boolean;
}

interface BottleTarget {
  productId: string;
  name: string;
  categoryName: string;
}

interface ShiftBottleCountRow {
  id: string;
  productId: string;
  expectedStock: number;
  countedStock: number;
  discrepancyUnits: number;
  discrepancyCostCop: number;
  discrepancySaleCop: number;
  product: { id: string; name: string };
}

interface ShiftHistory {
  id: string;
  closedAt: string;
  baseCashCop: number;
  grossPaymentsCop?: number;
  tipsCop: number;
  cashRegister?: { id: string; name: string } | null;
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
  bottleCounts?: ShiftBottleCountRow[];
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
  const { activeBranchId } = useBranch();
  const navigate = useNavigate();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [registers, setRegisters] = useState<RegisterInfo[]>([]);
  const [selectedRegisterId, setSelectedRegisterId] = useState<string>("");
  const [openOrders, setOpenOrders] = useState<
    { id: string; type: string; orderNumber: number; tableName: string | null; totalCop: number; paidCop: number }[]
  >([]);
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
  const [hasThermalCashierPrinter, setHasThermalCashierPrinter] = useState(false);
  const [printingZ, setPrintingZ] = useState(false);
  const [bottleTargets, setBottleTargets] = useState<BottleTarget[]>([]);
  const [bottleDrafts, setBottleDrafts] = useState<Record<string, string>>({});
  const [showBillCalc, setShowBillCalc] = useState(false);
  const [billCounts, setBillCounts] = useState<Record<number, string>>({});
  const [coinsTotal, setCoinsTotal] = useState("");

  const canOpen = user?.role === "OWNER" || user?.role === "CASHIER";
  const isOwner = user?.role === "OWNER";
  const { hasFeature } = useAuth();
  const inventoryEnabled = hasFeature("inventory");

  const fetchActive = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    try {
      const res = await api.get("/shifts/active");
      const data = res.data as { shifts?: Shift[]; registers?: RegisterInfo[] };
      const nextShifts = Array.isArray(data?.shifts) ? data.shifts : [];
      const nextRegisters = Array.isArray(data?.registers) ? data.registers : [];
      setShifts(nextShifts);
      setRegisters(nextRegisters);
      setSelectedRegisterId((prev) => {
        if (prev && nextRegisters.some((r) => r.id === prev)) return prev;
        return nextShifts[0]?.cashRegisterId ?? nextRegisters[0]?.id ?? "";
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  const fetchHistory = useCallback(async () => {
    if (!isOwner) return;
    try {
      const res = await api.get("/shifts/history?limit=20");
      setHistory(res.data);
    } catch {
      /* ignore */
    }
  }, [isOwner]);

  const fetchOpenOrders = useCallback(async () => {
    try {
      const res = await api.get("/orders/open");
      setOpenOrders(res.data);
    } catch {
      /* ignore */
    }
  }, []);

  const fetchPrintersStatus = useCallback(async () => {
    try {
      const res = await api.get("/printers");
      const data = res.data as {
        agentOnline?: boolean;
        printers?: { role: string; type: string; isActive: boolean }[];
      };
      const hasPrinter = Boolean(
        data.agentOnline &&
          (data.printers ?? []).some(
            (p) => p.isActive && p.role === "CASHIER" && p.type !== "BROWSER",
          ),
      );
      setHasThermalCashierPrinter(hasPrinter);
    } catch {
      setHasThermalCashierPrinter(false);
    }
  }, []);

  const refreshAll = useCallback(() => {
    fetchActive();
    fetchOpenOrders();
    fetchHistory();
  }, [fetchActive, fetchOpenOrders, fetchHistory]);

  const fetchBottleTargets = useCallback(async () => {
    if (!inventoryEnabled) {
      setBottleTargets([]);
      return;
    }
    try {
      const res = await api.get("/shifts/bottle-targets");
      setBottleTargets((res.data ?? []) as BottleTarget[]);
    } catch {
      setBottleTargets([]);
    }
  }, [inventoryEnabled]);

  useEffect(() => {
    fetchActive(true);
    fetchHistory();
    fetchOpenOrders();
    fetchPrintersStatus();
    fetchBottleTargets();
  }, [activeBranchId, fetchActive, fetchHistory, fetchOpenOrders, fetchPrintersStatus, fetchBottleTargets]);

  useSocketEvent("order:updated", refreshAll);
  useSocketEvent("table:updated", refreshAll);
  useSocketEvent("shift:updated", refreshAll);
  useSocketEvent("printer:status", fetchPrintersStatus);
  useSocketEvent("reconnect", refreshAll);

  const activeRegisterShift = useMemo(
    () => shifts.find((s) => s.cashRegisterId === selectedRegisterId) ?? null,
    [shifts, selectedRegisterId],
  );

  const isMultiRegister = registers.length >= 2;
  const blockedByOpenOrders =
    openOrders.length > 0 && shifts.length <= 1;

  async function openShift() {
    try {
      await api.post("/shifts/open", {
        ...(selectedRegisterId ? { cashRegisterId: selectedRegisterId } : {}),
        baseCashCop: Number(baseCash) || 0,
      });
      toast.success("Turno abierto");
      fetchActive();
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
        ...(activeRegisterShift ? { cashRegisterId: activeRegisterShift.cashRegisterId } : {}),
        type: expenseType,
        amountCop: amount,
        reason: expenseReason.trim(),
      });
      toast.success("Movimiento registrado");
      setExpenseAmount("");
      setExpenseReason("");
      fetchActive();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function closeShift() {
    setShowConfirm(false);
    try {
      const bottleCounts = bottleTargets
        .filter((bt) => (bottleDrafts[bt.productId] ?? "").trim() !== "")
        .map((bt) => ({
          productId: bt.productId,
          countedStock: Math.max(0, Math.trunc(Number(bottleDrafts[bt.productId]) || 0)),
        }));

      const res = await api.post("/shifts/close", {
        ...(activeRegisterShift ? { cashRegisterId: activeRegisterShift.cashRegisterId } : {}),
        countedCashCop: Number(countedCash) || 0,
        countedNequiCop: Number(countedNequi) || 0,
        countedCardCop: Number(countedCard) || 0,
        notes,
        ...(bottleCounts.length > 0 ? { bottleCounts } : {}),
      });
      setResult(res.data);
      setCountedCash("");
      setCountedNequi("");
      setCountedCard("");
      setNotes("");
      setBottleDrafts({});
      toast.success("Turno cerrado");
      fetchActive();
      fetchHistory();
      fetchOpenOrders();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function printZReport(shiftId: string) {
    setPrintingZ(true);
    try {
      await api.post(`/printing/z-report/${shiftId}`);
      toast.success("Reporte Z enviado a impresora térmica");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo imprimir");
    } finally {
      setPrintingZ(false);
    }
  }

  if (loading) return <PageLoader variant="list" />;

  const declaredTotal = (Number(countedCash) || 0) + (Number(countedNequi) || 0) + (Number(countedCard) || 0);
  const detailTotalRecaudado = detailShift
    ? detailShift.grossPaymentsCop != null
      ? detailShift.grossPaymentsCop
      : Math.max(
          0,
          (detailShift.expectedCashCop ?? 0) -
            detailShift.baseCashCop +
            (detailShift.expectedNequiCop ?? 0) +
            (detailShift.expectedCardCop ?? 0),
        )
    : 0;
  const detailNetSales = Math.max(0, detailTotalRecaudado - (detailShift?.tipsCop ?? 0));

  const openShiftCard = !canOpen ? (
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
          <h2 className="text-lg font-semibold">
            Abrir Turno {isMultiRegister && registers.find((r) => r.id === selectedRegisterId)?.name ? `· ${registers.find((r) => r.id === selectedRegisterId)?.name}` : "de Caja"}
          </h2>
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

  const movements = activeRegisterShift?.cashMovements ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight font-display">Turno de Caja</h1>
        {isMultiRegister && (
          <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl">
            {registers.map((reg) => {
              const isOpen = shifts.some((s) => s.cashRegisterId === reg.id);
              const selected = selectedRegisterId === reg.id;
              return (
                <button
                  key={reg.id}
                  type="button"
                  onClick={() => setSelectedRegisterId(reg.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition min-h-9 ${
                    selected
                      ? "bg-white dark:bg-zinc-700 shadow text-slate-900 dark:text-white"
                      : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${isOpen ? "bg-emerald-500" : "bg-zinc-400"}`}
                  />
                  {reg.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Banner / sin turno */}
      {!activeRegisterShift ? (
        openShiftCard
      ) : (
        <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Turno abierto
            </span>
            {isMultiRegister && activeRegisterShift.cashRegister && (
              <Badge tone="neutral">{activeRegisterShift.cashRegister.name}</Badge>
            )}
            <div className="text-sm flex items-center flex-wrap gap-1.5">
              <span>
                <span className="text-zinc-500 dark:text-zinc-400">Abierto por </span>
                <span className="font-medium">{activeRegisterShift.openedBy?.name ?? "—"}</span>
                <span className="text-zinc-500 dark:text-zinc-400"> · {formatElapsed(activeRegisterShift.openedAt)}</span>
              </span>
              {Date.now() - new Date(activeRegisterShift.openedAt).getTime() > 18 * 3600_000 && (
                <Badge tone="warning">
                  <Clock className="w-3 h-3" />
                  Turno abierto &gt; 18h
                </Badge>
              )}
            </div>
          </div>
          <div className="text-sm">
            <span className="text-zinc-500 dark:text-zinc-400">Base inicial: </span>
            <span className="font-bold tabular-nums">{formatCop(activeRegisterShift.baseCashCop)}</span>
          </div>
        </Card>
      )}

      {result && (
        <Card className="p-4 border-emerald-500/30 bg-emerald-500/5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold">
              <CheckCircle2 className="w-5 h-5" />
              Turno cerrado correctamente
            </div>
            {isOwner && hasThermalCashierPrinter && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => printZReport(result.id)}
                disabled={printingZ}
              >
                <Printer className="w-4 h-4" />
                {printingZ ? "Enviando..." : "Imprimir Cierre Z"}
              </Button>
            )}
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
                <span
                  className={`tabular-nums ${
                    (result.discrepancyCashCop ?? 0) < 0
                      ? "text-rose-500"
                      : (result.discrepancyCashCop ?? 0) > 0
                        ? "text-amber-500"
                        : "text-emerald-500"
                  }`}
                >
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

      {activeRegisterShift && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: petty cash */}
          <Card className="lg:col-span-6 p-4 space-y-4">
            <h3 className="font-semibold">Caja Menor (Salidas y Entradas)</h3>
            <div className="flex gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl">
              <button
                onClick={() => setExpenseType("EXPENSE")}
                className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${
                  expenseType === "EXPENSE" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"
                }`}
              >
                Gasto
              </button>
              <button
                onClick={() => setExpenseType("INCOME")}
                className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${
                  expenseType === "INCOME" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"
                }`}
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
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 text-sm py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {m.type === "EXPENSE" ? (
                        <ArrowDownCircle className="w-4 h-4 text-rose-500 shrink-0" />
                      ) : (
                        <ArrowUpCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium truncate">{m.reason}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {m.user?.name ?? "—"} ·{" "}
                          {new Date(m.createdAt).toLocaleTimeString("es-CO", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: "America/Bogota",
                          })}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`font-bold tabular-nums ${
                        m.type === "EXPENSE" ? "text-rose-500" : "text-emerald-500"
                      }`}
                    >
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
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs text-zinc-500 dark:text-zinc-400">
                  Efectivo contado en caja
                </label>
                <button
                  type="button"
                  onClick={() => setShowBillCalc((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  {showBillCalc ? "Ocultar calculadora" : "Calculadora de billetes COP"}
                </button>
              </div>
              <input
                type="number"
                inputMode="numeric"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
              />
              {showBillCalc && (
                <div className="mt-2 p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {[100000, 50000, 20000, 10000, 5000, 2000].map((denom) => (
                      <label key={denom} className="text-xs flex items-center justify-between gap-1.5 bg-white dark:bg-zinc-800 rounded-lg px-2 py-1.5 border border-slate-200 dark:border-zinc-700">
                        <span className="font-medium tabular-nums">{formatCop(denom)}</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          placeholder="0"
                          value={billCounts[denom] ?? ""}
                          onChange={(e) => {
                            const nextBills = { ...billCounts, [denom]: e.target.value };
                            setBillCounts(nextBills);
                            const billsSum = [100000, 50000, 20000, 10000, 5000, 2000].reduce(
                              (acc, d) => acc + d * Math.max(0, Math.trunc(Number(nextBills[d]) || 0)),
                              0,
                            );
                            const coinsSum = Math.max(0, Math.trunc(Number(coinsTotal) || 0));
                            setCountedCash(String(billsSum + coinsSum));
                          }}
                          className="w-12 text-right bg-transparent outline-none tabular-nums font-bold"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs pt-1">
                    <span className="text-zinc-500">Monedas / sencillo (COP)</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      placeholder="0"
                      value={coinsTotal}
                      onChange={(e) => {
                        setCoinsTotal(e.target.value);
                        const billsSum = [100000, 50000, 20000, 10000, 5000, 2000].reduce(
                          (acc, d) => acc + d * Math.max(0, Math.trunc(Number(billCounts[d]) || 0)),
                          0,
                        );
                        const coinsSum = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                        setCountedCash(String(billsSum + coinsSum));
                      }}
                      className="w-28 px-2 py-1 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-right tabular-nums"
                    />
                  </div>
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                Total recibido en Nequi
              </label>
              <input
                type="number"
                inputMode="numeric"
                value={countedNequi}
                onChange={(e) => setCountedNequi(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                Total recibido en Datáfono
              </label>
              <input
                type="number"
                inputMode="numeric"
                value={countedCard}
                onChange={(e) => setCountedCard(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                Observaciones / Notas
              </label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
              />
            </div>

            {inventoryEnabled && bottleTargets.length === 0 && isOwner && (
              <div className="rounded-xl p-3 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                Tip antifraude: activa <strong>Conteo ciego de botellas</strong> en tus licores dentro de <button type="button" onClick={() => navigate("/catalog")} className="text-amber-600 dark:text-amber-400 font-medium underline">Menú e Inventario</button> para auditar stock físico al cerrar turno.
              </div>
            )}

            {inventoryEnabled && bottleTargets.length > 0 && (
              <div className="rounded-xl p-3 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2">
                <div className="text-xs font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wide">
                  Conteo Ciego de Botellas Clave
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Cuenta las botellas físicas cerradas en barra (el esperado permanece oculto).
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {bottleTargets.map((bt) => (
                    <div
                      key={bt.productId}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate font-medium">{bt.name}</span>
                      <input
                        type="number"
                        min={0}
                        placeholder="0"
                        value={bottleDrafts[bt.productId] ?? ""}
                        onChange={(e) =>
                          setBottleDrafts((prev) => ({
                            ...prev,
                            [bt.productId]: e.target.value,
                          }))
                        }
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 outline-none text-xs tabular-nums text-right"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex justify-between text-sm border-t border-slate-200 dark:border-slate-800 pt-3">
              <span className="text-zinc-500 dark:text-zinc-400">Total declarado</span>
              <span className="font-bold tabular-nums">{formatCop(declaredTotal)}</span>
            </div>
            {blockedByOpenOrders && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                  Hay {openOrders.length} comanda(s) abierta(s). Resuélvelas antes de cerrar el último turno:
                </div>
                <div className="space-y-1">
                  {openOrders.map((o) => (
                    <button
                      key={o.id}
                      onClick={() => navigate(`/orders/${o.id}`)}
                      className="w-full flex items-center justify-between text-sm py-1.5 px-2 rounded-lg hover:bg-amber-500/10 transition"
                    >
                      <span>
                        {o.type === "QUICK_BAR" ? `Barra Rápida #${o.orderNumber}` : (o.tableName ?? "Mesa")} ·{" "}
                        {formatCop(Math.max(o.totalCop - o.paidCop, 0))}
                      </span>
                      <span className="text-amber-600 dark:text-amber-400">→</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <Button
              variant="danger"
              onClick={() => setShowConfirm(true)}
              className="w-full"
              size="lg"
              disabled={blockedByOpenOrders}
            >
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
                  {isMultiRegister && (
                    <th className="text-left py-2 px-2 whitespace-nowrap">Caja</th>
                  )}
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
                  const exp =
                    (h.expectedCashCop ?? 0) +
                    (h.expectedNequiCop ?? 0) +
                    (h.expectedCardCop ?? 0);
                  const cnt =
                    (h.countedCashCop ?? 0) +
                    (h.countedNequiCop ?? 0) +
                    (h.countedCardCop ?? 0);
                  const diff =
                    (h.discrepancyCashCop ?? 0) +
                    (h.discrepancyNequiCop ?? 0) +
                    (h.discrepancyCardCop ?? 0);
                  return (
                    <tr key={h.id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-2 pr-2 text-xs tabular-nums whitespace-nowrap">
                        {new Date(h.closedAt).toLocaleString("es-CO", {
                          timeZone: "America/Bogota",
                        })}
                      </td>
                      {isMultiRegister && (
                        <td className="py-2 px-2 text-xs whitespace-nowrap">
                          {h.cashRegister?.name ?? "Caja Principal"}
                        </td>
                      )}
                      <td className="py-2 px-2 text-xs whitespace-nowrap">
                        {h.closedBy?.name ?? "—"}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                        {formatCop(exp)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                        {formatCop(cnt)}
                      </td>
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
      <Modal
        open={showConfirm}
        onClose={() => setShowConfirm(false)}
        title="Confirmar cierre de turno"
        closeOnBackdrop={false}
        closeOnEscape={false}
      >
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
      <Modal
        open={!!detailShift}
        onClose={() => setDetailShift(null)}
        title="Detalle del turno"
      >
        {detailShift && (
          <div className="space-y-3">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              {detailShift.cashRegister?.name ? `${detailShift.cashRegister.name} · ` : ""}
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
                {
                  label: "Efectivo",
                  exp: detailShift.expectedCashCop,
                  cnt: detailShift.countedCashCop,
                  diff: detailShift.discrepancyCashCop,
                },
                {
                  label: "Nequi",
                  exp: detailShift.expectedNequiCop,
                  cnt: detailShift.countedNequiCop,
                  diff: detailShift.discrepancyNequiCop,
                },
                {
                  label: "Datáfono",
                  exp: detailShift.expectedCardCop,
                  cnt: detailShift.countedCardCop,
                  diff: detailShift.discrepancyCardCop,
                },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between text-sm border-b border-slate-100 dark:border-slate-800 py-1.5"
                >
                  <span className="font-medium">{row.label}</span>
                  <div className="flex gap-4 tabular-nums text-xs">
                    <span>Esp: {formatCop(row.exp ?? 0)}</span>
                    <span>Cont: {formatCop(row.cnt ?? 0)}</span>
                    <span
                      className={
                        (row.diff ?? 0) < 0
                          ? "text-rose-500"
                          : (row.diff ?? 0) > 0
                            ? "text-amber-500"
                            : "text-emerald-500"
                      }
                    >
                      {(row.diff ?? 0) > 0 ? "+" : ""}
                      {formatCop(row.diff ?? 0)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {detailShift.notes && (
              <div className="text-xs text-zinc-500 dark:text-zinc-400">
                Notas: {detailShift.notes}
              </div>
            )}
            {detailShift.bottleCounts && detailShift.bottleCounts.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  Cuadre de Botellas Clave
                </div>
                <div className="space-y-1.5">
                  {detailShift.bottleCounts.map((bc) => (
                    <div
                      key={bc.id}
                      className="flex items-center justify-between text-xs border-b border-slate-100 dark:border-zinc-800 pb-1 last:border-0"
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{bc.product.name}</div>
                        <div className="text-[11px] text-zinc-500 tabular-nums">
                          Esp: {bc.expectedStock} · Cont: {bc.countedStock}
                        </div>
                      </div>
                      <div className="text-right tabular-nums shrink-0">
                        <div
                          className={
                            bc.discrepancyUnits < 0
                              ? "text-rose-500 font-bold"
                              : bc.discrepancyUnits > 0
                                ? "text-amber-500 font-semibold"
                                : "text-emerald-500 font-semibold"
                          }
                        >
                          {bc.discrepancyUnits > 0 ? "+" : ""}
                          {bc.discrepancyUnits} bot.
                        </div>
                        {bc.discrepancyUnits < 0 && (
                          <div className="text-[10px] text-rose-500">
                            Costo: {formatCop(Math.abs(bc.discrepancyCostCop))} · Venta:{" "}
                            {formatCop(Math.abs(bc.discrepancySaleCop))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-2">
              {hasThermalCashierPrinter && (
                <Button
                  variant="primary"
                  onClick={() => printZReport(detailShift.id)}
                  disabled={printingZ}
                  className="flex-1"
                >
                  <Printer className="w-4 h-4" />
                  {printingZ ? "Enviando..." : "Imprimir Cierre Z"}
                </Button>
              )}
              <Button variant="secondary" onClick={() => setDetailShift(null)} className="flex-1">
                Cerrar
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
