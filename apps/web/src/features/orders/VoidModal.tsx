import { useState } from "react";
import api from "../../lib/api";

const REASONS = [
  "Error de digitación",
  "Cliente canceló",
  "Botella rota / derrame",
  "Cortesía",
];

export default function VoidModal({
  orderId,
  itemId,
  onClose,
  onDone,
}: {
  orderId: string;
  itemId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState(REASONS[0]);
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      await api.post(`/orders/${orderId}/items/${itemId}/void`, {
        adminPin: pin,
        reason,
      });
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
        <h2 className="text-lg font-bold">Anular item</h2>
        {error && <div className="text-red-400 text-sm">{error}</div>}
        <div>
          <label className="block text-sm mb-1">Motivo</label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full px-3 py-2 rounded bg-slate-800 border border-slate-700"
          >
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm mb-1">PIN Admin</label>
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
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
            className="flex-1 py-2 rounded bg-red-600 hover:bg-red-500 disabled:opacity-50"
          >
            {loading ? "..." : "Anular"}
          </button>
        </div>
      </div>
    </div>
  );
}