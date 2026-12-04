import { useCallback, useEffect, useState } from "react";
import { Copy, FileCheck2, FileX2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { useBranch } from "../../../lib/branch";
import { useSocketEvent } from "../../../lib/socket";
import { formatCop } from "../../../lib/utils";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Modal } from "../../../components/ui/Modal";

interface DianOrderRow {
  id: string;
  orderNumber: number;
  totalCop: number;
  closedAt: string | null;
  dianStatus: "NOT_APPLICABLE" | "PENDING" | "ISSUED" | "FAILED" | "RETRY";
  dianNumber: string | null;
  dianCude: string | null;
  dianIssuedAt: string | null;
  dianError: string | null;
  dianRetryCount: number;
  dianCreditNoteNumber: string | null;
  dianCreditNoteCude: string | null;
  customer: {
    id: string;
    docType: string;
    docNumber: string;
    name: string;
  } | null;
  table: { name: string } | null;
}

interface DianStatusSummary {
  enabled: boolean;
  configured: boolean;
  environment: string;
  prefix: string;
  legalName: string | null;
  nit: string | null;
  taxType: string;
  taxRate: number;
  pendingCount: number;
  failedCount: number;
}

const STATUS_BADGE: Record<
  DianOrderRow["dianStatus"],
  { label: string; tone: "success" | "warning" | "danger" | "neutral" | "info" }
> = {
  ISSUED: { label: "Emitida", tone: "success" },
  PENDING: { label: "Pendiente", tone: "warning" },
  RETRY: { label: "Reintentando", tone: "info" },
  FAILED: { label: "Fallida", tone: "danger" },
  NOT_APPLICABLE: { label: "Sin emisión DIAN", tone: "neutral" },
};

export function DianInvoicesTab({ onAuditRefresh }: { onAuditRefresh?: () => void }) {
  const { user } = useAuth();
  const { activeBranchId } = useBranch();
  const isOwner = user?.role === "OWNER";
  const [statusInfo, setStatusInfo] = useState<DianStatusSummary | null>(null);
  const [orders, setOrders] = useState<DianOrderRow[]>([]);
  const [filter, setFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [ncTarget, setNcTarget] = useState<DianOrderRow | null>(null);
  const [ncReason, setNcReason] = useState("Anulación de venta POS por devolución");
  const [submittingNc, setSubmittingNc] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [stRes, ordRes] = await Promise.all([
        api.get("/dian/status"),
        api.get(`/dian/orders?status=${encodeURIComponent(filter)}`),
      ]);
      setStatusInfo(stRes.data as DianStatusSummary);
      setOrders((ordRes.data ?? []) as DianOrderRow[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando comprobantes DIAN");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void loadData();
  }, [loadData, activeBranchId]);

  useSocketEvent("dian:updated", () => {
    void loadData();
  });

  async function handleRetry(orderId: string) {
    setRetryingId(orderId);
    try {
      await api.post(`/dian/orders/${orderId}/retry`, {});
      toast.success("Reintento ejecutado ante DIAN");
      await loadData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al reintentar emisión");
    } finally {
      setRetryingId(null);
    }
  }

  async function handleCreditNote() {
    if (!ncTarget) return;
    if (ncReason.trim().length < 3) {
      toast.error("Ingresa un motivo de al menos 3 caracteres");
      return;
    }
    setSubmittingNc(true);
    try {
      await api.post(`/dian/orders/${ncTarget.id}/credit-note`, {
        reason: ncReason.trim(),
      });
      toast.success("Nota Crédito electrónica emitida ante la DIAN");
      setNcTarget(null);
      await loadData();
      onAuditRefresh?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error emitiendo Nota Crédito");
    } finally {
      setSubmittingNc(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="font-semibold flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-amber-500" />
            Facturación Electrónica DIAN (MATIAS API)
            {statusInfo?.enabled ? (
              <Badge tone="success">
                Activa · {statusInfo.environment === "PRODUCTION" ? "Producción" : "Sandbox"}
              </Badge>
            ) : (
              <Badge tone="neutral">Desactivada</Badge>
            )}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            {statusInfo?.enabled
              ? `${statusInfo.legalName ?? "Local"} · NIT: ${statusInfo.nit ?? "Sin definir"} · Prefijo: ${statusInfo.prefix} · Impuesto: ${statusInfo.taxType} (${statusInfo.taxRate}%)`
              : "Solicita al Super-Admin habilitar DIAN y registrar tu resolución MATIAS."}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs outline-none"
          >
            <option value="ALL">Todos</option>
            <option value="ISSUED">Emitidas</option>
            <option value="RETRY">En reintento</option>
            <option value="FAILED">Fallidas</option>
          </select>
          <Button variant="secondary" size="sm" onClick={() => loadData()} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </Button>
        </div>
      </Card>

      <Card className="p-4">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400 border-b border-slate-200 dark:border-slate-800">
                <th className="text-left py-2 pr-3">Documento</th>
                <th className="text-left py-2 px-3">Cliente</th>
                <th className="text-right py-2 px-3">Total</th>
                <th className="text-center py-2 px-3">Estado DIAN</th>
                <th className="text-left py-2 px-3">CUDE / Nota</th>
                <th className="text-right py-2 pl-3">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-500 dark:text-zinc-400">
                    Sin documentos registrados
                  </td>
                </tr>
              )}
              {orders.map((ord) => {
                const st = STATUS_BADGE[ord.dianStatus] ?? STATUS_BADGE.NOT_APPLICABLE;
                return (
                  <tr
                    key={ord.id}
                    className="border-b border-slate-100 dark:border-slate-800 last:border-0"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold">
                        {ord.dianNumber ?? `Comanda #${ord.orderNumber}`}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {ord.table?.name ?? "Barra"} ·{" "}
                        {ord.closedAt
                          ? new Date(ord.closedAt).toLocaleString("es-CO", {
                              timeZone: "America/Bogota",
                              dateStyle: "short",
                              timeStyle: "short",
                            })
                          : "—"}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      {ord.customer ? (
                        <div>
                          <div className="font-medium">{ord.customer.name}</div>
                          <div className="text-zinc-500">
                            {ord.customer.docType} {ord.customer.docNumber}
                          </div>
                        </div>
                      ) : (
                        <span className="text-zinc-500">Consumidor Final</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                      {formatCop(ord.totalCop)}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {ord.dianCreditNoteNumber && (
                        <div className="mt-1">
                          <Badge tone="neutral">NC {ord.dianCreditNoteNumber}</Badge>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-xs max-w-[220px]">
                      {ord.dianCude ? (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(ord.dianCude ?? "");
                            toast.success("CUDE copiado al portapapeles");
                          }}
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-300 hover:text-amber-500 truncate max-w-full"
                          title={ord.dianCude}
                        >
                          <Copy className="w-3 h-3 shrink-0" />
                          <span className="truncate">{ord.dianCude}</span>
                        </button>
                      ) : ord.dianError ? (
                        <span className="text-rose-500 line-clamp-2" title={ord.dianError}>
                          {ord.dianError}
                        </span>
                      ) : (
                        <span className="text-zinc-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap space-x-1.5">
                      {(ord.dianStatus === "FAILED" ||
                        ord.dianStatus === "RETRY" ||
                        ord.dianStatus === "PENDING" ||
                        (statusInfo?.enabled && ord.dianStatus === "NOT_APPLICABLE")) && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleRetry(ord.id)}
                          disabled={retryingId === ord.id}
                        >
                          {retryingId === ord.id ? "Enviando..." : "Emitir / Reintentar"}
                        </Button>
                      )}
                      {isOwner &&
                        ord.dianStatus === "ISSUED" &&
                        !ord.dianCreditNoteCude && (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => setNcTarget(ord)}
                          >
                            <FileX2 className="w-3.5 h-3.5" />
                            Nota Crédito
                          </Button>
                        )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="md:hidden space-y-3">
          {orders.length === 0 && (
            <div className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Sin documentos registrados
            </div>
          )}
          {orders.map((ord) => {
            const st = STATUS_BADGE[ord.dianStatus] ?? STATUS_BADGE.NOT_APPLICABLE;
            return (
              <div
                key={ord.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold">
                      {ord.dianNumber ?? `Comanda #${ord.orderNumber}`}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      {ord.customer ? `${ord.customer.name} (${ord.customer.docNumber})` : "Consumidor Final"}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold tabular-nums text-sm">{formatCop(ord.totalCop)}</div>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                </div>
                {ord.dianError && (
                  <div className="text-xs text-rose-500 break-words">{ord.dianError}</div>
                )}
                <div className="flex flex-wrap gap-2">
                  {ord.dianCude && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(ord.dianCude ?? "");
                        toast.success("CUDE copiado al portapapeles");
                      }}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copiar CUDE
                    </Button>
                  )}
                  {(ord.dianStatus === "FAILED" ||
                    ord.dianStatus === "RETRY" ||
                    ord.dianStatus === "PENDING" ||
                    (statusInfo?.enabled && ord.dianStatus === "NOT_APPLICABLE")) && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleRetry(ord.id)}
                      disabled={retryingId === ord.id}
                    >
                      {retryingId === ord.id ? "Enviando..." : "Emitir / Reintentar"}
                    </Button>
                  )}
                  {isOwner &&
                    ord.dianStatus === "ISSUED" &&
                    !ord.dianCreditNoteCude && (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setNcTarget(ord)}
                      >
                        <FileX2 className="w-3.5 h-3.5" />
                        Nota Crédito
                      </Button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Modal
        open={!!ncTarget}
        onClose={() => setNcTarget(null)}
        title={`Nota Crédito · ${ncTarget?.dianNumber ?? ""}`}
      >
        <div className="space-y-3">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Se anulará electrónicamente la factura POS ante la DIAN mediante Nota Crédito (MATIAS API).
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              Motivo fiscal de anulación
            </label>
            <input
              value={ncReason}
              onChange={(e) => setNcReason(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
            />
          </div>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => setNcTarget(null)}
              className="flex-1"
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={handleCreditNote}
              disabled={submittingNc}
              className="flex-1"
            >
              {submittingNc ? "Emitiendo..." : "Emitir Nota Crédito"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
