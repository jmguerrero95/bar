import { useEffect, useState } from "react";
import { Delete, Lock, Percent, Receipt } from "lucide-react";
import api from "../../lib/api";
import { formatCop } from "../../lib/utils";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { toast } from "sonner";

type DiscountType = "PERCENT" | "AMOUNT";

export default function DiscountModal({
  order,
  onClose,
  onDone,
}: {
  order: {
    id: string;
    orderNumber: number;
    subtotalCop: number;
    discountCop: number;
    discountReason: string | null;
    tipCop: number;
    totalCop: number;
    paidCop: number;
  };
  onClose: () => void;
  onDone: () => void;
}) {
  const [type, setType] = useState<DiscountType>("PERCENT");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState(order.discountReason ?? "");
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subtotal = order.subtotalCop;
  const rawNumber = Math.max(0, Number(amount) || 0);
  const value = type === "AMOUNT" ? Math.trunc(rawNumber) : rawNumber;
  const rawDiscount =
    type === "PERCENT"
      ? Math.round((subtotal * Math.min(value, 100)) / 100)
      : Math.min(value, subtotal);
  const discountPreview = Math.min(rawDiscount, subtotal);
  const tipPreview = discountPreview === subtotal ? 0 : order.tipCop;
  const newTotal = Math.max(0, subtotal - discountPreview) + tipPreview;
  const hasExistingDiscount = order.discountCop > 0;

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (isTyping) return;
      if (e.key >= "0" && e.key <= "9") {
        setPin((p) => (p.length < 6 ? p + e.key : p));
      } else if (e.key === "Backspace") {
        setPin((p) => p.slice(0, -1));
      } else if (e.key === "Enter" && pin.length >= 4) {
        submit();
      }
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [pin, type, amount, reason]);

  async function send(payloadAmount: number, payloadType: DiscountType, payloadReason: string) {
    setLoading(true);
    setError(null);
    try {
      await api.post(`/orders/${order.id}/discount`, {
        type: payloadType,
        value: payloadAmount,
        reason: payloadReason,
        adminPin: pin,
      });
      toast.success("Descuento aplicado");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  function submit() {
    if (pin.length < 4) {
      setError("Ingresa el PIN de administrador");
      return;
    }
    if (reason.trim().length < 2) {
      setError("Escribe el motivo del descuento");
      return;
    }
    if (type === "PERCENT" && value > 100) {
      setError("El porcentaje no puede superar 100%");
      return;
    }
    if (type === "AMOUNT" && value > subtotal) {
      setError("El descuento no puede superar el subtotal");
      return;
    }
    send(value, type, reason.trim());
  }

  function removeDiscount() {
    if (pin.length < 4) {
      setError("Ingresa el PIN de administrador");
      return;
    }
    send(0, "AMOUNT", "Retiro de descuento");
  }

  function pressKey(k: string) {
    if (k === "del") setPin((p) => p.slice(0, -1));
    else if (pin.length < 6) setPin((p) => p + k);
  }

  return (
    <Modal open={true} onClose={onClose} title="Descuento en comanda" closeOnBackdrop={false} closeOnEscape={false}>
      <div className="space-y-4">
        {error && <div className="text-sm text-rose-500">{error}</div>}

        <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 border border-slate-200 dark:border-zinc-800 space-y-1 text-sm">
          <div className="flex justify-between">
            <span className="text-zinc-500 dark:text-zinc-400">Comanda</span>
            <span className="font-medium">#{order.orderNumber}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-500 dark:text-zinc-400">Subtotal</span>
            <span className="tabular-nums">{formatCop(subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-zinc-500 dark:text-zinc-400">Descuento</span>
            <span className="tabular-nums text-rose-500">-{formatCop(discountPreview)}</span>
          </div>
          <div className="flex justify-between font-bold border-t border-slate-200 dark:border-zinc-800 pt-1">
            <span>Nuevo total</span>
            <span className="tabular-nums">{formatCop(newTotal)}</span>
          </div>
          {tipPreview > 0 && (
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Incluye {formatCop(tipPreview)} de propina registrada
            </div>
          )}
        </div>

        <div className="flex gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl">
          <button
            onClick={() => setType("PERCENT")}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition inline-flex items-center justify-center gap-1.5 ${
              type === "PERCENT" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"
            }`}
          >
            <Percent className="w-4 h-4" />
            Porcentaje (%)
          </button>
          <button
            onClick={() => setType("AMOUNT")}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition inline-flex items-center justify-center gap-1.5 ${
              type === "AMOUNT" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"
            }`}
          >
            <Receipt className="w-4 h-4" />
            Monto fijo ($ COP)
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {[5, 10, 15, 20].map((pct) => (
            <button
              key={pct}
              onClick={() => {
                setType("PERCENT");
                setAmount(String(pct));
              }}
              className={`px-3 py-1.5 rounded-lg text-xs border transition ${
                type === "PERCENT" && value === pct
                  ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400"
              }`}
            >
              {pct}%
            </button>
          ))}
          <button
            onClick={() => {
              setType("PERCENT");
              setAmount("100");
            }}
            className={`px-3 py-1.5 rounded-lg text-xs border transition ${
              type === "PERCENT" && value === 100
                ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400"
            }`}
          >
            100% Cortesía
          </button>
        </div>

        <div>
          <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
            {type === "PERCENT" ? "Porcentaje de descuento" : "Monto de descuento (COP)"}
          </label>
          <input
            type="number"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            placeholder="0"
          />
        </div>

        <div>
          <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
            Motivo del descuento
          </label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
            placeholder="Ej. Cliente frecuente, queja, cortesía del dueño"
          />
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
                className={`w-3 h-3 rounded-full ${
                  i < pin.length ? "bg-amber-500" : "bg-slate-200 dark:bg-zinc-700"
                }`}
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
          <Button onClick={submit} disabled={loading || pin.length < 4} className="flex-1">
            {loading ? "..." : "Aplicar descuento"}
          </Button>
        </div>
        {hasExistingDiscount && (
          <Button
            variant="ghost"
            onClick={removeDiscount}
            disabled={loading || pin.length < 4}
            className="w-full text-rose-500"
          >
            Quitar descuento
          </Button>
        )}
      </div>
    </Modal>
  );
}
