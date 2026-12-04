import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  DoorOpen,
  Minus,
  Plus,
  QrCode,
  RotateCcw,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import api from "../../lib/api";
import { formatCop } from "../../lib/utils";
import { triggerHaptic } from "../../lib/haptics";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import type { OccupancyState } from "./types";

interface CheckInOutcome {
  ok: boolean;
  code: string;
  message: string;
  customerName?: string | null;
  tierName?: string | null;
  consumableBalanceCop?: number;
}

interface Props {
  occupancy: OccupancyState;
  isOwner: boolean;
  onReload: () => Promise<void>;
}

export function DoorOccupancyTab({ occupancy, isOwner, onReload }: Props) {
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<CheckInOutcome | null>(null);
  const [maxInput, setMaxInput] = useState(String(occupancy.maxCapacity || 0));
  const [updatingOcc, setUpdatingOcc] = useState(false);

  const pct =
    occupancy.maxCapacity > 0
      ? Math.min(100, Math.round((occupancy.currentOccupancy / occupancy.maxCapacity) * 100))
      : 0;
  const isDanger = occupancy.maxCapacity > 0 && pct >= 95;
  const isWarning = occupancy.maxCapacity > 0 && pct >= 85 && pct < 95;

  async function adjustOccupancy(payload: {
    delta?: number;
    reset?: boolean;
    maxCapacity?: number;
  }) {
    setUpdatingOcc(true);
    try {
      await api.post("/occupancy", payload);
      triggerHaptic("tap");
      await onReload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error actualizando aforo");
    } finally {
      setUpdatingOcc(false);
    }
  }

  async function submitCheckIn(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    setChecking(true);
    try {
      const res = await api.post("/events/tickets/checkin", { code: cleaned });
      const data = res.data as {
        code: string;
        customerName?: string | null;
        tierName?: string | null;
        consumableBalanceCop?: number;
      };
      triggerHaptic("success");
      setLastOutcome({
        ok: true,
        code: data.code,
        message: "INGRESO AUTORIZADO",
        customerName: data.customerName,
        tierName: data.tierName,
        consumableBalanceCop: data.consumableBalanceCop,
      });
      setCode("");
      await onReload();
    } catch (err) {
      triggerHaptic("error");
      setLastOutcome({
        ok: false,
        code: cleaned,
        message: err instanceof Error ? err.message : "Código rechazado en puerta",
      });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Live Occupancy */}
      <Card className="lg:col-span-6 p-5 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-lg flex items-center gap-2">
              <Users className="w-5 h-5 text-amber-500" />
              Aforo en Vivo
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Control en tiempo real sincronizado entre puerta, taquilla y gerencia.
            </p>
          </div>
          {occupancy.activeEvent && (
            <span className="text-xs px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-500 font-semibold">
              {occupancy.activeEvent.name}
            </span>
          )}
        </div>

        <div className="rounded-2xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 text-center space-y-3">
          <div className="text-5xl font-black tabular-nums tracking-tight">
            {occupancy.currentOccupancy}
            {occupancy.maxCapacity > 0 && (
              <span className="text-xl font-semibold text-zinc-500">
                {" "}
                / {occupancy.maxCapacity}
              </span>
            )}
          </div>
          {occupancy.maxCapacity > 0 && (
            <div className="space-y-1.5">
              <div className="h-3 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    isDanger
                      ? "bg-rose-500"
                      : isWarning
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex items-center justify-center gap-1.5 text-xs font-semibold">
                {(isDanger || isWarning) && (
                  <AlertTriangle
                    className={`w-4 h-4 ${isDanger ? "text-rose-500" : "text-amber-500"}`}
                  />
                )}
                <span
                  className={
                    isDanger
                      ? "text-rose-500"
                      : isWarning
                        ? "text-amber-500"
                        : "text-emerald-500"
                  }
                >
                  Ocupación al {pct}%
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Button
            size="lg"
            variant="outline"
            disabled={updatingOcc || occupancy.currentOccupancy <= 0}
            onClick={() => adjustOccupancy({ delta: -1 })}
            className="min-h-14 text-base font-bold"
          >
            <Minus className="w-5 h-5" />
            -1 Salida
          </Button>
          <Button
            size="lg"
            disabled={updatingOcc}
            onClick={() => adjustOccupancy({ delta: 1 })}
            className="min-h-14 text-base font-bold"
          >
            <Plus className="w-5 h-5" />
            +1 Ingreso
          </Button>
        </div>

        {isOwner && (
          <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[140px]">
              <label className="block text-xs text-zinc-500 mb-1">Aforo máximo permitido</label>
              <input
                type="number"
                min={0}
                value={maxInput}
                onChange={(e) => setMaxInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={updatingOcc}
              onClick={() =>
                adjustOccupancy({
                  maxCapacity: Math.max(0, Math.trunc(Number(maxInput) || 0)),
                })
              }
            >
              Guardar Tope
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={updatingOcc}
              onClick={() => adjustOccupancy({ reset: true })}
            >
              <RotateCcw className="w-4 h-4" />
              Reiniciar a 0
            </Button>
          </div>
        )}
      </Card>

      {/* Right: Single-Entry Door QR Validator */}
      <Card className="lg:col-span-6 p-5 space-y-4">
        <div>
          <h3 className="font-bold text-lg flex items-center gap-2">
            <DoorOpen className="w-5 h-5 text-amber-500" />
            Validador Puerta (Ingreso Único)
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Escanea o digita el código de boleta (E-XXXXXX) o cover (C-XXXXXX). Bloquea reingresos duplicados al instante.
          </p>
        </div>

        <form onSubmit={submitCheckIn} className="space-y-3">
          <div className="relative">
            <QrCode className="w-5 h-5 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ej. E-7K9P2A"
              autoComplete="off"
              className="w-full pl-11 pr-4 py-3.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 font-mono text-lg font-bold tracking-wider uppercase outline-none focus:ring-2 focus:ring-amber-500/40"
            />
          </div>
          <Button
            type="submit"
            size="lg"
            disabled={checking || !code.trim()}
            className="w-full min-h-14 text-base font-bold"
          >
            {checking ? "Validando..." : "Validar Ingreso en Puerta"}
          </Button>
        </form>

        {lastOutcome && (
          <div
            className={`rounded-2xl border p-4 space-y-1.5 ${
              lastOutcome.ok
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-300"
                : "bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-300"
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-base">
              {lastOutcome.ok ? (
                <CheckCircle2 className="w-6 h-6 shrink-0" />
              ) : (
                <XCircle className="w-6 h-6 shrink-0" />
              )}
              <span>
                {lastOutcome.code} · {lastOutcome.ok ? "INGRESO VÁLIDO" : "RECHAZADO"}
              </span>
            </div>
            <p className="text-sm font-medium">{lastOutcome.message}</p>
            {lastOutcome.ok && (
              <div className="text-xs opacity-90 flex flex-wrap gap-3 pt-1">
                {lastOutcome.tierName && <span>Localidad: {lastOutcome.tierName}</span>}
                {lastOutcome.customerName && <span>Asistente: {lastOutcome.customerName}</span>}
                {typeof lastOutcome.consumableBalanceCop === "number" &&
                  lastOutcome.consumableBalanceCop > 0 && (
                    <span className="font-bold tabular-nums">
                      Saldo consumible: {formatCop(lastOutcome.consumableBalanceCop)}
                    </span>
                  )}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
