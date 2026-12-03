import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Minus, Plus, Split } from "lucide-react";
import api from "../../lib/api";
import { formatCop } from "../../lib/utils";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { toast } from "sonner";

interface SplitItem {
  id: string;
  productName?: string;
  product?: { name: string };
  quantity: number;
  unitPriceCop: number;
  totalPriceCop: number;
  status: string;
}

export default function SplitOrderModal({
  order,
  onClose,
  onDone,
}: {
  order: { id: string; orderNumber: number; items: SplitItem[] };
  onClose: () => void;
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const activeItems = useMemo(
    () => order.items.filter((i) => i.status !== "VOIDED"),
    [order.items],
  );
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = useMemo(
    () =>
      activeItems
        .map((item) => ({ item, qty: quantities[item.id] ?? 0 }))
        .filter((row) => row.qty > 0),
    [activeItems, quantities],
  );

  const splitSubtotal = selected.reduce(
    (sum, row) => sum + row.item.unitPriceCop * row.qty,
    0,
  );
  const totalSubtotal = activeItems.reduce((sum, item) => sum + item.unitPriceCop * item.quantity, 0);
  const remainingTotal = Math.max(0, totalSubtotal - splitSubtotal);
  const remainingUnits = activeItems.reduce(
    (sum, item) => sum + item.quantity - (quantities[item.id] ?? 0),
    0,
  );

  function setQty(itemId: string, next: number, max: number) {
    setError(null);
    const clamped = Math.max(0, Math.min(max, next));
    setQuantities((prev) => ({ ...prev, [itemId]: clamped }));
  }

  async function submit() {
    if (selected.length === 0) {
      setError("Selecciona al menos un producto para separar");
      return;
    }
    if (remainingUnits <= 0) {
      setError("No puedes separar todos los productos; cobra la comanda completa");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.post(`/orders/${order.id}/split`, {
        items: selected.map((row) => ({
          orderItemId: row.item.id,
          quantity: row.qty,
        })),
      });
      toast.success("Sub-cuenta creada");
      onDone();
      const splitId: string | undefined = res.data?.splitOrder?.id;
      if (splitId) navigate(`/orders/${splitId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={true} onClose={onClose} title="Dividir comanda">
      <div className="space-y-4">
        {error && <div className="text-sm text-rose-500">{error}</div>}

        <div className="text-xs text-zinc-500 dark:text-zinc-400">
          Comanda #{order.orderNumber} · elige las unidades que pasan a la sub-cuenta.
        </div>

        <div className="space-y-2 max-h-72 overflow-auto pr-1">
          {activeItems.map((item) => {
            const qty = quantities[item.id] ?? 0;
            const name = item.productName ?? item.product?.name ?? "Producto";
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">
                    {item.quantity}× {name}
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {formatCop(item.unitPriceCop)} c/u
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setQty(item.id, qty - 1, item.quantity)}
                    className="w-9 h-9 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-center"
                    aria-label="Quitar unidad"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-8 text-center font-semibold tabular-nums">{qty}</span>
                  <button
                    onClick={() => setQty(item.id, qty + 1, item.quantity)}
                    className="w-9 h-9 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 flex items-center justify-center"
                    aria-label="Agregar unidad"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 space-y-1 text-sm border border-slate-200 dark:border-zinc-800">
          <div className="flex justify-between">
            <span className="text-zinc-500 dark:text-zinc-400">Subtotal sub-cuenta</span>
            <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
              {formatCop(splitSubtotal)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-500 dark:text-zinc-400">Restante en la mesa original</span>
            <span className="tabular-nums">{formatCop(remainingTotal)}</span>
          </div>
          {remainingUnits <= 0 && splitSubtotal > 0 && (
            <div className="text-xs text-rose-500 pt-1">
              Debes dejar al menos un producto en la comanda original.
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">
            Cancelar
          </Button>
          <Button
            onClick={submit}
            disabled={loading || selected.length === 0 || remainingUnits <= 0}
            className="flex-1"
          >
            <Split className="w-4 h-4" />
            {loading ? "..." : "Separar"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
