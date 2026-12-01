import { useEffect, useState } from "react";
import { useAuth } from "../../lib/auth";
import { useSocketEvent } from "../../lib/socket";
import api from "../../lib/api";
import { toast } from "sonner";

export default function DashboardPage() {
  const { user } = useAuth();
  interface Summary {
    paidSalesCop: number;
    openTabsCop: number;
    expensesCop: number;
    voidsCount: number;
    voidsTotalCop: number;
    byMethod: Record<string, number>;
  }
  interface VoidLog {
    id: string;
    tableName: string;
    productName: string;
    amountCop: number;
    reason: string;
    requestedByName: string;
    authorizedByName: string;
    createdAt: string;
  }
  interface LowStockProduct {
    id: string;
    name: string;
    stock: number;
    minStock: number;
  }
  const [summary, setSummary] = useState<Summary | null>(null);
  const [voids, setVoids] = useState<VoidLog[]>([]);
  const [lowStock, setLowStock] = useState<LowStockProduct[]>([]);

  async function fetchAll() {
    try {
      const [s, v, l] = await Promise.all([
        api.get("/dashboard/summary"),
        api.get("/dashboard/voids"),
        api.get("/dashboard/low-stock"),
      ]);
      setSummary(s.data);
      setVoids(v.data);
      setLowStock(l.data);
    } catch (e) {
      console.error(e);
    }
  }

  useEffect(() => {
    fetchAll();
  }, []);

  useSocketEvent("void:created", () => fetchAll());
  useSocketEvent("order:updated", () => fetchAll());
  useSocketEvent("shift:updated", () => fetchAll());
  useSocketEvent("reconnect", () => fetchAll());

  async function updateStock(id: string, stock: number) {
    try {
      await api.patch(`/catalog/products/${id}/stock`, { stock });
      fetchAll();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  if (user?.role !== "OWNER") {
    return <div className="p-4 text-red-400">Acceso restringido</div>;
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Dashboard</h1>
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-zinc-900 rounded-xl p-3">
            <div className="text-xs text-zinc-400">Ventas pagadas</div>
            <div className="text-lg font-bold">
              ${summary.paidSalesCop?.toLocaleString("es-CO")}
            </div>
          </div>
          <div className="bg-zinc-900 rounded-xl p-3">
            <div className="text-xs text-zinc-400">En mesas abiertas</div>
            <div className="text-lg font-bold">
              ${summary.openTabsCop?.toLocaleString("es-CO")}
            </div>
          </div>
          <div className="bg-zinc-900 rounded-xl p-3">
            <div className="text-xs text-zinc-400">Gastos</div>
            <div className="text-lg font-bold">
              ${summary.expensesCop?.toLocaleString("es-CO")}
            </div>
          </div>
          <div className="bg-zinc-900 rounded-xl p-3">
            <div className="text-xs text-zinc-400">Anulaciones</div>
            <div className="text-lg font-bold">
              {summary.voidsCount} (${summary.voidsTotalCop?.toLocaleString("es-CO")})
            </div>
          </div>
        </div>
      )}
      {summary?.byMethod && (
        <div className="bg-zinc-900 rounded-xl p-3">
          <h2 className="font-semibold mb-2">Por método</h2>
          <div className="grid grid-cols-4 gap-2 text-sm">
            {Object.entries(summary.byMethod).map(([k, v]) => (
              <div key={k} className="text-center">
                <div className="text-zinc-400">{k}</div>
                <div className="font-bold">
                  ${(v as number).toLocaleString("es-CO")}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-zinc-900 rounded-xl p-3">
        <h2 className="font-semibold mb-2">Anulaciones (en vivo)</h2>
        <div className="space-y-2 max-h-64 overflow-auto">
          {voids.map((v) => (
            <div key={v.id} className="text-sm border-b border-zinc-800 pb-1">
              <div className="flex justify-between">
                <span>
                  {v.tableName} · {v.productName}
                </span>
                <span className="text-red-400">
                  ${v.amountCop?.toLocaleString("es-CO")}
                </span>
              </div>
              <div className="text-xs text-zinc-400">
                {v.reason} · {v.requestedByName} → {v.authorizedByName} ·{" "}
                {new Date(v.createdAt).toLocaleTimeString()}
              </div>
            </div>
          ))}
          {voids.length === 0 && (
            <div className="text-zinc-500 text-sm">Sin anulaciones</div>
          )}
        </div>
      </div>

      <div className="bg-zinc-900 rounded-xl p-3">
        <h2 className="font-semibold mb-2">Stock Bajo</h2>
        <div className="space-y-2">
          {lowStock.map((p) => (
            <div key={p.id} className="flex items-center justify-between text-sm">
              <span>
                {p.name} (stock: {p.stock}, min: {p.minStock})
              </span>
              <input
                type="number"
                defaultValue={p.stock}
                onBlur={(e) => updateStock(p.id, Number(e.target.value))}
                className="w-20 px-2 py-1 rounded bg-zinc-800 border border-zinc-700"
              />
            </div>
          ))}
          {lowStock.length === 0 && (
            <div className="text-zinc-500 text-sm">Sin alertas</div>
          )}
        </div>
      </div>
    </div>
  );
}