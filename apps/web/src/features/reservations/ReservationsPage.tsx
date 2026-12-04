import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  BookmarkCheck,
  Calendar,
  Check,
  DoorOpen,
  MessageCircle,
  Plus,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { ReservationStatus } from "@app/shared";
import api from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { formatCop } from "../../lib/utils";
import { triggerHaptic } from "../../lib/haptics";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Modal } from "../../components/ui/Modal";
import { PageLoader } from "../../components/ui/Skeleton";
import {
  bogotaLocalToIso,
  formatBogotaDateTime,
  todayBogotaDateStr,
  type VenueEventRow,
} from "../events/types";

interface TableOption {
  id: string;
  name: string;
  number: number;
  zone: string;
  status: "FREE" | "OCCUPIED" | "PAYING";
  isVip: boolean;
}

interface PromoterOption {
  id: string;
  name: string;
}

interface ReservationRow {
  id: string;
  customerName: string;
  customerPhone: string;
  customerDoc: string | null;
  partySize: number;
  reservedFor: string;
  expiresAt: string | null;
  depositCop: number;
  depositMethod: string | null;
  depositPaid: boolean;
  status: ReservationStatus;
  notes: string | null;
  tableId: string | null;
  eventId: string | null;
  promoterId: string | null;
  orderId: string | null;
  table?: { id: string; name: string; number: number; zone: string; isVip: boolean } | null;
  event?: { id: string; name: string; status: string } | null;
  promoter?: { id: string; name: string } | null;
  order?: { id: string; orderNumber: number; status: string } | null;
}

const STATUS_BADGE: Record<
  ReservationStatus,
  { label: string; tone: "warning" | "info" | "success" | "danger" | "neutral" }
> = {
  PENDING: { label: "Pendiente", tone: "warning" },
  CONFIRMED: { label: "Confirmada", tone: "info" },
  SEATED: { label: "En Mesa", tone: "success" },
  NO_SHOW: { label: "No-Show", tone: "danger" },
  CANCELLED: { label: "Cancelada", tone: "neutral" },
};

export default function ReservationsPage() {
  const { user, hasFeature } = useAuth();
  const { activeBranchId } = useBranch();
  const navigate = useNavigate();
  const canEdit = user?.role === "OWNER" || user?.role === "CASHIER";
  const nightclubEnabled = hasFeature("nightclub");

  const [dateFilter, setDateFilter] = useState(todayBogotaDateStr());
  const [showAllDates, setShowAllDates] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [reservations, setReservations] = useState<ReservationRow[]>([]);
  const [tables, setTables] = useState<TableOption[]>([]);
  const [events, setEvents] = useState<VenueEventRow[]>([]);
  const [promoters, setPromoters] = useState<PromoterOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [partySize, setPartySize] = useState("4");
  const [reservedLocal, setReservedLocal] = useState(`${todayBogotaDateStr()}T21:00`);
  const [tableId, setTableId] = useState("");
  const [eventId, setEventId] = useState("");
  const [promoterId, setPromoterId] = useState("");
  const [depositCop, setDepositCop] = useState("0");
  const [depositMethod, setDepositMethod] = useState<"CASH" | "NEQUI" | "CARD" | "TRANSFER">(
    "NEQUI",
  );
  const [depositPaid, setDepositPaid] = useState(false);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const [checkInTarget, setCheckInTarget] = useState<ReservationRow | null>(null);
  const [checkInTableId, setCheckInTableId] = useState("");
  const [checkingIn, setCheckingIn] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (!showAllDates && dateFilter) params.set("date", dateFilter);
      if (statusFilter) params.set("status", statusFilter);

      const [resvRes, tblRes, evRes, promRes] = await Promise.all([
        api.get(`/reservations?${params.toString()}`),
        api.get("/tables?includeAll=true"),
        api.get("/events"),
        nightclubEnabled
          ? api.get("/promoters?activeOnly=true")
          : Promise.resolve({ data: [] }),
      ]);
      setReservations((resvRes.data ?? []) as ReservationRow[]);
      setTables((tblRes.data ?? []) as TableOption[]);
      setEvents((evRes.data ?? []) as VenueEventRow[]);
      setPromoters((promRes.data ?? []) as PromoterOption[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando reservas");
    } finally {
      setLoading(false);
    }
  }, [dateFilter, showAllDates, statusFilter, nightclubEnabled]);

  useEffect(() => {
    void loadData();
  }, [loadData, activeBranchId]);

  useSocketEvent("reservation:updated", () => void loadData());
  useSocketEvent("table:updated", () => void loadData());

  async function submitReservation() {
    if (!customerName.trim() || !customerPhone.trim()) {
      toast.error("Ingresa nombre y teléfono del cliente");
      return;
    }
    setSaving(true);
    try {
      await api.post("/reservations", {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        partySize: Math.max(1, Math.trunc(Number(partySize) || 4)),
        reservedFor: bogotaLocalToIso(reservedLocal),
        tableId: tableId || null,
        eventId: eventId || null,
        promoterId: promoterId || null,
        depositCop: Math.max(0, Math.trunc(Number(depositCop) || 0)),
        depositMethod:
          Math.trunc(Number(depositCop) || 0) > 0 ? depositMethod : null,
        depositPaid,
        notes: notes.trim() || undefined,
      });
      toast.success("Reserva registrada");
      setModalOpen(false);
      setCustomerName("");
      setCustomerPhone("");
      setDepositCop("0");
      setDepositPaid(false);
      setNotes("");
      await loadData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear la reserva");
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(resv: ReservationRow, status: ReservationStatus) {
    try {
      await api.patch(`/reservations/${resv.id}`, { status });
      toast.success("Estado de reserva actualizado");
      await loadData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error actualizando reserva");
    }
  }

  async function runCheckIn(resv: ReservationRow, overrideTableId?: string) {
    const selectedTable = overrideTableId ?? resv.tableId ?? "";
    if (!selectedTable) {
      setCheckInTarget(resv);
      setCheckInTableId(freeTables[0]?.id ?? "");
      return;
    }

    setCheckingIn(true);
    try {
      const res = await api.post(`/reservations/${resv.id}/check-in`, {
        tableId: selectedTable,
      });
      const data = res.data as { order: { id: string } };
      triggerHaptic("success");
      toast.success(`Check-in completado · Comanda abierta para ${resv.customerName}`);
      setCheckInTarget(null);
      navigate(`/orders/${data.order.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo realizar el check-in");
    } finally {
      setCheckingIn(false);
    }
  }

  function buildWhatsAppLink(resv: ReservationRow): string {
    const digits = resv.customerPhone.replace(/\D/g, "");
    const normalized = digits.startsWith("57") ? digits : `57${digits}`;
    const mesa = resv.table ? ` en ${resv.table.name}` : "";
    const abono =
      resv.depositCop > 0
        ? ` (Abono: ${formatCop(resv.depositCop)}${resv.depositPaid ? " confirmado" : " pendiente"})`
        : "";
    const msg = encodeURIComponent(
      `Hola ${resv.customerName}, confirmamos tu reserva para ${resv.partySize} personas${mesa} el ${formatBogotaDateTime(resv.reservedFor)}${abono}. ¡Te esperamos!`,
    );
    return `https://wa.me/${normalized}?text=${msg}`;
  }

  if (loading) return <PageLoader variant="list" />;

  const freeTables = tables.filter((t) => t.status === "FREE");

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display flex items-center gap-2">
            <BookmarkCheck className="w-6 h-6 text-amber-500" />
            Reservas de Mesas &amp; Palcos VIP
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Gestiona abonos previos, confirmación por WhatsApp y check-in en 1 toque directo a comanda.
          </p>
        </div>
        <Button
          onClick={() => {
            setReservedLocal(`${dateFilter || todayBogotaDateStr()}T21:00`);
            setModalOpen(true);
          }}
        >
          <Plus className="w-4 h-4" />
          Nueva Reserva
        </Button>
      </div>

      {/* Filters */}
      <Card className="p-3.5 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-amber-500" />
          <input
            type="date"
            value={dateFilter}
            disabled={showAllDates}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none disabled:opacity-50"
          />
          <label className="flex items-center gap-1.5 text-xs text-zinc-500 cursor-pointer">
            <input
              type="checkbox"
              checked={showAllDates}
              onChange={(e) => setShowAllDates(e.target.checked)}
            />
            Todas las fechas
          </label>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
        >
          <option value="">Todos los estados</option>
          <option value="PENDING">Pendientes</option>
          <option value="CONFIRMED">Confirmadas</option>
          <option value="SEATED">En Mesa</option>
          <option value="NO_SHOW">No-Show</option>
          <option value="CANCELLED">Canceladas</option>
        </select>
      </Card>

      {reservations.length === 0 ? (
        <Card className="p-10 text-center space-y-2">
          <BookmarkCheck className="w-8 h-8 text-amber-500 mx-auto" />
          <div className="font-semibold">Sin reservas para este filtro</div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Registra reservas de cumpleaños, grupos o palcos VIP y descuenta su abono automáticamente al hacer check-in.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {reservations.map((resv) => {
            const st = STATUS_BADGE[resv.status];
            const isActionable = resv.status === "PENDING" || resv.status === "CONFIRMED";
            return (
              <Card key={resv.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-base">{resv.customerName}</h3>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {resv.table && (
                        <Badge tone="neutral">
                          {resv.table.name} ({resv.table.zone})
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 flex flex-wrap gap-3">
                      <span>{formatBogotaDateTime(resv.reservedFor)}</span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {resv.partySize} pers.
                      </span>
                      <span>Tel: {resv.customerPhone}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {resv.depositCop > 0 && (
                    <Badge tone={resv.depositPaid ? "success" : "warning"}>
                      Abono {formatCop(resv.depositCop)} ·{" "}
                      {resv.depositPaid ? "Pagado" : "Por confirmar"}
                    </Badge>
                  )}
                  {resv.event && <Badge tone="info">{resv.event.name}</Badge>}
                  {resv.promoter && (
                    <Badge tone="neutral">RRPP: {resv.promoter.name}</Badge>
                  )}
                </div>

                {resv.notes && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">{resv.notes}</p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={buildWhatsAppLink(resv)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>

                  {isActionable && (
                    <Button
                      size="sm"
                      disabled={checkingIn}
                      onClick={() => runCheckIn(resv)}
                    >
                      <DoorOpen className="w-4 h-4" />
                      Check-in / Abrir Mesa
                    </Button>
                  )}

                  {resv.status === "SEATED" && resv.orderId && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate(`/orders/${resv.orderId}`)}
                    >
                      Ir a Comanda #{resv.order?.orderNumber ?? ""}
                    </Button>
                  )}

                  {canEdit && resv.status === "PENDING" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateStatus(resv, "CONFIRMED")}
                    >
                      <Check className="w-3.5 h-3.5" />
                      Confirmar
                    </Button>
                  )}

                  {canEdit && isActionable && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => updateStatus(resv, "NO_SHOW")}
                    >
                      <X className="w-3.5 h-3.5" />
                      No-Show
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* New Reservation Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Nueva Reserva de Mesa / Palco"
        className="max-w-lg"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Nombre cliente *</label>
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Ej. Laura Gómez"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Celular / WhatsApp *</label>
              <input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="3001234567"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Fecha y hora reserva</label>
              <input
                type="datetime-local"
                value={reservedLocal}
                onChange={(e) => setReservedLocal(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Personas</label>
              <input
                type="number"
                min={1}
                max={50}
                value={partySize}
                onChange={(e) => setPartySize(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Mesa / Palco (opcional)</label>
              <select
                value={tableId}
                onChange={(e) => setTableId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="">Asignar al llegar</option>
                {tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {t.zone} {t.isVip ? "(VIP)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Evento asociado (opcional)</label>
              <select
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="">Noche normal</option>
                {events
                  .filter((ev) => ev.status === "PLANNED" || ev.status === "ACTIVE")
                  .map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Abono previo (COP)</label>
              <input
                type="number"
                min={0}
                value={depositCop}
                onChange={(e) => setDepositCop(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Medio del abono</label>
              <select
                value={depositMethod}
                onChange={(e) =>
                  setDepositMethod(
                    e.target.value as "CASH" | "NEQUI" | "CARD" | "TRANSFER",
                  )
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="NEQUI">Nequi</option>
                <option value="TRANSFER">Transferencia</option>
                <option value="CASH">Efectivo</option>
                <option value="CARD">Datáfono</option>
              </select>
            </div>
          </div>

          {nightclubEnabled && promoters.length > 0 && (
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Promotor RRPP (opcional)</label>
              <select
                value={promoterId}
                onChange={(e) => setPromoterId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="">Directo del local</option>
                {promoters.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={depositPaid}
              onChange={(e) => setDepositPaid(e.target.checked)}
            />
            <span>Abono ya recibido y verificado (se descontará de la comanda al hacer check-in)</span>
          </label>

          <div>
            <label className="block text-xs text-zinc-500 mb-1">Notas / Motivo</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Cumpleaños, traer torta, ubicación cerca al DJ"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submitReservation} disabled={saving}>
              {saving ? "Guardando..." : "Crear Reserva"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Pick Table Modal when reservation had no pre-assigned table */}
      <Modal
        open={!!checkInTarget}
        onClose={() => setCheckInTarget(null)}
        title={`Asignar Mesa · ${checkInTarget?.customerName ?? ""}`}
      >
        {checkInTarget && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Selecciona la mesa o palco libre donde se ubicará la reserva ({checkInTarget.partySize} personas).
            </p>
            {freeTables.length === 0 ? (
              <div className="text-sm text-rose-500">
                No hay mesas libres en este momento.
              </div>
            ) : (
              <select
                value={checkInTableId}
                onChange={(e) => setCheckInTableId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                {freeTables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · {t.zone} {t.isVip ? "(VIP)" : ""}
                  </option>
                ))}
              </select>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setCheckInTarget(null)}>
                Cancelar
              </Button>
              <Button
                disabled={checkingIn || !checkInTableId}
                onClick={() => runCheckIn(checkInTarget, checkInTableId)}
              >
                {checkingIn ? "Abriendo..." : "Confirmar Check-in"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
