import { useEffect, useState } from "react";
import api from "../../lib/api";

export default function MergeTableModal({
  orderId,
  onClose,
  onDone,
}: {
  orderId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [orders, setOrders] = useState<{ id: string; orderNumber: number; tableName: string | null }[]>([]);
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get("/orders/open").then((r) => {
      setOrders(r.data.filter((o: { id: string }) => o.id !== orderId));
    });
  }, [orderId]);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      await api.post(`/orders/${orderId}/merge`, { targetOrderId: target });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
      <div className="bg-slate-900 rounded-xl p-6 w-full max-w-sm space-y-3">
        <h2 className="text-lg font-bold">Fusionar Comanda</h2>
        {error && <div className="text-red-400 text-sm">{error}</div>}
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className="w-full px-3 py-2 rounded bg-slate-800 border border-slate-700"
        >
          <option value="">Selecciona comanda destino</option>
          {orders.map((o) => (
            <option key={o.id} value={o.id}>
              #{o.orderNumber} {o.tableName ?? "Barra"}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 py-2 rounded bg-slate-800 hover:bg-slate-700">
            Cancelar
          </button>
          <button
            onClick={submit}
            disabled={!target || loading}
            className="flex-1 py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50"
          >
            {loading ? "..." : "Fusionar"}
          </button>
        </div>
      </div>
    </div>
  );
}