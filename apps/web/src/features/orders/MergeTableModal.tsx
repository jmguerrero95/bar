import { useEffect, useState } from "react";
import { Merge } from "lucide-react";
import api from "../../lib/api";
import { formatCop } from "../../lib/utils";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { toast } from "sonner";

export default function MergeTableModal({
  orderId,
  onClose,
  onDone,
}: {
  orderId: string;
  onClose: () => void;
  onDone: (targetOrderId: string) => void;
}) {
  const [orders, setOrders] = useState<{ id: string; orderNumber: number; tableName: string | null; totalCop: number }[]>([]);
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get("/orders/open").then((r) => {
      setOrders(r.data.filter((o: { id: string }) => o.id !== orderId));
    });
  }, [orderId]);

  async function submit() {
    if (!target) return;
    setLoading(true);
    setError(null);
    try {
      await api.post(`/orders/${orderId}/merge`, { targetOrderId: target });
      toast.success("Comandas fusionadas");
      onDone(target);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={true} onClose={onClose} title="Fusionar comanda">
      <div className="space-y-3">
        {error && <div className="text-sm text-rose-500">{error}</div>}
        <div className="grid grid-cols-1 gap-2 max-h-64 overflow-auto">
          {orders.map((o) => (
            <button
              key={o.id}
              onClick={() => setTarget(o.id)}
              className={`p-3 rounded-xl border text-left transition flex items-center justify-between ${
                target === o.id
                  ? "border-amber-500 bg-amber-500/10"
                  : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
              }`}
            >
              <div>
                <div className="font-medium text-sm">
                  #{o.orderNumber} {o.tableName ?? "Barra Rápida"}
                </div>
              </div>
              <div className="text-sm font-bold tabular-nums">{formatCop(o.totalCop)}</div>
            </button>
          ))}
          {orders.length === 0 && (
            <div className="text-sm text-zinc-500 py-4 text-center">No hay comandas abiertas</div>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">
            Cancelar
          </Button>
          <Button onClick={submit} disabled={!target || loading} className="flex-1">
            <Merge className="w-4 h-4" />
            {loading ? "..." : "Fusionar"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}