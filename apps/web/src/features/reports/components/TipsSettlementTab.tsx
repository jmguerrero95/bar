import { useCallback, useEffect, useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { formatCop } from "../../../lib/utils";
import { USER_ROLE_LABELS } from "../../../lib/labels";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";

interface TipConfig {
  tipPoolEnabled: boolean;
  tipWaiterPct: number;
  tipBartenderPct: number;
  tipCashierPct: number;
  tipHousePct: number;
}

interface TipSettlementResponse {
  config: TipConfig;
  summary: {
    totalTipsCop: number;
    waiterPoolCop: number;
    bartenderPoolCop: number;
    cashierPoolCop: number;
    houseShareCop: number;
    ordersWithTipsCount: number;
  };
  staff: {
    userId: string;
    name: string;
    role: string;
    directCop: number;
    poolShareCop: number;
  }[];
}

export function TipsSettlementTab({ from, to }: { from: string; to: string }) {
  const [data, setData] = useState<TipSettlementResponse | null>(null);
  const [poolEnabled, setPoolEnabled] = useState(false);
  const [waiterPct, setWaiterPct] = useState(70);
  const [bartenderPct, setBartenderPct] = useState(20);
  const [cashierPct, setCashierPct] = useState(10);
  const [housePct, setHousePct] = useState(0);
  const [saving, setSaving] = useState(false);

  const loadSettlement = useCallback(async () => {
    try {
      const res = await api.get(`/tips/settlement?from=${from}&to=${to}`);
      const payload = res.data as TipSettlementResponse;
      setData(payload);
      setPoolEnabled(payload.config.tipPoolEnabled);
      setWaiterPct(payload.config.tipWaiterPct);
      setBartenderPct(payload.config.tipBartenderPct);
      setCashierPct(payload.config.tipCashierPct);
      setHousePct(payload.config.tipHousePct);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando propinas");
    }
  }, [from, to]);

  useEffect(() => {
    void loadSettlement();
  }, [loadSettlement]);

  const pctSum = waiterPct + bartenderPct + cashierPct + housePct;

  async function saveConfig() {
    if (pctSum !== 100) {
      toast.error("La suma de los porcentajes debe ser 100%");
      return;
    }
    setSaving(true);
    try {
      await api.patch("/tips/config", {
        tipPoolEnabled: poolEnabled,
        tipWaiterPct: waiterPct,
        tipBartenderPct: bartenderPct,
        tipCashierPct: cashierPct,
        tipHousePct: housePct,
      });
      toast.success("Regla de reparto de propinas actualizada");
      await loadSettlement();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error guardando configuración");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-sm">Configuración de Reparto (Pool de Propinas)</div>
            <div className="text-xs text-zinc-500">
              Reparte automáticamente las propinas recaudadas entre meseros, bartenders, caja y casa.
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={poolEnabled}
              onChange={(e) => setPoolEnabled(e.target.checked)}
            />
            <span>Activar Pool</span>
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">% Meseros</label>
            <input
              type="number"
              min={0}
              max={100}
              value={waiterPct}
              onChange={(e) => setWaiterPct(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">% Bartenders</label>
            <input
              type="number"
              min={0}
              max={100}
              value={bartenderPct}
              onChange={(e) => setBartenderPct(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">% Cajeros</label>
            <input
              type="number"
              min={0}
              max={100}
              value={cashierPct}
              onChange={(e) => setCashierPct(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">% Casa</label>
            <input
              type="number"
              min={0}
              max={100}
              value={housePct}
              onChange={(e) => setHousePct(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`text-xs font-semibold tabular-nums ${
              pctSum === 100 ? "text-emerald-500" : "text-rose-500"
            }`}
          >
            Suma actual: {pctSum}% {pctSum === 100 ? "(Válida)" : "(Debe ser 100%)"}
          </span>
          <Button size="sm" onClick={saveConfig} disabled={saving || pctSum !== 100}>
            <Save className="w-3.5 h-3.5" />
            {saving ? "Guardando..." : "Guardar Regla"}
          </Button>
        </div>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3">
              <div className="text-[11px] text-amber-600 dark:text-amber-400">Total Propinas</div>
              <div className="text-base font-bold tabular-nums">{formatCop(data.summary.totalTipsCop)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3">
              <div className="text-[11px] text-zinc-500">Bolsa Meseros</div>
              <div className="text-base font-bold tabular-nums">{formatCop(data.summary.waiterPoolCop)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3">
              <div className="text-[11px] text-zinc-500">Bolsa Barra</div>
              <div className="text-base font-bold tabular-nums">{formatCop(data.summary.bartenderPoolCop)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3">
              <div className="text-[11px] text-zinc-500">Bolsa Caja</div>
              <div className="text-base font-bold tabular-nums">{formatCop(data.summary.cashierPoolCop)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3">
              <div className="text-[11px] text-zinc-500">Casa</div>
              <div className="text-base font-bold tabular-nums">{formatCop(data.summary.houseShareCop)}</div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400 border-b border-slate-200 dark:border-slate-800">
                  <th className="text-left py-2 pr-2">Integrante</th>
                  <th className="text-left py-2 px-2">Rol</th>
                  <th className="text-right py-2 px-2">Recaudado Directo</th>
                  <th className="text-right py-2 pl-2">Liquidación Final</th>
                </tr>
              </thead>
              <tbody>
                {data.staff.map((s) => (
                  <tr key={s.userId} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-2 pr-2 font-medium">{s.name}</td>
                    <td className="py-2 px-2">
                      <Badge tone="neutral">{USER_ROLE_LABELS[s.role] ?? s.role}</Badge>
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-zinc-500">
                      {formatCop(s.directCop)}
                    </td>
                    <td className="py-2 pl-2 text-right font-bold tabular-nums text-amber-600 dark:text-amber-400">
                      {formatCop(s.poolShareCop)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
