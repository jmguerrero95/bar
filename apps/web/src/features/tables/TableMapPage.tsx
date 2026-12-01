import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useSocketEvent } from "../../lib/socket";
import { TABLE_STATUS_LABELS } from "../../lib/labels";
import { formatCop, formatElapsed } from "../../lib/utils";
import { Clock, Plus } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import api from "../../lib/api";

interface Table {
  id: string;
  name: string;
  number: number;
  status: "FREE" | "OCCUPIED" | "PAYING";
  orderId: string | null;
  openedAt: string | null;
  totalCop: number;
  paidCop: number;
  waiterName: string | null;
}

const STATUS_ACCENT: Record<string, string> = {
  FREE: "border-t-emerald-500/60",
  OCCUPIED: "border-t-sky-500/60",
  PAYING: "border-t-violet-500/60",
};

const STATUS_BADGE: Record<string, "success" | "info" | "warning"> = {
  FREE: "success",
  OCCUPIED: "info",
  PAYING: "warning",
};

export default function TableMapPage() {
  const navigate = useNavigate();
  const [tables, setTables] = useState<Table[]>([]);
  const [filter, setFilter] = useState<"ALL" | "FREE" | "OCCUPIED">("ALL");
  const [tick, setTick] = useState(0);

  const fetchTables = useCallback(async () => {
    try {
      const res = await api.get("/tables");
      setTables(res.data);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    fetchTables();
  }, [fetchTables]);

  useSocketEvent("table:updated", () => fetchTables());
  useSocketEvent("order:updated", () => fetchTables());
  useSocketEvent("reconnect", () => fetchTables());

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  async function openTable(t: Table) {
    try {
      const res = await api.post("/orders", { type: "TABLE", tableId: t.id });
      navigate(`/orders/${res.data.id}`);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error(e);
    }
  }

  async function quickBarSale() {
    try {
      const res = await api.post("/orders", { type: "QUICK_BAR" });
      navigate(`/orders/${res.data.id}`);
    } catch (e) {
      console.error(e);
    }
  }

  const filtered = tables.filter((t) => {
    if (filter === "ALL") return true;
    if (filter === "FREE") return t.status === "FREE";
    return t.status !== "FREE";
  });

  const occupied = tables.filter((t) => t.status !== "FREE").length;
  const openMoney = tables.reduce((s, t) => s + (t.totalCop - t.paidCop), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mapa de Mesas</h1>
          <p className="text-zinc-500 text-sm">
            {occupied} / {tables.length} ocupadas · {formatCop(openMoney)} abiertos
          </p>
        </div>
        <Button onClick={quickBarSale} size="lg">
          <Plus className="w-4 h-4" />
          Venta Rápida Barra
        </Button>
      </div>

      <div className="flex gap-2">
        {(["ALL", "FREE", "OCCUPIED"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              filter === f
                ? "bg-zinc-100 text-zinc-900 border-zinc-100"
                : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:border-zinc-700"
            }`}
          >
            {f === "ALL" ? "Todas" : f === "FREE" ? "Libres" : "Ocupadas"}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {filtered.map((t) => (
          <Card
            key={t.id}
            onClick={() => {
              if (t.status === "FREE") openTable(t);
              else if (t.orderId) navigate(`/orders/${t.orderId}`);
            }}
            className={`p-4 cursor-pointer hover:border-zinc-700 transition border-t-2 ${STATUS_ACCENT[t.status]}`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-semibold text-base">{t.name}</span>
              <Badge tone={STATUS_BADGE[t.status]}>{TABLE_STATUS_LABELS[t.status]}</Badge>
            </div>
            {t.status !== "FREE" && (
              <div className="space-y-1">
                <div className="text-lg font-bold tabular-nums">{formatCop(t.totalCop)}</div>
                <div className="flex items-center gap-1 text-xs text-zinc-500">
                  <Clock className="w-3 h-3" />
                  <span className="tabular-nums">{formatElapsed(t.openedAt)}</span>
                  {t.waiterName && <span>· {t.waiterName}</span>}
                </div>
              </div>
            )}
            {t.status === "FREE" && (
              <div className="text-xs text-zinc-600 mt-2">Tocar para abrir</div>
            )}
          </Card>
        ))}
      </div>
      <span className="hidden">{tick}</span>
    </div>
  );
}