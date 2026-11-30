import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import api from "../lib/api";

interface Shift {
  id: string;
  status: string;
  baseCashCop: number;
}

export default function ShiftGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [shift, setShift] = useState<Shift | null>(null);
  const [loading, setLoading] = useState(true);
  const [baseCash, setBaseCash] = useState("0");
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canOpen = user?.role === "OWNER" || user?.role === "CASHIER";

  async function fetchShift() {
    setLoading(true);
    try {
      const res = await api.get("/shifts/current");
      setShift(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchShift();
  }, []);

  async function handleOpen() {
    setOpening(true);
    setError(null);
    try {
      const res = await api.post("/shifts/open", {
        baseCashCop: Number(baseCash) || 0,
      });
      setShift(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setOpening(false);
    }
  }

  if (loading) return <div className="p-4">Cargando turno...</div>;

  if (!shift) {
    if (!canOpen) {
      return (
        <div className="p-4 text-center text-amber-400">
          No hay turno abierto. Contacta al cajero o administrador.
        </div>
      );
    }
    return (
      <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
        <div className="bg-slate-900 rounded-xl p-6 w-full max-w-sm space-y-4">
          <h2 className="text-xl font-bold">Abrir Turno</h2>
          <p className="text-slate-400 text-sm">
            No hay un turno abierto. Ingresa el efectivo base.
          </p>
          {error && <div className="text-red-400 text-sm">{error}</div>}
          <div>
            <label className="block text-sm mb-1">Efectivo base (COP)</label>
            <input
              type="number"
              className="w-full px-3 py-2 rounded bg-slate-800 border border-slate-700"
              value={baseCash}
              onChange={(e) => setBaseCash(e.target.value)}
            />
          </div>
          <button
            onClick={handleOpen}
            disabled={opening}
            className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-semibold"
          >
            {opening ? "Abriendo..." : "Abrir Turno"}
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}