import { useState } from "react";
import api from "../../lib/api";

export default function PaymentModal({
  order,
  onClose,
  onDone,
}: {
  order: { id: string; totalCop: number; paidCop: number };
  onClose: () => void;
  onDone: () => void;
}) {
  const remaining = order.totalCop - order.paidCop;
  const [cash, setCash] = useState(String(remaining));
  const [nequi, setNequi] = useState("0");
  const [card, setCard] = useState("0");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setLoading(true);
    setError(null);
    const payments: { method: string; amountCop: number }[] = [];
    const c = Number(cash) || 0;
    const n = Number(nequi) || 0;
    const d = Number(card) || 0;
    if (c > 0) payments.push({ method: "CASH", amountCop: c });
    if (n > 0) payments.push({ method: "NEQUI", amountCop: n });
    if (d > 0) payments.push({ method: "CARD", amountCop: d });
    if (payments.length === 0) {
      setError("Ingresa un monto");
      setLoading(false);
      return;
    }
    try {
      await api.post(`/orders/${order.id}/payments`, { payments });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  function splitEqual(n: number) {
    const part = Math.ceil(remaining / n);
    setCash(String(part));
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
      <div className="bg-slate-900 rounded-xl p-6 w-full max-w-sm space-y-3">
        <h2 className="text-lg font-bold">Cobrar</h2>
        <p className="text-sm text-slate-400">
          Restante: ${remaining.toLocaleString("es-CO")}
        </p>
        {error && <div className="text-red-400 text-sm">{error}</div>}
        <div className="grid grid-cols-3 gap-2 text-sm">
          {[2, 3, 4].map((n) => (
            <button
              key={n}
              onClick={() => splitEqual(n)}
              className="py-1 rounded bg-slate-800 hover:bg-slate-700"
            >
              ÷{n}
            </button>
          ))}
        </div>
        <div>
          <label className="block text-sm mb-1">Efectivo</label>
          <input
            type="number"
            value={cash}
            onChange={(e) => setCash(e.target.value)}
            className="w-full px-3 py-2 rounded bg-slate-800 border border-slate-700"
          />
        </div>
        <div>
          <label className="block text-sm mb-1">Nequi</label>
          <input
            type="number"
            value={nequi}
            onChange={(e) => setNequi(e.target.value)}
            className="w-full px-3 py-2 rounded bg-slate-800 border border-slate-700"
          />
        </div>
        <div>
          <label className="block text-sm mb-1">Datáfono (Tarjeta)</label>
          <input
            type="number"
            value={card}
            onChange={(e) => setCard(e.target.value)}
            className="w-full px-3 py-2 rounded bg-slate-800 border border-slate-700"
          />
        </div>
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2 rounded bg-slate-800 hover:bg-slate-700"
          >
            Cancelar
          </button>
          <button
            onClick={submit}
            disabled={loading}
            className="flex-1 py-2 rounded bg-green-600 hover:bg-green-500 disabled:opacity-50"
          >
            {loading ? "..." : "Confirmar"}
          </button>
        </div>
      </div>
    </div>
  );
}