import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useSocket } from "../../hooks/useSocket";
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

const STATUS_COLOR: Record<string, string> = {
  FREE: "bg-emerald-700",
  OCCUPIED: "bg-blue-700",
  PAYING: "bg-amber-700",
};

function elapsed(openedAt: string | null): string {
  if (!openedAt) return "";
  const diff = Math.floor((Date.now() - new Date(openedAt).getTime()) / 1000);
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function TableMapPage() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [tables, setTables] = useState<Table[]>([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  const fetchTables = useCallback(async () => {
    try {
      const res = await api.get("/tables");
      setTables(res.data);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTables();
  }, [fetchTables]);

  useSocket(token, (event) => {
    if (event === "table:updated" || event === "order:updated" || event === "reconnect") {
      fetchTables();
    }
  });

  // Use auth token for socket via separate hook? We'll connect in a wrapper instead.
  // Re-fetch on socket events handled by polling-ish via effect? We'll rely on manual.

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  async function openTable(t: Table) {
    try {
      const res = await api.post("/orders", { type: "TABLE", tableId: t.id });
      navigate(`/orders/${res.data.id}`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Error");
    }
  }

  async function quickBarSale() {
    try {
      const res = await api.post("/orders", { type: "QUICK_BAR" });
      navigate(`/orders/${res.data.id}`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Error");
    }
  }

  if (loading) return <div className="p-4">Cargando mesas...</div>;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">Mapa de Mesas</h1>
        <button
          onClick={quickBarSale}
          className="px-4 py-2 rounded bg-purple-600 hover:bg-purple-500 font-semibold min-h-12"
        >
          Venta Rápida Barra
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {tables.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              if (t.status === "FREE") openTable(t);
              else if (t.orderId) navigate(`/orders/${t.orderId}`);
            }}
            className={`${STATUS_COLOR[t.status]} rounded-xl p-4 text-left min-h-24 active:scale-95 transition`}
          >
            <div className="font-bold text-lg">{t.name}</div>
            <div className="text-xs opacity-80">{t.status}</div>
            {t.status !== "FREE" && (
              <>
                <div className="text-sm mt-1">
                  {t.totalCop > 0 ? `$ ${t.totalCop.toLocaleString("es-CO")}` : ""}
                </div>
                <div className="text-xs opacity-70">
                  {elapsed(t.openedAt)} {t.waiterName ? `· ${t.waiterName}` : ""}
                </div>
              </>
            )}
          </button>
        ))}
      </div>
      {/* tick unused lint guard */}
      <span className="hidden">{tick}</span>
    </div>
  );
}