import { useState, useEffect } from "react";
import { Delete, Lock } from "lucide-react";
import api from "../../lib/api";
import { formatCop } from "../../lib/utils";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { toast } from "sonner";

const REASONS = [
  { value: "Error de digitación", restores: true },
  { value: "Cliente canceló", restores: true },
  { value: "Botella rota / derrame", restores: false },
  { value: "Cortesía", restores: false },
];

export default function VoidModal({
  orderId,
  itemId,
  productName,
  quantity,
  totalCop,
  onClose,
  onDone,
}: {
  orderId: string;
  itemId: string;
  productName: string;
  quantity: number;
  totalCop: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState(REASONS[0].value);
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (e.key >= "0" && e.key <= "9") {
        setPin((p) => (p.length < 6 ? p + e.key : p));
      } else if (e.key === "Backspace") {
        setPin((p) => p.slice(0, -1));
      } else if (e.key === "Enter" && pin.length >= 4) {
        submit();
      } else if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [pin, onClose]);


  async function submit() {
    setLoading(true);
    setError(null);
    try {
      await api.post(`/orders/${orderId}/items/${itemId}/void`, {
        adminPin: pin,
        reason,
      });
      toast.success("Item anulado");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  function pressKey(k: string) {
    if (k === "del") setPin((p) => p.slice(0, -1));
    else if (pin.length < 6) setPin((p) => p + k);
  }

  return (
    <Modal open={true} onClose={onClose} title="Anular item">
      <div className="space-y-4">
        {error && <div className="text-sm text-rose-500">{error}</div>}
        <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 border border-slate-200 dark:border-zinc-800">
          <div className="text-sm font-medium">
            {quantity}× {productName}
          </div>
          <div className="text-lg font-bold tabular-nums mt-1">{formatCop(totalCop)}</div>
        </div>

        <div>
          <div className="text-xs text-zinc-500 mb-1.5">Motivo</div>
          <div className="grid grid-cols-2 gap-2">
            {REASONS.map((r) => (
              <button
                key={r.value}
                onClick={() => setReason(r.value)}
                className={`p-2.5 rounded-xl border text-left text-xs transition ${
                  reason === r.value
                    ? "border-amber-500 bg-amber-500/10"
                    : "border-slate-200 dark:border-zinc-700 hover:border-slate-300 dark:hover:border-zinc-600"
                }`}
              >
                <div className="font-medium">{r.value}</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">
                  {r.restores ? "Devuelve stock" : "Pérdida física"}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs text-zinc-500 mb-1.5 flex items-center gap-1">
            <Lock className="w-3 h-3" />
            PIN de administrador
          </div>
          <div className="flex justify-center gap-2 mb-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className={`w-3 h-3 rounded-full ${i < pin.length ? "bg-amber-500" : "bg-slate-200 dark:bg-zinc-700"}`}
              />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"].map((k, i) => {
              if (k === "") return <div key={i} />;
              return (
                <button
                  key={i}
                  onClick={() => pressKey(k)}
                  className="py-3 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 font-semibold text-lg"
                >
                  {k === "del" ? <Delete className="w-5 h-5 mx-auto" /> : k}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">
            Cancelar
          </Button>
          <Button variant="danger" onClick={submit} disabled={loading || pin.length < 4} className="flex-1">
            {loading ? "..." : "Anular"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}