import { useCallback, useEffect, useState } from "react";
import { CreditCard, MessageCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import type { SubscriptionPaymentMethod } from "@app/shared";
import platformApi, {
  BILLING_CYCLE_LABELS,
  PLAN_LABELS,
  type PlatformTenant,
  type SubscriptionPaymentRow,
} from "../../../lib/platformApi";
import { formatCop } from "../../../lib/utils";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Modal } from "../../../components/ui/Modal";
import { formatDate, INPUT_CLASS, LABEL_CLASS } from "./platformHelpers";

const METHOD_LABELS: Record<SubscriptionPaymentMethod, string> = {
  TRANSFER: "Transferencia",
  NEQUI: "Nequi / Daviplata",
  CARD: "Tarjeta",
  CASH: "Efectivo",
  OTHER: "Otro",
};

export function TenantBillingModal({
  tenant,
  onClose,
  onPaid,
}: {
  tenant: PlatformTenant;
  onClose: () => void;
  onPaid: () => void;
}) {
  const [payments, setPayments] = useState<SubscriptionPaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [periodDays, setPeriodDays] = useState(30);
  const [amountCop, setAmountCop] = useState(
    String(tenant.effectiveMonthlyCop || 0),
  );
  const [method, setMethod] = useState<SubscriptionPaymentMethod>("TRANSFER");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [activateTenant, setActivateTenant] = useState(true);
  const [extendSubscription, setExtendSubscription] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await platformApi.get(`/tenants/${tenant.id}/payments`);
      setPayments((res.data ?? []) as SubscriptionPaymentRow[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando pagos");
    } finally {
      setLoading(false);
    }
  }, [tenant.id]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  function applyPreset(days: number, months: number) {
    setPeriodDays(days);
    if (tenant.effectiveMonthlyCop > 0) {
      setAmountCop(String(tenant.effectiveMonthlyCop * months));
    }
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    const amount = Math.trunc(Number(amountCop) || 0);
    if (amount <= 0) {
      toast.error("Ingresa un valor válido mayor a $0 COP");
      return;
    }
    setSubmitting(true);
    try {
      await platformApi.post(`/tenants/${tenant.id}/payments`, {
        amountCop: amount,
        periodDays,
        method,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
        activateTenant,
        extendSubscription,
      });
      toast.success(
        `Pago de ${formatCop(amount)} registrado y suscripción actualizada`,
      );
      setReference("");
      setNotes("");
      await loadPayments();
      onPaid();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo registrar el pago",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function buildWhatsAppReceipt(p: SubscriptionPaymentRow): string | null {
    const phone = tenant.billingContactPhone?.replace(/\D/g, "");
    if (!phone) return null;
    const normalized = phone.startsWith("57") ? phone : `57${phone}`;
    const expStr = new Date(p.periodEnd).toLocaleDateString("es-CO", {
      timeZone: "America/Bogota",
    });
    const msg = encodeURIComponent(
      `Hola ${tenant.billingContactName || tenant.name}, confirmamos el pago de tu suscripción NightFlow POS por ${formatCop(p.amountCop)} (${METHOD_LABELS[p.method]}${p.reference ? ` · Ref: ${p.reference}` : ""}). Nueva vigencia hasta el ${expStr}. ¡Gracias!`,
    );
    return `https://wa.me/${normalized}?text=${msg}`;
  }

  return (
    <Modal
      open={true}
      onClose={onClose}
      title={`Facturación y Pagos · ${tenant.name}`}
      className="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm">
                {tenant.customPlanLabel || PLAN_LABELS[tenant.planType]}
              </span>
              <Badge tone="warning">
                {BILLING_CYCLE_LABELS[tenant.billingCycle]}
              </Badge>
            </div>
            <div className="text-zinc-500 mt-0.5 tabular-nums">
              Tarifa pactada: <strong>{formatCop(tenant.effectiveMonthlyCop)}/mes</strong>
              {tenant.billingContactPhone
                ? ` · Tel: ${tenant.billingContactPhone}`
                : ""}
            </div>
          </div>
          <div className="text-right">
            <div className="text-zinc-500">Vence actualmente</div>
            <div className="font-semibold">{formatDate(tenant.subscriptionEndsAt)}</div>
          </div>
        </div>

        <form onSubmit={submitPayment} className="space-y-3 border-b border-slate-200 dark:border-zinc-800 pb-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500 flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5 text-amber-500" />
            Registrar Pago / Renovación
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { label: "1 Mes (30d)", days: 30, months: 1 },
              { label: "3 Meses (90d)", days: 90, months: 3 },
              { label: "1 Año (365d)", days: 365, months: 12 },
            ].map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => applyPreset(opt.days, opt.months)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  periodDays === opt.days
                    ? "bg-amber-500 text-slate-950 border-amber-500"
                    : "border-slate-200 dark:border-zinc-700"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className={LABEL_CLASS}>Valor cobrado (COP) *</label>
              <input
                type="number"
                min={1000}
                className={`${INPUT_CLASS} tabular-nums`}
                value={amountCop}
                onChange={(e) => setAmountCop(e.target.value)}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Días de vigencia</label>
              <input
                type="number"
                min={1}
                max={730}
                className={`${INPUT_CLASS} tabular-nums`}
                value={periodDays}
                onChange={(e) =>
                  setPeriodDays(Math.max(1, Math.trunc(Number(e.target.value) || 30)))
                }
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Medio de pago</label>
              <select
                className={INPUT_CLASS}
                value={method}
                onChange={(e) => setMethod(e.target.value as SubscriptionPaymentMethod)}
              >
                {Object.entries(METHOD_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className={LABEL_CLASS}>Referencia / Comprobante</label>
              <input
                className={INPUT_CLASS}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Ej. CUS Bancolombia #8821"
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Notas internas</label>
              <input
                className={INPUT_CLASS}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Opcional"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={extendSubscription}
                onChange={(e) => setExtendSubscription(e.target.checked)}
              />
              <span>Extender fecha de vencimiento (+{periodDays} días)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={activateTenant}
                onChange={(e) => setActivateTenant(e.target.checked)}
              />
              <span>Activar local automáticamente</span>
            </label>
          </div>

          <Button type="submit" disabled={submitting} className="w-full sm:w-auto">
            <Plus className="w-4 h-4" />
            {submitting ? "Registrando..." : "Registrar Pago"}
          </Button>
        </form>

        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Historial de Pagos ({payments.length})
          </div>
          {loading ? (
            <div className="text-xs text-zinc-500 py-4 text-center">Cargando historial...</div>
          ) : payments.length === 0 ? (
            <div className="text-xs text-zinc-500 py-4 text-center">
              Aún no hay pagos registrados para este establecimiento.
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {payments.map((p) => {
                const waUrl = buildWhatsAppReceipt(p);
                return (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-sm tabular-nums text-emerald-500">
                        {formatCop(p.amountCop)}{" "}
                        <span className="text-xs font-normal text-zinc-500">
                          · {METHOD_LABELS[p.method]} (+{p.periodDays}d)
                        </span>
                      </div>
                      <div className="text-zinc-500">
                        Pagado: {formatDate(p.paidAt)} · Vigencia hasta:{" "}
                        {formatDate(p.periodEnd)}
                        {p.reference ? ` · Ref: ${p.reference}` : ""}
                      </div>
                    </div>
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Comprobante WA
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
