import { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, Printer, UserCheck } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { formatCop } from "../../../lib/utils";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";

interface PromoterSettlementRow {
  promoterId: string;
  name: string;
  phone: string | null;
  isActive: boolean;
  commissionCoverPct: number;
  commissionVipPct: number;
  coversCount: number;
  coversSalesCop: number;
  coverCommissionCop: number;
  vipOrdersCount: number;
  vipConsumptionCop: number;
  vipCommissionCop: number;
  totalCommissionCop: number;
}

export function PromotersReportTab({
  queryParams,
  from,
  to,
}: {
  queryParams: string;
  from: string;
  to: string;
}) {
  const [rows, setRows] = useState<PromoterSettlementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<"xlsx" | "csv" | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/reports/promoters?${queryParams}`);
      setRows((res.data ?? []) as PromoterSettlementRow[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando liquidación RRPP");
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleExport(format: "xlsx" | "csv") {
    setExporting(format);
    try {
      const res = await api.get(
        `/reports/export?format=${format}&dataset=promoters&${queryParams}`,
        { responseType: "blob" },
      );
      const blob = new Blob([res.data], {
        type:
          format === "xlsx"
            ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            : "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `liquidacion-rrpp-${from}-${to}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(`Liquidación RRPP exportada (${format.toUpperCase()})`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error exportando liquidación");
    } finally {
      setExporting(null);
    }
  }

  const totalPayableCop = rows.reduce((s, r) => s + r.totalCommissionCop, 0);
  const totalCovers = rows.reduce((s, r) => s + r.coversCount, 0);
  const totalVipOrders = rows.reduce((s, r) => s + r.vipOrdersCount, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-amber-500" />
          <span className="font-semibold text-sm">
            Liquidación de Comisiones RRPP
          </span>
          <Badge tone="warning">Total a pagar: {formatCop(totalPayableCop)}</Badge>
        </div>
        <div className="flex flex-wrap gap-2 no-print">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleExport("csv")}
            disabled={exporting !== null}
          >
            <Download className="w-3.5 h-3.5" />
            CSV RRPP
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => handleExport("xlsx")}
            disabled={exporting !== null}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel RRPP
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              delete document.body.dataset.printMode;
              window.print();
            }}
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="p-3 bg-slate-50/70 dark:bg-zinc-900/60">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Entradas / Covers atribuidos</div>
          <div className="text-xl font-bold tabular-nums">{totalCovers}</div>
        </Card>
        <Card className="p-3 bg-slate-50/70 dark:bg-zinc-900/60">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Mesas y Palcos cerrados</div>
          <div className="text-xl font-bold tabular-nums">{totalVipOrders}</div>
        </Card>
        <Card className="p-3 bg-emerald-500/5 border-emerald-500/20">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Total comisiones a liquidar</div>
          <div className="text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatCop(totalPayableCop)}
          </div>
        </Card>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400 border-b border-slate-200 dark:border-slate-800">
              <th className="text-left py-2 pr-2">Promotor</th>
              <th className="text-right py-2 px-2">Covers</th>
              <th className="text-right py-2 px-2">Com. Covers</th>
              <th className="text-right py-2 px-2">Palcos / Mesas</th>
              <th className="text-right py-2 px-2">Consumo VIP</th>
              <th className="text-right py-2 px-2">Com. VIP</th>
              <th className="text-right py-2 pl-2">Total Liquidar</th>
            </tr>
          </thead>
          <tbody>
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={7} className="py-8 text-center text-zinc-500 dark:text-zinc-400 text-xs">
                  Sin promotores o comisiones registradas en este periodo
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr
                key={r.promoterId}
                className="border-t border-slate-100 dark:border-slate-800"
              >
                <td className="py-2.5 pr-2">
                  <div className="font-semibold">{r.name}</div>
                  {r.phone && <div className="text-[11px] text-zinc-500">{r.phone}</div>}
                </td>
                <td className="py-2.5 px-2 text-right tabular-nums text-xs">
                  {r.coversCount} ({formatCop(r.coversSalesCop)})
                </td>
                <td className="py-2.5 px-2 text-right tabular-nums text-xs">
                  {formatCop(r.coverCommissionCop)}{" "}
                  <span className="text-zinc-400">({r.commissionCoverPct}%)</span>
                </td>
                <td className="py-2.5 px-2 text-right tabular-nums text-xs">
                  {r.vipOrdersCount}
                </td>
                <td className="py-2.5 px-2 text-right tabular-nums text-xs">
                  {formatCop(r.vipConsumptionCop)}
                </td>
                <td className="py-2.5 px-2 text-right tabular-nums text-xs">
                  {formatCop(r.vipCommissionCop)}{" "}
                  <span className="text-zinc-400">({r.commissionVipPct}%)</span>
                </td>
                <td className="py-2.5 pl-2 text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatCop(r.totalCommissionCop)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
