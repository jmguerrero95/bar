import { useState } from "react";
import QRCode from "qrcode";
import {
  BarChart3,
  CheckCircle2,
  Edit3,
  Flame,
  Plus,
  Receipt,
  Sparkles,
  Ticket,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import api from "../../lib/api";
import { formatCop } from "../../lib/utils";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Modal } from "../../components/ui/Modal";
import { triggerHaptic } from "../../lib/haptics";
import {
  bogotaLocalToIso,
  formatBogotaDateTime,
  toBogotaDateTimeLocal,
  todayBogotaDateStr,
  type EventPnlReport,
  type EventTicketTierRow,
  type VenueEventRow,
} from "./types";

const STATUS_META: Record<
  VenueEventRow["status"],
  { label: string; tone: "info" | "success" | "neutral" | "danger" }
> = {
  PLANNED: { label: "Planificado", tone: "info" },
  ACTIVE: { label: "En Curso (Modo Evento)", tone: "success" },
  COMPLETED: { label: "Finalizado", tone: "neutral" },
  CANCELLED: { label: "Cancelado", tone: "danger" },
};

const SOURCE_LABELS: Record<string, string> = {
  BANK_TRANSFER: "Transferencia / Bancolombia",
  MAIN_SAFE: "Caja Principal",
  SHIFT_CASH: "Caja Turno",
  SUPPLIER_CREDIT: "Crédito Proveedor",
};

interface Props {
  events: VenueEventRow[];
  isOwner: boolean;
  onReload: () => Promise<void>;
}

export function EventsTab({ events, isOwner, onReload }: Props) {
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<VenueEventRow | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [startsLocal, setStartsLocal] = useState(`${todayBogotaDateStr()}T20:00`);
  const [endsLocal, setEndsLocal] = useState(`${todayBogotaDateStr()}T23:59`);
  const [maxCapacity, setMaxCapacity] = useState("250");
  const [vipMinOverride, setVipMinOverride] = useState("");
  const [vipDepositOverride, setVipDepositOverride] = useState("");
  const [coverCommOverride, setCoverCommOverride] = useState("");
  const [vipCommOverride, setVipCommOverride] = useState("");
  const [savingEvent, setSavingEvent] = useState(false);

  const [tierModalEvent, setTierModalEvent] = useState<VenueEventRow | null>(null);
  const [tierName, setTierName] = useState("");
  const [tierPrice, setTierPrice] = useState("30000");
  const [tierConsumable, setTierConsumable] = useState("0");
  const [tierQuota, setTierQuota] = useState("100");
  const [tierValidUntil, setTierValidUntil] = useState("");
  const [savingTier, setSavingTier] = useState(false);

  const [sellTarget, setSellTarget] = useState<{
    event: VenueEventRow;
    tier: EventTicketTierRow;
  } | null>(null);
  const [sellQty, setSellQty] = useState(1);
  const [sellMethod, setSellMethod] = useState<"CASH" | "NEQUI" | "CARD">("CASH");
  const [chargeToShift, setChargeToShift] = useState(true);
  const [sellCustomerName, setSellCustomerName] = useState("");
  const [selling, setSelling] = useState(false);
  const [issuedQr, setIssuedQr] = useState<
    { code: string; qrDataUrl: string; tierName: string; priceCop: number }[] | null
  >(null);

  const [pnlReport, setPnlReport] = useState<EventPnlReport | null>(null);
  const [loadingPnl, setLoadingPnl] = useState(false);

  const [expenseEvent, setExpenseEvent] = useState<VenueEventRow | null>(null);
  const [expConcept, setExpConcept] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expSource, setExpSource] = useState<
    "BANK_TRANSFER" | "MAIN_SAFE" | "SHIFT_CASH" | "SUPPLIER_CREDIT"
  >("BANK_TRANSFER");
  const [expRef, setExpRef] = useState("");
  const [savingExp, setSavingExp] = useState(false);

  function openCreateEvent() {
    const today = todayBogotaDateStr();
    setEditingEvent(null);
    setName("");
    setDescription("");
    setStartsLocal(`${today}T20:00`);
    setEndsLocal(`${today}T23:59`);
    setMaxCapacity("250");
    setVipMinOverride("");
    setVipDepositOverride("");
    setCoverCommOverride("");
    setVipCommOverride("");
    setEventModalOpen(true);
  }

  function openEditEvent(ev: VenueEventRow) {
    setEditingEvent(ev);
    setName(ev.name);
    setDescription(ev.description ?? "");
    setStartsLocal(toBogotaDateTimeLocal(ev.startsAt));
    setEndsLocal(toBogotaDateTimeLocal(ev.endsAt));
    setMaxCapacity(String(ev.maxCapacity));
    setVipMinOverride(
      ev.vipMinConsumptionOverrideCop != null
        ? String(ev.vipMinConsumptionOverrideCop)
        : "",
    );
    setVipDepositOverride(
      ev.vipDepositOverrideCop != null ? String(ev.vipDepositOverrideCop) : "",
    );
    setCoverCommOverride(
      ev.coverCommissionOverridePct != null
        ? String(ev.coverCommissionOverridePct)
        : "",
    );
    setVipCommOverride(
      ev.vipCommissionOverridePct != null ? String(ev.vipCommissionOverridePct) : "",
    );
    setEventModalOpen(true);
  }

  async function submitEvent() {
    if (!name.trim()) {
      toast.error("Ingresa el nombre del evento");
      return;
    }
    setSavingEvent(true);
    try {
      const startsAt = bogotaLocalToIso(startsLocal);
      const endsAt = bogotaLocalToIso(endsLocal);
      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        eventDate: startsAt,
        startsAt,
        endsAt,
        maxCapacity: Math.max(0, Math.trunc(Number(maxCapacity) || 0)),
        vipMinConsumptionOverrideCop: vipMinOverride.trim()
          ? Math.max(0, Math.trunc(Number(vipMinOverride) || 0))
          : null,
        vipDepositOverrideCop: vipDepositOverride.trim()
          ? Math.max(0, Math.trunc(Number(vipDepositOverride) || 0))
          : null,
        coverCommissionOverridePct: coverCommOverride.trim()
          ? Math.min(50, Math.max(0, Math.trunc(Number(coverCommOverride) || 0)))
          : null,
        vipCommissionOverridePct: vipCommOverride.trim()
          ? Math.min(50, Math.max(0, Math.trunc(Number(vipCommOverride) || 0)))
          : null,
      };
      if (editingEvent) {
        await api.patch(`/events/${editingEvent.id}`, payload);
        toast.success("Evento actualizado");
      } else {
        await api.post("/events", payload);
        toast.success("Evento creado");
      }
      setEventModalOpen(false);
      await onReload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el evento");
    } finally {
      setSavingEvent(false);
    }
  }

  async function handleStatusChange(
    ev: VenueEventRow,
    status: VenueEventRow["status"],
  ) {
    try {
      await api.patch(`/events/${ev.id}/status`, { status });
      triggerHaptic("success");
      toast.success(
        status === "ACTIVE"
          ? `Modo Evento activado: ${ev.name}`
          : status === "COMPLETED"
            ? `Evento finalizado: ${ev.name}`
            : `Estado actualizado`,
      );
      await onReload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cambiar el estado");
    }
  }

  async function submitTier() {
    if (!tierModalEvent) return;
    if (!tierName.trim()) {
      toast.error("Ingresa el nombre de la localidad");
      return;
    }
    const priceCop = Math.max(0, Math.trunc(Number(tierPrice) || 0));
    const consumableCop = Math.max(0, Math.trunc(Number(tierConsumable) || 0));
    if (consumableCop > priceCop) {
      toast.error("El saldo consumible no puede superar el precio");
      return;
    }
    setSavingTier(true);
    try {
      await api.post(`/events/${tierModalEvent.id}/tiers`, {
        name: tierName.trim(),
        priceCop,
        consumableCop,
        quota: Math.max(0, Math.trunc(Number(tierQuota) || 0)),
        validUntil: tierValidUntil ? bogotaLocalToIso(tierValidUntil) : null,
      });
      toast.success("Localidad agregada");
      setTierName("");
      setTierConsumable("0");
      setTierModalEvent(null);
      await onReload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error creando localidad");
    } finally {
      setSavingTier(false);
    }
  }

  async function submitSellTicket() {
    if (!sellTarget) return;
    setSelling(true);
    try {
      const res = await api.post(`/events/${sellTarget.event.id}/tickets`, {
        ticketTierId: sellTarget.tier.id,
        quantity: sellQty,
        paymentMethod: sellMethod,
        chargeToShift,
        customerName: sellCustomerName.trim() || undefined,
      });
      const data = res.data as {
        tickets: { code: string; faceValueCop: number }[];
        tierName: string;
        totalCollectedCop: number;
      };
      const withQr = await Promise.all(
        data.tickets.map(async (t) => ({
          code: t.code,
          qrDataUrl: await QRCode.toDataURL(t.code, { width: 180, margin: 1 }),
          tierName: data.tierName,
          priceCop: t.faceValueCop,
        })),
      );
      triggerHaptic("success");
      toast.success(
        `${withQr.length} boleta(s) emitidas · ${formatCop(data.totalCollectedCop)}`,
      );
      setSellTarget(null);
      setSellCustomerName("");
      setSellQty(1);
      setIssuedQr(withQr);
      await onReload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo emitir boleta");
    } finally {
      setSelling(false);
    }
  }

  async function openPnl(ev: VenueEventRow) {
    setLoadingPnl(true);
    try {
      const res = await api.get(`/events/${ev.id}/pnl`);
      setPnlReport(res.data as EventPnlReport);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando P&L del evento");
    } finally {
      setLoadingPnl(false);
    }
  }

  async function submitExpense() {
    if (!expenseEvent) return;
    const amountCop = Math.trunc(Number(expAmount) || 0);
    if (!expConcept.trim() || amountCop <= 0) {
      toast.error("Ingresa concepto y valor válido");
      return;
    }
    setSavingExp(true);
    try {
      await api.post("/event-expenses", {
        eventId: expenseEvent.id,
        concept: expConcept.trim(),
        amountCop,
        paymentSource: expSource,
        reference: expRef.trim() || undefined,
      });
      toast.success("Gasto de producción registrado");
      setExpenseEvent(null);
      setExpConcept("");
      setExpAmount("");
      setExpRef("");
      await onReload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo registrar el gasto");
    } finally {
      setSavingExp(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Planifica fechas especiales con boletería, mínimos VIP por evento y cálculo real de utilidad (P&amp;L).
        </p>
        {isOwner && (
          <Button onClick={openCreateEvent}>
            <Plus className="w-4 h-4" />
            Nuevo Evento
          </Button>
        )}
      </div>

      {events.length === 0 ? (
        <Card className="p-10 text-center space-y-2">
          <Sparkles className="w-8 h-8 text-amber-500 mx-auto" />
          <div className="font-semibold">Sin eventos programados</div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Crea un evento para vender preventas, listas RRPP gratis hasta hora límite o cambiar precios de palcos VIP esa noche.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {events.map((ev) => {
            const st = STATUS_META[ev.status];
            return (
              <Card key={ev.id} className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold">{ev.name}</h3>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap gap-3">
                      <span>Inicio: {formatBogotaDateTime(ev.startsAt)}</span>
                      <span>Fin: {formatBogotaDateTime(ev.endsAt)}</span>
                      {ev.maxCapacity > 0 && (
                        <span className="tabular-nums">
                          Aforo: {ev.currentOccupancy} / {ev.maxCapacity}
                        </span>
                      )}
                      {ev.vipMinConsumptionOverrideCop != null && (
                        <span className="text-amber-600 dark:text-amber-400 font-medium tabular-nums">
                          VIP Mínimo Evento: {formatCop(ev.vipMinConsumptionOverrideCop)}
                        </span>
                      )}
                    </div>
                    {ev.description && (
                      <p className="text-xs text-zinc-600 dark:text-zinc-300 pt-1">
                        {ev.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {isOwner && ev.status === "PLANNED" && (
                      <Button
                        size="sm"
                        onClick={() => handleStatusChange(ev, "ACTIVE")}
                      >
                        <Flame className="w-4 h-4" />
                        Activar Modo Evento
                      </Button>
                    )}
                    {isOwner && ev.status === "ACTIVE" && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleStatusChange(ev, "COMPLETED")}
                      >
                        Finalizar Evento
                      </Button>
                    )}
                    {isOwner && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setTierModalEvent(ev)}
                        >
                          <Ticket className="w-4 h-4" />
                          + Localidad
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setExpenseEvent(ev)}
                        >
                          <Receipt className="w-4 h-4" />
                          + Gasto
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openPnl(ev)}
                          disabled={loadingPnl}
                        >
                          <BarChart3 className="w-4 h-4" />
                          Rentabilidad (P&amp;L)
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openEditEvent(ev)}
                        >
                          <Edit3 className="w-4 h-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {/* Ticket Tiers */}
                {ev.ticketTiers.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200 dark:border-zinc-800">
                    {ev.ticketTiers.map((tier) => {
                      const soldOut = tier.quota > 0 && tier.soldCount >= tier.quota;
                      return (
                        <div
                          key={tier.id}
                          className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60 p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-sm flex items-center gap-1.5">
                              <span className="truncate">{tier.name}</span>
                              {tier.consumableCop > 0 && (
                                <Badge tone="warning">Consumible</Badge>
                              )}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5">
                              {tier.priceCop === 0
                                ? "Lista Gratis"
                                : formatCop(tier.priceCop)}
                              {tier.consumableCop > 0
                                ? ` (${formatCop(tier.consumableCop)} cons.)`
                                : " (Solo entrada)"}
                            </div>
                            <div className="text-[11px] text-zinc-500 tabular-nums mt-0.5 flex items-center gap-2">
                              <span className="inline-flex items-center gap-1">
                                <Users className="w-3 h-3" />
                                {tier.soldCount}
                                {tier.quota > 0 ? ` / ${tier.quota}` : " emitidas"}
                              </span>
                              {tier.validUntil && (
                                <span>Hasta {formatBogotaDateTime(tier.validUntil)}</span>
                              )}
                            </div>
                          </div>
                          {ev.status !== "COMPLETED" && ev.status !== "CANCELLED" && (
                            <Button
                              size="sm"
                              disabled={!tier.isActive || soldOut}
                              onClick={() => {
                                setSellTarget({ event: ev, tier });
                                setSellQty(1);
                                setChargeToShift(ev.status === "ACTIVE");
                              }}
                            >
                              {soldOut ? "Agotado" : "Emitir"}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Event Modal */}
      <Modal
        open={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title={editingEvent ? "Editar Evento" : "Nuevo Evento Especial"}
        className="max-w-lg"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Nombre del evento *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Noche de Crossover + DJ Invitado"
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Descripción / Notas</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Temática, dress code o notas de producción"
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Inicio (Bogotá)</label>
              <input
                type="datetime-local"
                value={startsLocal}
                onChange={(e) => setStartsLocal(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Fin (Bogotá)</label>
              <input
                type="datetime-local"
                value={endsLocal}
                onChange={(e) => setEndsLocal(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Aforo máximo</label>
              <input
                type="number"
                min={0}
                value={maxCapacity}
                onChange={(e) => setMaxCapacity(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Mínimo VIP evento</label>
              <input
                type="number"
                min={0}
                value={vipMinOverride}
                onChange={(e) => setVipMinOverride(e.target.value)}
                placeholder="Sin override"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Abono VIP evento</label>
              <input
                type="number"
                min={0}
                value={vipDepositOverride}
                onChange={(e) => setVipDepositOverride(e.target.value)}
                placeholder="Sin override"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">% RRPP Boletería</label>
              <input
                type="number"
                min={0}
                max={50}
                value={coverCommOverride}
                onChange={(e) => setCoverCommOverride(e.target.value)}
                placeholder="Defecto promotor"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">% RRPP Palcos VIP</label>
              <input
                type="number"
                min={0}
                max={50}
                value={vipCommOverride}
                onChange={(e) => setVipCommOverride(e.target.value)}
                placeholder="Defecto promotor"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEventModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submitEvent} disabled={savingEvent}>
              {savingEvent ? "Guardando..." : editingEvent ? "Guardar Cambios" : "Crear Evento"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add Ticket Tier Modal */}
      <Modal
        open={!!tierModalEvent}
        onClose={() => setTierModalEvent(null)}
        title={`Nueva Localidad · ${tierModalEvent?.name ?? ""}`}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Nombre *</label>
            <input
              value={tierName}
              onChange={(e) => setTierName(e.target.value)}
              placeholder="Ej. Preventa, General, VIP, Lista RRPP"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Precio (COP)</label>
              <input
                type="number"
                min={0}
                value={tierPrice}
                onChange={(e) => setTierPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Saldo consumible (COP)</label>
              <input
                type="number"
                min={0}
                value={tierConsumable}
                onChange={(e) => setTierConsumable(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Cupo (0 = ilimitado)</label>
              <input
                type="number"
                min={0}
                value={tierQuota}
                onChange={(e) => setTierQuota(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Válida hasta (opcional)</label>
              <input
                type="datetime-local"
                value={tierValidUntil}
                onChange={(e) => setTierValidUntil(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setTierModalEvent(null)}>
              Cancelar
            </Button>
            <Button onClick={submitTier} disabled={savingTier}>
              {savingTier ? "Guardando..." : "Crear Localidad"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Sell / Issue Ticket Modal */}
      <Modal
        open={!!sellTarget}
        onClose={() => setSellTarget(null)}
        title={`Emitir Boleta · ${sellTarget?.tier.name ?? ""}`}
      >
        {sellTarget && (
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-100 dark:bg-zinc-900 p-3 flex items-center justify-between">
              <span className="text-sm font-medium">{sellTarget.event.name}</span>
              <span className="font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {sellTarget.tier.priceCop === 0
                  ? "Gratis"
                  : formatCop(sellTarget.tier.priceCop * sellQty)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Cantidad</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={sellQty}
                  onChange={(e) =>
                    setSellQty(Math.min(20, Math.max(1, Math.trunc(Number(e.target.value) || 1))))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Medio de pago</label>
                <select
                  value={sellMethod}
                  onChange={(e) =>
                    setSellMethod(e.target.value as "CASH" | "NEQUI" | "CARD")
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
                >
                  <option value="CASH">Efectivo</option>
                  <option value="NEQUI">Nequi</option>
                  <option value="CARD">Datáfono</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Invitado / Cliente (opcional)</label>
              <input
                value={sellCustomerName}
                onChange={(e) => setSellCustomerName(e.target.value)}
                placeholder="Nombre del asistente"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={chargeToShift}
                onChange={(e) => setChargeToShift(e.target.checked)}
                className="rounded border-zinc-500"
              />
              <span>Registrar dinero en el turno de caja abierto (desmarca para preventa fuera de turno)</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setSellTarget(null)}>
                Cancelar
              </Button>
              <Button onClick={submitSellTicket} disabled={selling}>
                {selling ? "Emitiendo..." : "Generar Boleta QR"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Issued QR Modal */}
      <Modal
        open={!!issuedQr}
        onClose={() => setIssuedQr(null)}
        title="Boletas Emitidas"
      >
        {issuedQr && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-emerald-500 text-sm font-semibold">
              <CheckCircle2 className="w-5 h-5" />
              <span>QR único de ingreso listo para puerta</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-80 overflow-y-auto">
              {issuedQr.map((t) => (
                <div
                  key={t.code}
                  className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 text-center space-y-1"
                >
                  <img src={t.qrDataUrl} alt={t.code} className="w-28 h-28 mx-auto rounded bg-white p-1" />
                  <div className="font-mono font-bold text-sm">{t.code}</div>
                  <div className="text-xs text-zinc-500">{t.tierName}</div>
                </div>
              ))}
            </div>
            <Button onClick={() => setIssuedQr(null)} className="w-full">
              Cerrar
            </Button>
          </div>
        )}
      </Modal>

      {/* Event Expense Modal */}
      <Modal
        open={!!expenseEvent}
        onClose={() => setExpenseEvent(null)}
        title={`Gasto de Evento · ${expenseEvent?.name ?? ""}`}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Concepto *</label>
            <input
              value={expConcept}
              onChange={(e) => setExpConcept(e.target.value)}
              placeholder="Ej. Alquiler sonido, luces, publicidad pauta"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Valor (COP) *</label>
              <input
                type="number"
                min={1000}
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Origen pago</label>
              <select
                value={expSource}
                onChange={(e) =>
                  setExpSource(
                    e.target.value as
                      | "BANK_TRANSFER"
                      | "MAIN_SAFE"
                      | "SHIFT_CASH"
                      | "SUPPLIER_CREDIT",
                  )
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                {Object.entries(SOURCE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Comprobante / Referencia</label>
            <input
              value={expRef}
              onChange={(e) => setExpRef(e.target.value)}
              placeholder="Opcional"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setExpenseEvent(null)}>
              Cancelar
            </Button>
            <Button onClick={submitExpense} disabled={savingExp}>
              {savingExp ? "Guardando..." : "Registrar Gasto"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Real P&L Modal */}
      <Modal
        open={!!pnlReport}
        onClose={() => setPnlReport(null)}
        title={`Rentabilidad Real (P&L) · ${pnlReport?.event.name ?? ""}`}
        className="max-w-2xl"
      >
        {pnlReport && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3">
                <div className="text-[11px] text-zinc-500">Ingresos Netos</div>
                <div className="text-base font-bold tabular-nums text-emerald-500">
                  {formatCop(pnlReport.summary.netRevenueCop)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3">
                <div className="text-[11px] text-zinc-500">Costo Barra (COGS)</div>
                <div className="text-base font-bold tabular-nums text-rose-500">
                  -{formatCop(pnlReport.summary.ordersCogsCop)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3">
                <div className="text-[11px] text-zinc-500">Artistas + Prod + RRPP</div>
                <div className="text-base font-bold tabular-nums text-rose-500">
                  -{formatCop(pnlReport.summary.totalExpensesCop)}
                </div>
              </div>
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                <div className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                  Utilidad Neta Real
                </div>
                <div
                  className={`text-base font-bold tabular-nums ${
                    pnlReport.summary.netProfitCop >= 0
                      ? "text-emerald-500"
                      : "text-rose-500"
                  }`}
                >
                  {formatCop(pnlReport.summary.netProfitCop)}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 text-xs space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span className="text-zinc-500">Ventas barra &amp; mesas ({pnlReport.summary.ordersCount} comandas):</span>
                <span className="font-semibold">{formatCop(pnlReport.summary.ordersSalesCop)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">
                  Boletería bruta ({pnlReport.summary.ticketsSoldCount} vendidas / {pnlReport.summary.attendanceCount} ingresos puerta):
                </span>
                <span className="font-semibold">{formatCop(pnlReport.summary.ticketsRevenueCop)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Descuento saldo consumible redimido en barra:</span>
                <span>-{formatCop(pnlReport.summary.ticketsRedeemedCop)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Talento / Artistas (acordado vs abonado):</span>
                <span>
                  {formatCop(pnlReport.summary.effectiveTalentCostCop)} (abonado {formatCop(pnlReport.summary.talentPaidCop)})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Otros gastos de producción:</span>
                <span>{formatCop(pnlReport.summary.productionExpensesCop)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Comisiones promotores RRPP:</span>
                <span>{formatCop(pnlReport.summary.promoterCommissionsCop)}</span>
              </div>
            </div>

            {pnlReport.ticketsByTier.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-zinc-500">Desglose por Localidad</div>
                <div className="space-y-1">
                  {pnlReport.ticketsByTier.map((t) => (
                    <div
                      key={t.tierId}
                      className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 tabular-nums"
                    >
                      <span className="font-medium">{t.name}</span>
                      <span>
                        {t.sold} vendidas · {t.checkedIn} en puerta ·{" "}
                        <strong>{formatCop(t.revenueCop)}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <Button onClick={() => setPnlReport(null)} className="w-full">
              Cerrar Reporte
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
