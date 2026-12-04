import { useState } from "react";
import {
  CalendarClock,
  DollarSign,
  MessageCircle,
  Mic2,
  Plus,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import type { BookingStatus, TalentCategory } from "@app/shared";
import api from "../../lib/api";
import { formatCop } from "../../lib/utils";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Modal } from "../../components/ui/Modal";
import {
  bogotaLocalToIso,
  formatBogotaDateTime,
  toBogotaDateTimeLocal,
  todayBogotaDateStr,
  type TalentBookingRow,
  type VenueEventRow,
} from "./types";

const CATEGORY_LABELS: Record<TalentCategory, string> = {
  DJ: "DJ",
  SINGER: "Cantante",
  BAND: "Banda / Agrupación",
  LIVE_SHOW: "Show en Vivo",
  HOST: "Animador / MC",
  OTHER: "Otro",
};

const BOOKING_STATUS_META: Record<
  BookingStatus,
  { label: string; tone: "neutral" | "info" | "success" | "danger" }
> = {
  DRAFT: { label: "Borrador", tone: "neutral" },
  CONFIRMED: { label: "Confirmado", tone: "info" },
  PERFORMED: { label: "Presentado", tone: "success" },
  CANCELLED: { label: "Cancelado", tone: "danger" },
};

interface Props {
  talent: TalentBookingRow[];
  events: VenueEventRow[];
  isOwner: boolean;
  onReload: () => Promise<void>;
}

export function TalentTab({ talent, events, isOwner, onReload }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TalentBookingRow | null>(null);
  const [artistName, setArtistName] = useState("");
  const [category, setCategory] = useState<TalentCategory>("DJ");
  const [eventId, setEventId] = useState("");
  const [startsLocal, setStartsLocal] = useState(`${todayBogotaDateStr()}T22:00`);
  const [soundcheckLocal, setSoundcheckLocal] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [agreedFeeCop, setAgreedFeeCop] = useState("500000");
  const [riderNotes, setRiderNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const [payTarget, setPayTarget] = useState<TalentBookingRow | null>(null);
  const [payConcept, setPayConcept] = useState("Abono / Anticipo Artista");
  const [payAmount, setPayAmount] = useState("");
  const [paySource, setPaySource] = useState<
    "BANK_TRANSFER" | "MAIN_SAFE" | "SHIFT_CASH" | "SUPPLIER_CREDIT"
  >("BANK_TRANSFER");
  const [payRef, setPayRef] = useState("");
  const [paying, setPaying] = useState(false);

  function openCreate() {
    setEditing(null);
    setArtistName("");
    setCategory("DJ");
    setEventId("");
    setStartsLocal(`${todayBogotaDateStr()}T22:00`);
    setSoundcheckLocal("");
    setContactName("");
    setContactPhone("");
    setAgreedFeeCop("500000");
    setRiderNotes("");
    setModalOpen(true);
  }

  function openEdit(item: TalentBookingRow) {
    setEditing(item);
    setArtistName(item.artistName);
    setCategory(item.category);
    setEventId(item.eventId ?? "");
    setStartsLocal(toBogotaDateTimeLocal(item.startsAt));
    setSoundcheckLocal(toBogotaDateTimeLocal(item.soundcheckAt));
    setContactName(item.contactName ?? "");
    setContactPhone(item.contactPhone ?? "");
    setAgreedFeeCop(String(item.agreedFeeCop));
    setRiderNotes(item.riderNotes ?? "");
    setModalOpen(true);
  }

  async function submitTalent() {
    if (!artistName.trim()) {
      toast.error("Ingresa el nombre del artista o DJ");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        artistName: artistName.trim(),
        category,
        eventId: eventId || null,
        startsAt: bogotaLocalToIso(startsLocal),
        soundcheckAt: soundcheckLocal ? bogotaLocalToIso(soundcheckLocal) : null,
        contactName: contactName.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        agreedFeeCop: Math.max(0, Math.trunc(Number(agreedFeeCop) || 0)),
        riderNotes: riderNotes.trim() || undefined,
      };
      if (editing) {
        await api.patch(`/talent/${editing.id}`, payload);
        toast.success("Artista actualizado");
      } else {
        await api.post("/talent", payload);
        toast.success("Artista agendado");
      }
      setModalOpen(false);
      await onReload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error guardando artista");
    } finally {
      setSaving(false);
    }
  }

  async function submitPayment() {
    if (!payTarget) return;
    const amountCop = Math.trunc(Number(payAmount) || 0);
    if (!payConcept.trim() || amountCop <= 0) {
      toast.error("Ingresa un concepto y monto válido");
      return;
    }
    setPaying(true);
    try {
      await api.post("/event-expenses", {
        talentBookingId: payTarget.id,
        eventId: payTarget.eventId ?? undefined,
        concept: payConcept.trim(),
        amountCop,
        paymentSource: paySource,
        reference: payRef.trim() || undefined,
      });
      toast.success(`Abono registrado a ${payTarget.artistName}`);
      setPayTarget(null);
      setPayAmount("");
      setPayRef("");
      await onReload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error registrando abono");
    } finally {
      setPaying(false);
    }
  }

  async function sendTelegramReminder(item: TalentBookingRow) {
    try {
      const res = await api.post(`/talent/${item.id}/notify-telegram`, {});
      const data = res.data as { ok: boolean; message: string };
      if (data.ok) toast.success(data.message);
      else toast.warning(data.message);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error enviando recordatorio");
    }
  }

  function buildWhatsAppUrl(item: TalentBookingRow): string | null {
    if (!item.contactPhone) return null;
    const digits = item.contactPhone.replace(/\D/g, "");
    if (!digits) return null;
    const normalized = digits.startsWith("57") ? digits : `57${digits}`;
    const msg = encodeURIComponent(
      `Hola ${item.contactName || item.artistName}, confirmamos tu presentación el ${formatBogotaDateTime(item.startsAt)}. ¡Nos vemos en el local!`,
    );
    return `https://wa.me/${normalized}?text=${msg}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Agenda cronológica de DJs, cantantes y shows con honorarios, abonos fuera de turno y contacto directo.
        </p>
        {isOwner && (
          <Button onClick={openCreate}>
            <Plus className="w-4 h-4" />
            Agendar Artista / DJ
          </Button>
        )}
      </div>

      {talent.length === 0 ? (
        <Card className="p-10 text-center space-y-2">
          <Mic2 className="w-8 h-8 text-amber-500 mx-auto" />
          <div className="font-semibold">Agenda sin artistas registrados</div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Registra DJs residentes, artistas invitados, horarios de prueba de sonido y saldos pendientes por pagar.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {talent.map((item) => {
            const st = BOOKING_STATUS_META[item.status];
            const pendingCop = Math.max(0, item.agreedFeeCop - item.paidCop);
            const waUrl = buildWhatsAppUrl(item);
            return (
              <Card key={item.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-base">{item.artistName}</h3>
                      <Badge tone="warning">{CATEGORY_LABELS[item.category]}</Badge>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 text-amber-500" />
                      <span>{formatBogotaDateTime(item.startsAt)}</span>
                      {item.event && (
                        <span className="text-amber-600 dark:text-amber-400 font-medium">
                          · {item.event.name}
                        </span>
                      )}
                    </div>
                    {item.soundcheckAt && (
                      <div className="text-[11px] text-zinc-500 mt-0.5">
                        Prueba de sonido: {formatBogotaDateTime(item.soundcheckAt)}
                      </div>
                    )}
                  </div>
                  {isOwner && (
                    <Button size="sm" variant="ghost" onClick={() => openEdit(item)}>
                      Editar
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 dark:bg-zinc-900 p-2.5 text-xs tabular-nums">
                  <div>
                    <div className="text-zinc-500">Acordado</div>
                    <div className="font-bold">{formatCop(item.agreedFeeCop)}</div>
                  </div>
                  <div>
                    <div className="text-zinc-500">Abonado</div>
                    <div className="font-bold text-emerald-500">{formatCop(item.paidCop)}</div>
                  </div>
                  <div>
                    <div className="text-zinc-500">Saldo</div>
                    <div className="font-bold text-amber-500">{formatCop(pendingCop)}</div>
                  </div>
                </div>

                {(item.contactName || item.contactPhone || item.riderNotes) && (
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 space-y-0.5">
                    {(item.contactName || item.contactPhone) && (
                      <div>
                        Contacto: {item.contactName ?? ""} {item.contactPhone ?? ""}
                      </div>
                    )}
                    {item.riderNotes && <div>Rider / Notas: {item.riderNotes}</div>}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {waUrl && (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 transition"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                  )}
                  {isOwner && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setPayTarget(item);
                          setPayAmount(String(pendingCop > 0 ? pendingCop : ""));
                        }}
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        Registrar Abono
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => sendTelegramReminder(item)}
                      >
                        <Send className="w-3.5 h-3.5" />
                        Telegram
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Talent Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Editar Artista / DJ" : "Agendar Artista / DJ"}
        className="max-w-lg"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Artista / DJ *</label>
              <input
                value={artistName}
                onChange={(e) => setArtistName(e.target.value)}
                placeholder="Ej. DJ Kairo"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Categoría</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TalentCategory)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Fecha y hora presentación</label>
              <input
                type="datetime-local"
                value={startsLocal}
                onChange={(e) => setStartsLocal(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Prueba de sonido (opcional)</label>
              <input
                type="datetime-local"
                value={soundcheckLocal}
                onChange={(e) => setSoundcheckLocal(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Evento asociado (opcional)</label>
              <select
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="">Fecha normal sin evento</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Tarifa acordada (COP)</label>
              <input
                type="number"
                min={0}
                value={agreedFeeCop}
                onChange={(e) => setAgreedFeeCop(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Nombre contacto / Manager</label>
              <input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Ej. Carlos Manager"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">WhatsApp / Celular</label>
              <input
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="3001234567"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-zinc-500 mb-1">Rider técnico / Notas</label>
            <input
              value={riderNotes}
              onChange={(e) => setRiderNotes(e.target.value)}
              placeholder="Ej. Pioneer CDJ-3000, botella cortesía camerino"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submitTalent} disabled={saving}>
              {saving ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Pay Talent Advance Modal */}
      <Modal
        open={!!payTarget}
        onClose={() => setPayTarget(null)}
        title={`Registrar Abono · ${payTarget?.artistName ?? ""}`}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Concepto</label>
            <input
              value={payConcept}
              onChange={(e) => setPayConcept(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Monto (COP)</label>
              <input
                type="number"
                min={1000}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Origen pago</label>
              <select
                value={paySource}
                onChange={(e) =>
                  setPaySource(
                    e.target.value as
                      | "BANK_TRANSFER"
                      | "MAIN_SAFE"
                      | "SHIFT_CASH"
                      | "SUPPLIER_CREDIT",
                  )
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="BANK_TRANSFER">Transferencia / Bancolombia</option>
                <option value="MAIN_SAFE">Caja Principal</option>
                <option value="SHIFT_CASH">Efectivo Turno</option>
                <option value="SUPPLIER_CREDIT">Por Pagar</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Referencia / Comprobante</label>
            <input
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="Opcional"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPayTarget(null)}>
              Cancelar
            </Button>
            <Button onClick={submitPayment} disabled={paying}>
              {paying ? "Registrando..." : "Guardar Abono"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
