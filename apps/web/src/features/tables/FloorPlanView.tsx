import type { FloorLandmarkDto, TableShape } from "@app/shared";
import { AlertTriangle, Clock, Crown, Layers, Plus, Users } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { formatCop, formatElapsed } from "../../lib/utils";

export interface FloorZoneInfo {
  id: string;
  name: string;
  floorNumber: number;
  color: string;
  landmarks?: FloorLandmarkDto[];
}

export interface FloorTableNode {
  id: string;
  name: string;
  number: number;
  capacity: number;
  status: "FREE" | "OCCUPIED" | "PAYING";
  zone: string;
  zoneId?: string | null;
  posX?: number | null;
  posY?: number | null;
  width?: number;
  height?: number;
  shape?: TableShape;
  isVip?: boolean;
  minConsumptionCop?: number;
  depositCop?: number;
  orderId: string | null;
  openedAt: string | null;
  lastItemAddedAt?: string | null;
  totalCop: number;
  paidCop: number;
  openTabsCount?: number;
  tableGroupId?: string | null;
  tableGroupName?: string | null;
  orderMinConsumptionCop?: number;
  netConsumptionCop?: number;
  waiterName: string | null;
  itemsCount: number;
  pendingKdsCount: number;
}

const LANDMARK_BADGE_STYLES: Record<string, string> = {
  BAR: "bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300",
  DJ: "bg-purple-500/15 border-purple-500/40 text-purple-700 dark:text-purple-300",
  STAGE: "bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300",
  ENTRANCE: "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300",
  RESTROOMS: "bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300",
};

function isTableIdleStale(t: FloorTableNode): boolean {
  if (t.status === "FREE") return false;
  const ref = t.lastItemAddedAt ?? t.openedAt;
  if (!ref) return false;
  return Date.now() - new Date(ref).getTime() >= 25 * 60 * 1000;
}

export function FloorPlanView({
  zone,
  tables,
  onSelectTable,
  renderFallbackCard,
}: {
  zone: FloorZoneInfo | null;
  tables: FloorTableNode[];
  onSelectTable: (t: FloorTableNode) => void;
  renderFallbackCard: (t: FloorTableNode) => React.ReactNode;
}) {
  const positioned = tables.filter((t) => t.posX != null && t.posY != null);
  const unpositioned = tables.filter((t) => t.posX == null || t.posY == null);
  const landmarks = Array.isArray(zone?.landmarks) ? zone.landmarks : [];

  return (
    <div className="space-y-4">
      {(positioned.length > 0 || landmarks.length > 0) && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#080d1a] p-3">
          <div
            className="grid gap-1.5 min-w-[680px]"
            style={{
              gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
              gridTemplateRows: "repeat(8, minmax(66px, auto))",
            }}
          >
            {landmarks.map((lm) => {
              const colStart = Math.max(1, Math.min(12, lm.posX + 1));
              const colSpan = Math.max(1, Math.min(13 - colStart, lm.width ?? 2));
              const rowStart = Math.max(1, Math.min(8, lm.posY + 1));
              const rowSpan = Math.max(1, Math.min(9 - rowStart, lm.height ?? 1));
              return (
                <div
                  key={lm.id}
                  style={{
                    gridColumn: `${colStart} / span ${colSpan}`,
                    gridRow: `${rowStart} / span ${rowSpan}`,
                  }}
                  className={`rounded-xl border border-dashed px-2 py-1 flex items-center justify-center text-[11px] font-bold tracking-wide uppercase select-none ${
                    LANDMARK_BADGE_STYLES[lm.kind] ?? LANDMARK_BADGE_STYLES.BAR
                  }`}
                >
                  {lm.label}
                </div>
              );
            })}

            {positioned.map((t) => {
              const colStart = Math.max(1, Math.min(12, (t.posX ?? 0) + 1));
              const colSpan = Math.max(1, Math.min(13 - colStart, t.width ?? 1));
              const rowStart = Math.max(1, Math.min(8, (t.posY ?? 0) + 1));
              const rowSpan = Math.max(1, Math.min(9 - rowStart, t.height ?? 1));
              const due = Math.max(0, t.totalCop - t.paidCop);
              const stale = isTableIdleStale(t);
              const shapeClass =
                t.shape === "ROUND"
                  ? "rounded-full"
                  : t.shape === "VIP_BOOTH"
                    ? "rounded-2xl ring-2 ring-amber-500/40"
                    : "rounded-xl";

              const statusClasses =
                t.status === "FREE"
                  ? "bg-emerald-500/10 border-emerald-500/40 hover:border-emerald-400"
                  : t.status === "PAYING"
                    ? "bg-violet-500/15 border-violet-500/50 hover:border-violet-400"
                    : "bg-amber-500/15 border-amber-500/60 hover:border-amber-400";

              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTable(t)}
                  style={{
                    gridColumn: `${colStart} / span ${colSpan}`,
                    gridRow: `${rowStart} / span ${rowSpan}`,
                  }}
                  className={`border p-2 flex flex-col justify-between text-left transition active:scale-[0.98] overflow-hidden ${shapeClass} ${statusClasses}`}
                >
                  <div className="flex items-start justify-between gap-1 w-full">
                    <span className="text-xs font-bold leading-tight truncate flex items-center gap-1">
                      {t.isVip && <Crown className="w-3 h-3 text-amber-500 shrink-0" />}
                      {t.name}
                    </span>
                    {t.tableGroupName && (
                      <span className="px-1 py-0.5 rounded bg-sky-500/20 text-sky-400 text-[9px] font-semibold shrink-0">
                        <Layers className="w-2.5 h-2.5 inline" />
                      </span>
                    )}
                  </div>

                  {t.status !== "FREE" ? (
                    <div className="space-y-0.5 w-full">
                      <div className="text-xs font-bold tabular-nums truncate">
                        {formatCop(due > 0 || t.paidCop === 0 ? due || t.totalCop : 0)}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-zinc-400 gap-1">
                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                          <Clock className="w-2.5 h-2.5" />
                          {formatElapsed(t.openedAt)}
                        </span>
                        {(t.openTabsCount ?? 0) > 1 && (
                          <Badge tone="info">{t.openTabsCount} ctas</Badge>
                        )}
                        {stale && (
                          <span title="Más de 25 min sin nueva ronda">
                            <AlertTriangle className="w-3 h-3 text-amber-400" />
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between text-[10px] text-emerald-600 dark:text-emerald-400">
                      <span className="inline-flex items-center gap-0.5">
                        <Users className="w-2.5 h-2.5" />
                        {t.capacity}
                      </span>
                      <Plus className="w-3 h-3" />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {unpositioned.length > 0 && (
        <div className="space-y-2">
          {positioned.length > 0 && (
            <div className="text-xs font-medium text-zinc-500">
              Mesas sin ubicar en el plano ({unpositioned.length})
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {unpositioned.map(renderFallbackCard)}
          </div>
        </div>
      )}
    </div>
  );
}
