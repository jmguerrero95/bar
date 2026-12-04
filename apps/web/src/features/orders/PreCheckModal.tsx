import { useCallback, useEffect, useState } from "react";
import { formatCop } from "../../lib/utils";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import api from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { toast } from "sonner";
import { MessageCircle, Copy, Printer } from "lucide-react";

export default function PreCheckModal({
  order,
  onClose,
}: {
  order: {
    id?: string;
    orderNumber: number;
    table?: { name: string } | null;
    tableId: string | null;
    subtotalCop: number;
    discountCop: number;
    discountReason: string | null;
    tipCop: number;
    totalCop: number;
    paidCop: number;
    items: { quantity: number; productName?: string; product?: { name: string }; totalPriceCop: number; status: string }[];
  };
  onClose: () => void;
}) {
  const { user } = useAuth();
  const { activeBranch, isMultiBranch } = useBranch();
  const [hasThermalPrinter, setHasThermalPrinter] = useState(false);
  const [sendingThermal, setSendingThermal] = useState(false);

  const checkPrinters = useCallback(() => {
    api
      .get("/printers")
      .then((res) => {
        const data = res.data as {
          agentOnline?: boolean;
          printers?: { role: string; type: string; isActive: boolean }[];
        };
        const hasPrinter = Boolean(
          data.agentOnline &&
            (data.printers ?? []).some(
              (p) => p.isActive && p.role === "CASHIER" && p.type !== "BROWSER",
            ),
        );
        setHasThermalPrinter(hasPrinter);
      })
      .catch(() => setHasThermalPrinter(false));
  }, []);

  useEffect(() => {
    checkPrinters();
  }, [checkPrinters]);

  useSocketEvent("printer:status", checkPrinters);

  const tenantName = user?.tenantName ?? "NightFlow POS";
  const branchSubtitle = isMultiBranch && activeBranch ? ` · ${activeBranch.name}` : "";
  const tableName = order.table?.name ?? (order.tableId ? "Mesa" : "Barra Rápida");
  const items = order.items.filter((i) => i.status !== "VOIDED");
  const netTotal = Math.max(0, order.subtotalCop - order.discountCop);
  const suggestedTip = Math.round(netTotal * 0.1);
  const totalWithSuggested = netTotal + suggestedTip;
  const text = [
    `${tenantName}${branchSubtitle} · Pre-cuenta`,
    `Mesa: ${tableName} · Comanda #${order.orderNumber}`,
    "",
    ...items.map((i) => `${i.quantity}x ${i.productName ?? i.product?.name} - ${formatCop(i.totalPriceCop)}`),
    "",
    `Subtotal: ${formatCop(order.subtotalCop)}`,
    order.discountCop > 0 ? `Descuento: -${formatCop(order.discountCop)}` : "",
    order.tipCop > 0 ? `Propina voluntaria: ${formatCop(order.tipCop)}` : "",
    `Total: ${formatCop(order.totalCop)}`,
    order.paidCop > 0 ? `Abonado: ${formatCop(order.paidCop)}` : "",
    order.totalCop - order.paidCop > 0 ? `Saldo: ${formatCop(order.totalCop - order.paidCop)}` : "",
    "",
    order.tipCop === 0
      ? `Propina voluntaria sugerida 10% (Ley 1935/2018): ${formatCop(suggestedTip)}`
      : "",
    order.tipCop === 0
      ? `Total con servicio sugerido: ${formatCop(totalWithSuggested)}`
      : "Incluye propina voluntaria · Ley 1935/2018",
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

  async function printThermal() {
    if (!order.id) return;
    setSendingThermal(true);
    try {
      await api.post(`/printing/precheck/${order.id}`);
      toast.success("Pre-cuenta enviada a impresora de caja");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo imprimir en caja");
    } finally {
      setSendingThermal(false);
    }
  }

  function printBrowserReceipt() {
    document.body.dataset.printMode = "receipt";
    const cleanup = () => {
      delete document.body.dataset.printMode;
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    window.setTimeout(cleanup, 2000);
  }

  return (
    <Modal open={true} onClose={onClose} title="Pre-cuenta" className="max-w-sm">
      <div className="printable-receipt bg-white dark:bg-zinc-900 text-slate-900 dark:text-slate-100 rounded-xl p-4 font-mono text-sm space-y-2 border border-slate-200 dark:border-zinc-800">
        <div className="text-center">
          <div className="font-display font-bold text-base">{tenantName}</div>
          {isMultiBranch && activeBranch && (
            <div className="text-xs text-zinc-500">{activeBranch.name}</div>
          )}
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
          <div className="flex justify-between text-xs">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatCop(order.subtotalCop)}</span>
          </div>
          {order.discountCop > 0 && (
            <div className="flex justify-between text-xs text-emerald-600 dark:text-emerald-400">
              <span>Descuento{order.discountReason ? ` (${order.discountReason})` : ""}</span>
              <span className="tabular-nums">-{formatCop(order.discountCop)}</span>
            </div>
          )}
          {order.tipCop > 0 && (
            <div className="flex justify-between text-xs">
              <span>Propina voluntaria</span>
              <span className="tabular-nums">{formatCop(order.tipCop)}</span>
            </div>
          )}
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
        <div className="border-t border-dashed border-slate-300 dark:border-zinc-700 pt-2 space-y-1">
          {order.tipCop === 0 ? (
            <>
              <div className="flex justify-between text-xs text-zinc-500 dark:text-zinc-400">
                <span>Propina sugerida 10%</span>
                <span className="tabular-nums">{formatCop(suggestedTip)}</span>
              </div>
              <div className="flex justify-between text-xs font-semibold">
                <span>Total con servicio</span>
                <span className="tabular-nums">{formatCop(totalWithSuggested)}</span>
              </div>
              <div className="text-[10px] text-zinc-400 dark:text-zinc-500 text-center pt-1">
                Propina voluntaria · Ley 1935/2018
              </div>
            </>
          ) : (
            <div className="text-[10px] text-zinc-400 dark:text-zinc-500 text-center pt-1">
              Incluye propina voluntaria · Ley 1935/2018
            </div>
          )}
        </div>
      </div>
      {hasThermalPrinter && order.id && (
        <Button
          variant="primary"
          onClick={printThermal}
          disabled={sendingThermal}
          className="w-full"
        >
          <Printer className="w-4 h-4 shrink-0" />
          {sendingThermal ? "Enviando a impresora..." : "Imprimir en Caja (80mm)"}
        </Button>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Button variant="secondary" onClick={copyText} className="px-2">
          <Copy className="w-4 h-4 shrink-0" />
          <span className="truncate">Copiar</span>
        </Button>
        <Button variant="primary" onClick={printBrowserReceipt} className="px-2">
          <Printer className="w-4 h-4 shrink-0" />
          <span className="truncate">Imprimir</span>
        </Button>
        <a
          href={waUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg font-medium bg-emerald-600 text-white hover:bg-emerald-500 px-2 py-2 text-sm min-h-10"
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span className="truncate">WhatsApp</span>
        </a>
      </div>
      <Button variant="ghost" onClick={onClose} className="w-full">
        Cerrar
      </Button>
    </Modal>
  );
}
