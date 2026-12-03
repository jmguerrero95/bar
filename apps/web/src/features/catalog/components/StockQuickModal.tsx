import { useEffect, useState } from "react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { Button } from "../../../components/ui/Button";
import { Modal } from "../../../components/ui/Modal";
import type { Product } from "./types";

export function StockQuickModal({
  product,
  onClose,
  onDone,
}: {
  product: Product | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [stockDraft, setStockDraft] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (product) {
      setStockDraft(String(product.stock));
    }
  }, [product]);

  async function saveStock() {
    if (!product) return;
    setSaving(true);
    try {
      await api.patch(`/catalog/products/${product.id}/stock`, {
        stock: Number(stockDraft),
      });
      toast.success("Stock actualizado");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={!!product} onClose={onClose} title="Ajustar stock">
      {product && (
        <div className="space-y-3">
          <div className="text-sm font-medium">{product.name}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Stock actual: {product.stock} → Nuevo: {stockDraft}
          </div>
          <div className="flex flex-wrap gap-2">
            {[6, 12, 24, 30].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => {
                  const base =
                    stockDraft.trim() === ""
                      ? product.stock
                      : Number(stockDraft);
                  setStockDraft(
                    String((Number.isFinite(base) ? base : product.stock) + n),
                  );
                }}
                className="px-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 min-h-9"
              >
                +{n}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setStockDraft(String(product.stock))}
              className="px-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 min-h-9"
            >
              Restablecer
            </button>
          </div>
          <input
            type="number"
            value={stockDraft}
            onChange={(e) => setStockDraft(e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
          />
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} className="flex-1" disabled={saving}>
              Cancelar
            </Button>
            <Button onClick={saveStock} className="flex-1" disabled={saving}>
              {saving ? "..." : "Guardar"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
