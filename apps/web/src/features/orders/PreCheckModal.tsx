import { formatCop } from "@app/shared";

export default function PreCheckModal({
  order,
  onClose,
}: {
  order: { orderNumber: number; totalCop: number; paidCop: number; items: { quantity: number; productName?: string; product?: { name: string }; totalPriceCop: number; status: string }[] };
  onClose: () => void;
}) {
  const items = order.items.filter((i) => i.status !== "VOIDED");
  const text = [
    `Pre-cuenta Mesa`,
    ...items.map((i) => `${i.quantity}x ${i.productName ?? i.product?.name} - ${formatCop(i.totalPriceCop)}`),
    `Total: ${formatCop(order.totalCop)}`,
  ].join("\n");
  const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
      <div className="bg-white text-slate-900 rounded-xl p-6 w-full max-w-sm space-y-3 max-h-[90vh] overflow-auto">
        <h2 className="text-xl font-bold text-center">Pre-cuenta</h2>
        <div className="space-y-1">
          {items.map((i, idx) => (
            <div key={idx} className="flex justify-between text-sm">
              <span>
                {i.quantity}× {i.productName ?? i.product?.name}
              </span>
              <span>{formatCop(i.totalPriceCop)}</span>
            </div>
          ))}
        </div>
        <div className="border-t pt-2 flex justify-between font-bold">
          <span>Total</span>
          <span>{formatCop(order.totalCop)}</span>
        </div>
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 py-2 rounded bg-slate-200 hover:bg-slate-300"
          >
            Cerrar
          </button>
          <a
            href={waUrl}
            target="_blank"
            rel="noreferrer"
            className="flex-1 py-2 rounded bg-green-600 text-white text-center font-semibold"
          >
            Enviar por WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
}