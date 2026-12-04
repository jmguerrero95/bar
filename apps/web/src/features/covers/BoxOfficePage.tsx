import { useCallback, useEffect, useRef, useState } from "react";
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Flame,
  Minus,
  Plus,
  Printer,
  QrCode,
  Search,
  Smartphone,
  Ticket,
  UserCheck,
  Users,
} from "lucide-react";
import type { EventTicketTierRow, OccupancyState } from "../events/types";
import QRCode from "qrcode";
import { toast } from "sonner";
import api from "../../lib/api";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { formatCop } from "../../lib/utils";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Modal } from "../../components/ui/Modal";
import { PageLoader } from "../../components/ui/Skeleton";

interface PromoterOption {
  id: string;
  name: string;
  commissionCoverPct: number;
}

interface RegisterOption {
  id: string;
  cashRegisterId: string;
  cashRegister?: { id: string; name: string } | null;
}

interface CoverTicketRow {
  id: string;
  code: string;
  faceValueCop: number;
  remainingBalanceCop: number;
  paymentMethod: "CASH" | "NEQUI" | "CARD" | "OTHER";
  status: "ACTIVE" | "EXHAUSTED" | "EXPIRED" | "CANCELLED";
  expiresAt: string;
  createdAt: string;
  customerName?: string | null;
  promoter?: { id: string; name: string } | null;
  promoterName?: string | null;
}

const PRESET_VALUES = [20000, 30000, 50000, 70000, 100000];

const STATUS_BADGE: Record<
  CoverTicketRow["status"],
  { label: string; tone: "success" | "neutral" | "warning" | "danger" }
> = {
  ACTIVE: { label: "Activo", tone: "success" },
  EXHAUSTED: { label: "Agotado", tone: "neutral" },
  EXPIRED: { label: "Vencido", tone: "warning" },
  CANCELLED: { label: "Anulado", tone: "danger" },
};

const METHOD_OPTIONS: {
  key: "CASH" | "NEQUI" | "CARD";
  label: string;
  icon: typeof Banknote;
}[] = [
  { key: "CASH", label: "Efectivo", icon: Banknote },
  { key: "NEQUI", label: "Nequi", icon: Smartphone },
  { key: "CARD", label: "Datáfono", icon: CreditCard },
];

function playBeepSuccess(ctxRef: { current: AudioContext | null }) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!ctxRef.current) {
      ctxRef.current = new AudioCtx();
    }
    const ctx = ctxRef.current;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    /* audio optional */
  }
}

export default function BoxOfficePage() {
  const { activeBranchId } = useBranch();
  const audioCtxRef = useRef<AudioContext | null>(null);
  useEffect(() => {
    return () => {
      void audioCtxRef.current?.close().catch(() => {});
      audioCtxRef.current = null;
    };
  }, []);
  const [faceValue, setFaceValue] = useState("50000");
  const [quantity, setQuantity] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "NEQUI" | "CARD">("CASH");
  const [promoterId, setPromoterId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [cashRegisterId, setCashRegisterId] = useState("");
  const [openShifts, setOpenShifts] = useState<RegisterOption[]>([]);
  const [promoters, setPromoters] = useState<PromoterOption[]>([]);
  const [recentCovers, setRecentCovers] = useState<CoverTicketRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [reprintingId, setReprintingId] = useState<string | null>(null);
  const [coverSearch, setCoverSearch] = useState("");

  const [issuedModal, setIssuedModal] = useState<{
    tickets: (CoverTicketRow & { qrDataUrl: string })[];
    totalCop: number;
  } | null>(null);
  const [activeEvent, setActiveEvent] = useState<{
    id: string;
    name: string;
    ticketTiers: EventTicketTierRow[];
  } | null>(null);
  const [occupancy, setOccupancy] = useState<OccupancyState>({
    currentOccupancy: 0,
    maxCapacity: 0,
  });

  const loadData = useCallback(async () => {
    try {
      const [recentRes, promoRes, shiftRes, activeRes] = await Promise.all([
        api.get("/covers/recent?limit=10"),
        api.get("/promoters?activeOnly=true"),
        api.get("/shifts/active"),
        api.get("/events/active").catch(() => ({ data: null })),
      ]);
      setRecentCovers((recentRes.data ?? []) as CoverTicketRow[]);
      setPromoters((promoRes.data ?? []) as PromoterOption[]);
      const shifts = (shiftRes.data?.shifts ?? []) as RegisterOption[];
      setOpenShifts(shifts);
      setCashRegisterId((prev) =>
        shifts.some((s) => s.cashRegisterId === prev)
          ? prev
          : (shifts[0]?.cashRegisterId ?? ""),
      );
      if (activeRes?.data) {
        setActiveEvent(activeRes.data.event ?? null);
        if (activeRes.data.occupancy) {
          setOccupancy(activeRes.data.occupancy as OccupancyState);
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando taquilla");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setCashRegisterId("");
    void loadData();
  }, [loadData, activeBranchId]);

  useSocketEvent("cover:updated", () => void loadData());
  useSocketEvent("event:updated", () => void loadData());
  useSocketEvent("occupancy:updated", () => void loadData());

  async function adjustOccupancy(delta: number) {
    try {
      const res = await api.post("/occupancy", { delta });
      setOccupancy((prev) => ({
        ...prev,
        currentOccupancy: res.data.currentOccupancy,
        maxCapacity: res.data.maxCapacity,
      }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error actualizando aforo");
    }
  }

  async function emitEventTier(tier: EventTicketTierRow) {
    if (!activeEvent) return;
    setSubmitting(true);
    try {
      const res = await api.post(`/events/${activeEvent.id}/tickets`, {
        ticketTierId: tier.id,
        quantity,
        paymentMethod,
        chargeToShift: true,
        ...(openShifts.length >= 2 && cashRegisterId ? { cashRegisterId } : {}),
        ...(promoterId ? { promoterId } : {}),
        ...(customerName.trim() ? { customerName: customerName.trim() } : {}),
      });
      const data = res.data as {
        totalCollectedCop: number;
        tickets: CoverTicketRow[];
      };
      playBeepSuccess(audioCtxRef);
      toast.success(
        `${data.tickets.length} boleta(s) "${tier.name}" · ${formatCop(data.totalCollectedCop)}`,
      );
      const ticketsWithQr = await Promise.all(
        data.tickets.map(async (t) => ({
          ...t,
          qrDataUrl: await QRCode.toDataURL(t.code, { width: 180, margin: 1 }),
        })),
      );
      setIssuedModal({
        tickets: ticketsWithQr,
        totalCop: data.totalCollectedCop,
      });
      setCustomerName("");
      setQuantity(1);
      await loadData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron emitir boletas");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitCovers() {
    const faceNum = Math.trunc(Number(faceValue) || 0);
    if (faceNum < 1000) {
      toast.error("El valor del cover debe ser mínimo $1.000 COP");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post("/covers", {
        faceValueCop: faceNum,
        quantity,
        paymentMethod,
        ...(openShifts.length >= 2 && cashRegisterId ? { cashRegisterId } : {}),
        ...(promoterId ? { promoterId } : {}),
        ...(customerName.trim() ? { customerName: customerName.trim() } : {}),
      });

      const data = res.data as {
        totalCollectedCop: number;
        tickets: CoverTicketRow[];
      };
      playBeepSuccess(audioCtxRef);
      toast.success(
        `${data.tickets.length} cover(s) emitidos por ${formatCop(data.totalCollectedCop)}`,
      );

      const ticketsWithQr = await Promise.all(
        data.tickets.map(async (t) => ({
          ...t,
          qrDataUrl: await QRCode.toDataURL(t.code, { width: 180, margin: 1 }),
        })),
      );

      setIssuedModal({
        tickets: ticketsWithQr,
        totalCop: data.totalCollectedCop,
      });
      setCustomerName("");
      setQuantity(1);
      await loadData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron emitir los covers");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReprint(id: string) {
    setReprintingId(id);
    try {
      await api.post(`/covers/${id}/reprint`, {});
      toast.success("Tirilla reenviada a impresora de taquilla");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo reimprimir");
    } finally {
      setReprintingId(null);
    }
  }

  if (loading) {
    return <PageLoader variant="list" />;
  }

  const parsedValue = Math.max(0, Math.trunc(Number(faceValue) || 0));
  const totalToCollect = parsedValue * quantity;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display flex items-center gap-2">
            <Ticket className="w-6 h-6 text-amber-500" />
            Taquilla Express &amp; Cover Consumible
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Emite entradas consumibles con QR único válido para consumo en barra y palcos.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#111827] px-3 py-2">
          <Users className="w-4 h-4 text-amber-500" />
          <span className="text-xs font-semibold tabular-nums">
            Aforo: {occupancy.currentOccupancy}
            {occupancy.maxCapacity > 0 ? ` / ${occupancy.maxCapacity}` : ""}
          </span>
          <button
            type="button"
            onClick={() => adjustOccupancy(-1)}
            disabled={occupancy.currentOccupancy <= 0}
            className="min-h-8 min-w-8 rounded-lg bg-slate-100 dark:bg-zinc-800 flex items-center justify-center disabled:opacity-40"
            aria-label="Restar aforo"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => adjustOccupancy(1)}
            className="min-h-8 min-w-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center font-bold"
            aria-label="Sumar aforo"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {activeEvent && activeEvent.ticketTiers.length > 0 && (
        <Card className="p-4 border-amber-500/40 bg-amber-500/5 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-bold text-sm">
              <Flame className="w-4 h-4 text-amber-500" />
              <span>Modo Evento Activo: {activeEvent.name}</span>
            </div>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Selecciona localidad (usa la cantidad y medio de pago elegidos abajo)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {activeEvent.ticketTiers.map((tier) => {
              const soldOut = tier.quota > 0 && tier.soldCount >= tier.quota;
              return (
                <button
                  key={tier.id}
                  type="button"
                  disabled={submitting || soldOut}
                  onClick={() => emitEventTier(tier)}
                  className="text-left p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#111827] hover:border-amber-500 transition disabled:opacity-50"
                >
                  <div className="font-bold text-sm truncate">{tier.name}</div>
                  <div className="text-amber-600 dark:text-amber-400 font-bold text-base tabular-nums mt-0.5">
                    {tier.priceCop === 0 ? "Lista Gratis" : formatCop(tier.priceCop)}
                  </div>
                  <div className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                    {tier.consumableCop > 0
                      ? `${formatCop(tier.consumableCop)} consumible`
                      : "Solo entrada"}
                    {tier.quota > 0
                      ? ` · Disp: ${Math.max(0, tier.quota - tier.soldCount)}`
                      : ""}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Touch Express Terminal */}
        <Card className="lg:col-span-7 p-4 sm:p-5 space-y-5">
          {openShifts.length >= 2 && (
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                Caja receptora de taquilla
              </label>
              <select
                value={cashRegisterId}
                onChange={(e) => setCashRegisterId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                {openShifts.map((s) => (
                  <option key={s.id} value={s.cashRegisterId}>
                    {s.cashRegister?.name ?? "Caja"}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">
              1. Valor del Cover Consumible (COP)
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mb-3">
              {PRESET_VALUES.map((val) => {
                const active = parsedValue === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFaceValue(String(val))}
                    className={`min-h-12 rounded-xl font-bold text-sm tabular-nums border transition ${
                      active
                        ? "bg-amber-500 text-slate-950 border-amber-500 shadow"
                        : "bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 hover:border-amber-500/40"
                    }`}
                  >
                    {formatCop(val)}
                  </button>
                );
              })}
            </div>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-bold text-zinc-400">
                $
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={1000}
                step={1000}
                value={faceValue}
                onChange={(e) => setFaceValue(e.target.value)}
                placeholder="Valor libre en COP"
                className="w-full pl-9 pr-28 py-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-lg font-bold tabular-nums outline-none focus:ring-2 focus:ring-amber-500/40"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-amber-600 dark:text-amber-400 tabular-nums pointer-events-none">
                {formatCop(parsedValue)}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">
              2. Cantidad de Entradas ({quantity})
            </label>
            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setQuantity(n)}
                  className={`min-h-12 rounded-xl font-bold text-base tabular-nums border transition ${
                    quantity === n
                      ? "bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500"
                      : "bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-700"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">
              3. Medio de Pago
            </label>
            <div className="grid grid-cols-3 gap-2">
              {METHOD_OPTIONS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setPaymentMethod(m.key)}
                  className={`min-h-12 px-3 rounded-xl border flex items-center justify-center gap-2 font-semibold text-sm transition ${
                    paymentMethod === m.key
                      ? "bg-amber-500/15 border-amber-500 text-amber-600 dark:text-amber-400"
                      : "bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
                  }`}
                >
                  <m.icon className="w-4 h-4 shrink-0" />
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1 flex items-center gap-1">
                <UserCheck className="w-3.5 h-3.5 text-amber-500" />
                Promotor / RRPP (opcional)
              </label>
              <select
                value={promoterId}
                onChange={(e) => setPromoterId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="">Sin promotor (Taquilla directa)</option>
                {promoters.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.commissionCoverPct}% cover)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Nombre / Invitado (opcional)
              </label>
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Ej. Lista Laura / VIP"
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Total a recaudar</div>
              <div className="text-2xl sm:text-3xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {formatCop(totalToCollect)}
              </div>
            </div>
            <div className="text-right text-xs text-zinc-500 dark:text-zinc-400">
              {quantity} × {formatCop(parsedValue)}
            </div>
          </div>

          <Button
            size="lg"
            onClick={submitCovers}
            disabled={submitting || parsedValue < 1000}
            className="w-full min-h-14 text-base font-bold"
          >
            <QrCode className="w-5 h-5" />
            {submitting
              ? "Emitiendo Covers..."
              : `Cobrar e Imprimir ${quantity > 1 ? `${quantity} Covers` : "Cover"}`}
          </Button>
        </Card>

        {/* Right: Recent Covers in Shift */}
        <Card className="lg:col-span-5 p-4 space-y-3">
          <div className="font-semibold flex items-center justify-between">
            <span>Últimos Covers Emitidos</span>
            <Badge tone="info">{recentCovers.length}</Badge>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={coverSearch}
              onChange={(e) => setCoverSearch(e.target.value)}
              placeholder="Buscar por código C-XXXX o promotor..."
              className="w-full pl-8 pr-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-xs outline-none"
            />
          </div>
          <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
            {recentCovers.length === 0 && (
              <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Aún no se han emitido covers en esta sede.
              </div>
            )}
            {recentCovers
              .filter((c) => {
                const q = coverSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  c.code.toLowerCase().includes(q) ||
                  (c.promoter?.name ?? "").toLowerCase().includes(q) ||
                  (c.customerName ?? "").toLowerCase().includes(q)
                );
              })
              .map((c) => {
              const st = STATUS_BADGE[c.status] ?? STATUS_BADGE.ACTIVE;
              return (
                <div
                  key={c.id}
                  className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-sm">{c.code}</span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                      Saldo: <strong>{formatCop(c.remainingBalanceCop)}</strong> / {formatCop(c.faceValueCop)}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {c.promoter ? `RRPP: ${c.promoter.name} · ` : ""}
                      {new Date(c.createdAt).toLocaleTimeString("es-CO", {
                        timeZone: "America/Bogota",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleReprint(c.id)}
                    disabled={reprintingId === c.id}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Reimprimir
                  </Button>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Modal showing issued QR codes */}
      <Modal
        open={!!issuedModal}
        onClose={() => setIssuedModal(null)}
        title="Covers Emitidos Listos para Usar"
      >
        {issuedModal && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold text-sm">
              <CheckCircle2 className="w-5 h-5" />
              <span>Total recaudado: {formatCop(issuedModal.totalCop)}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-80 overflow-y-auto">
              {issuedModal.tickets.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 text-center space-y-1.5"
                >
                  <img
                    src={t.qrDataUrl}
                    alt={`QR ${t.code}`}
                    className="w-28 h-28 mx-auto rounded bg-white p-1"
                  />
                  <div className="font-mono font-bold text-base tracking-wider">{t.code}</div>
                  <div className="text-xs font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                    Saldo: {formatCop(t.faceValueCop)}
                  </div>
                </div>
              ))}
            </div>
            <Button variant="primary" onClick={() => setIssuedModal(null)} className="w-full">
              Listo
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
