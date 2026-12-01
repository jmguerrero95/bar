import { useEffect, useState } from "react";
import { useAuth } from "../../lib/auth";
import api from "../../lib/api";
import { toast } from "sonner";

export default function ShiftsPage() {
  const { user } = useAuth();
  interface Shift {
    id: string;
    status: string;
    baseCashCop: number;
  }
  interface ShiftHistory {
    id: string;
    closedAt: string;
    expectedCashCop: number | null;
    expectedNequiCop: number | null;
    expectedCardCop: number | null;
    countedCashCop: number | null;
    countedNequiCop: number | null;
    countedCardCop: number | null;
    discrepancyCashCop: number | null;
    discrepancyNequiCop: number | null;
    discrepancyCardCop: number | null;
  }
  interface CloseResult {
    id: string;
    status: string;
    closedAt: string | null;
  }
  const [shift, setShift] = useState<Shift | null>(null);
  const [baseCash, setBaseCash] = useState("0");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseReason, setExpenseReason] = useState("");
  const [expenseType, setExpenseType] = useState("EXPENSE");
  const [countedCash, setCountedCash] = useState("");
  const [countedNequi, setCountedNequi] = useState("");
  const [countedCard, setCountedCard] = useState("");
  const [notes, setNotes] = useState("");
  const [result, setResult] = useState<CloseResult | null>(null);
  const [history, setHistory] = useState<ShiftHistory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const canOpen = user?.role === "OWNER" || user?.role === "CASHIER";
  const isOwner = user?.role === "OWNER";

  async function fetchShift() {
    setLoading(true);
    try {
      const res = await api.get("/shifts/current");
      setShift(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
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

  useEffect(() => {
    fetchShift();
    fetchHistory();
  }, []);

  async function openShift() {
    try {
      await api.post("/shifts/open", { baseCashCop: Number(baseCash) || 0 });
      fetchShift();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function addMovement() {
    try {
      await api.post("/shifts/movements", {
        type: expenseType,
        amountCop: Number(expenseAmount) || 0,
        reason: expenseReason,
      });
      setExpenseAmount("");
      setExpenseReason("");
      toast.success("Registrado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function closeShift() {
    try {
      const res = await api.post("/shifts/close", {
        countedCashCop: Number(countedCash) || 0,
        countedNequiCop: Number(countedNequi) || 0,
        countedCardCop: Number(countedCard) || 0,
        notes,
      });
      setResult(res.data);
      fetchShift();
      fetchHistory();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  if (loading) return <div className="p-4">Cargando...</div>;

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <h1 className="text-xl font-bold">Turno de Caja</h1>
      {error && <div className="text-red-400 text-sm">{error}</div>}

      {!shift ? (
        canOpen ? (
          <div className="bg-zinc-900 rounded-xl p-4 space-y-3">
            <h2 className="font-semibold">Abrir Turno</h2>
            <input
              type="number"
              value={baseCash}
              onChange={(e) => setBaseCash(e.target.value)}
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
              placeholder="Efectivo base"
            />
            <button
              onClick={openShift}
              className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 min-h-12"
            >
              Abrir Turno
            </button>
          </div>
        ) : (
          <p className="text-amber-400">No hay turno abierto.</p>
        )
      ) : (
        <>
          <div className="bg-zinc-900 rounded-xl p-4">
            <div className="text-sm text-zinc-400">Turno abierto</div>
            <div className="font-mono text-xs">{shift.id}</div>
            <div>Base: ${shift.baseCashCop?.toLocaleString("es-CO")}</div>
          </div>

          {/* Petty cash */}
          <div className="bg-zinc-900 rounded-xl p-4 space-y-3">
            <h2 className="font-semibold">Salidas / Entradas de Caja</h2>
            <div className="flex gap-2">
              <button
                onClick={() => setExpenseType("EXPENSE")}
                className={`flex-1 py-1 rounded ${expenseType === "EXPENSE" ? "bg-red-600" : "bg-zinc-800"}`}
              >
                Gasto
              </button>
              <button
                onClick={() => setExpenseType("INCOME")}
                className={`flex-1 py-1 rounded ${expenseType === "INCOME" ? "bg-green-600" : "bg-zinc-800"}`}
              >
                Ingreso
              </button>
            </div>
            <input
              type="number"
              value={expenseAmount}
              onChange={(e) => setExpenseAmount(e.target.value)}
              placeholder="Monto"
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
            />
            <input
              value={expenseReason}
              onChange={(e) => setExpenseReason(e.target.value)}
              placeholder="Motivo"
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
            />
            <button
              onClick={addMovement}
              className="w-full py-2 rounded bg-zinc-800 hover:bg-zinc-700 min-h-12"
            >
              Registrar
            </button>
          </div>

          {/* Blind close */}
          <div className="bg-zinc-900 rounded-xl p-4 space-y-3">
            <h2 className="font-semibold">Cierre de Caja Ciega</h2>
            <p className="text-xs text-zinc-400">
              Ingresa solo los totales contados. No verás los esperados.
            </p>
            <input
              type="number"
              value={countedCash}
              onChange={(e) => setCountedCash(e.target.value)}
              placeholder="Contado Efectivo"
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
            />
            <input
              type="number"
              value={countedNequi}
              onChange={(e) => setCountedNequi(e.target.value)}
              placeholder="Contado Nequi"
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
            />
            <input
              type="number"
              value={countedCard}
              onChange={(e) => setCountedCard(e.target.value)}
              placeholder="Contado Tarjeta"
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
            />
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notas"
              className="w-full px-3 py-2 rounded bg-zinc-800 border border-zinc-700"
            />
            <button
              onClick={closeShift}
              className="w-full py-2 rounded bg-red-600 hover:bg-red-500 min-h-12"
            >
              Cerrar Turno
            </button>
            {result && (
              <div className="text-sm text-zinc-300 mt-2">
                Turno cerrado: {result.status}
              </div>
            )}
          </div>
        </>
      )}

      {/* History (owner) */}
      {isOwner && history.length > 0 && (
        <div className="bg-zinc-900 rounded-xl p-4">
          <h2 className="font-semibold mb-2">Historial de Turnos</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-zinc-400">
                  <th className="text-left py-1">Cerrado</th>
                  <th className="text-right py-1">Esperado</th>
                  <th className="text-right py-1">Contado</th>
                  <th className="text-right py-1">Dif</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => {
                  const diff = (h.discrepancyCashCop ?? 0) + (h.discrepancyNequiCop ?? 0) + (h.discrepancyCardCop ?? 0);
                  return (
                    <tr key={h.id} className="border-t border-zinc-800">
                      <td className="py-1">{new Date(h.closedAt).toLocaleString()}</td>
                      <td className="text-right">
                        ${((h.expectedCashCop ?? 0) + (h.expectedNequiCop ?? 0) + (h.expectedCardCop ?? 0)).toLocaleString("es-CO")}
                      </td>
                      <td className="text-right">
                        ${((h.countedCashCop ?? 0) + (h.countedNequiCop ?? 0) + (h.countedCardCop ?? 0)).toLocaleString("es-CO")}
                      </td>
                      <td className={`text-right ${diff < 0 ? "text-red-400" : diff > 0 ? "text-green-400" : ""}`}>
                        {diff > 0 ? "+" : ""}
                        ${diff.toLocaleString("es-CO")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}