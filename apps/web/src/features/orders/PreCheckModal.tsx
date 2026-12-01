import { formatCop } from "../../lib/utils";
import { useAuth } from "../../lib/auth";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { toast } from "sonner";
import { MessageCircle, Copy } from "lucide-react";

export default function PreCheckModal({
  order,
  onClose,
}: {
  order: {
    orderNumber: number;
    table?: { name: string } | null;
    tableId: string | null;
    totalCop: number;
    paidCop: number;
    items: { quantity: number; productName?: string; product?: { name: string }; totalPriceCop: number; status: string }[];
  };
  onClose: () => void;
}) {
  const { user } = useAuth();
  const tenantName = user?.tenantName ?? "Bar Tomadero";
  const tableName = order.table?.name ?? (order.tableId ? "Mesa" : "Barra Rápida");
  const items = order.items.filter((i) => i.status !== "VOIDED");
  const text = [
    `${tenantName} · Pre-cuenta`,
    `Mesa: ${tableName} · Comanda #${order.orderNumber}`,
    "",
    ...items.map((i) => `${i.quantity}x ${i.productName ?? i.product?.name} - ${formatCop(i.totalPriceCop)}`),
    "",
    `Total: ${formatCop(order.totalCop)}`,
    order.paidCop > 0 ? `Abonado: ${formatCop(order.paidCop)}` : "",
    order.totalCop - order.paidCop > 0 ? `Saldo: ${formatCop(order.totalCop - order.paidCop)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Texto copiado");
    } catch {
      toast.error("No se pudo copiar");
    }
  }

  return (
    <Modal open={true} onClose={onClose} title="Pre-cuenta" className="max-w-sm">
      <div className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-slate-100 rounded-xl p-4 font-mono text-sm space-y-2 border border-slate-200 dark:border-zinc-800">
        <div className="text-center">
          <div className="font-display font-bold text-base">{tenantName}</div>
          <div className="text-xs text-zinc-500">
            {tableName} · Comanda #{order.orderNumber}
          </div>
          <div className="text-xs text-zinc-500">
            {new Date().toLocaleString("es-CO")}
          </div>
        </div>
        <div className="border-t border-dashed border-slate-300 dark:border-zinc-700 pt-2 space-y-1">
          {items.map((i, idx) => (
            <div key={idx} className="flex justify-between">
              <span>
                {i.quantity}× {i.productName ?? i.product?.name}
              </span>
              <span className="tabular-nums">{formatCop(i.totalPriceCop)}</span>
            </div>
          ))}
        </div>
        <div className="border-t border-dashed border-slate-300 dark:border-zinc-700 pt-2 space-y-1">
          <div className="flex justify-between font-bold">
            <span>Total</span>
            <span className="tabular-nums">{formatCop(order.totalCop)}</span>
          </div>
          {order.paidCop > 0 && (
            <div className="flex justify-between text-xs">
              <span>Abonado</span>
              <span className="tabular-nums">{formatCop(order.paidCop)}</span>
            </div>
          )}
          {order.totalCop - order.paidCop > 0 && (
            <div className="flex justify-between text-xs">
              <span>Saldo</span>
              <span className="tabular-nums">{formatCop(order.totalCop - order.paidCop)}</span>
            </div>
          )}
        </div>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={copyText} className="flex-1">
          <Copy className="w-4 h-4" />
          Copiar texto
        </Button>
        <a
          href={waUrl}
          target="_blank"
          rel="noreferrer"
          className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg font-medium bg-emerald-600 text-white hover:bg-emerald-500 px-4 py-2 text-sm min-h-10"
        >
          <MessageCircle className="w-4 h-4" />
          WhatsApp
        </a>
      </div>
      <Button variant="ghost" onClick={onClose} className="w-full">
        Cerrar
      </Button>
    </Modal>
  );
}