import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, Plus, Warehouse } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useBranch } from "../../../lib/branch";
import { useSocketEvent } from "../../../lib/socket";
import { Button } from "../../../components/ui/Button";
import { Modal } from "../../../components/ui/Modal";

interface StationOption {
  id: string;
  name: string;
  key: string;
}

interface BarStockRow {
  productId: string;
  name: string;
  categoryName: string;
  warehouseStock: number;
  totalStock: number;
  stationStocks: {
    stationId: string;
    stationName: string;
    stock: number;
  }[];
}

interface TransferRow {
  id: string;
  quantity: number;
  notes: string | null;
  createdAt: string;
  product: { id: string; name: string };
  fromStation: { id: string; name: string } | null;
  toStation: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
}

export function BarTransfersTab() {
  const { activeBranchId } = useBranch();
  const [stations, setStations] = useState<StationOption[]>([]);
  const [items, setItems] = useState<BarStockRow[]>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [productId, setProductId] = useState("");
  const [fromStationId, setFromStationId] = useState("");
  const [toStationId, setToStationId] = useState("");
  const [quantity, setQuantity] = useState("6");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const res = await api.get("/bar-inventory");
      const data = res.data as {
        stations: StationOption[];
        items: BarStockRow[];
        transfers: TransferRow[];
      };
      setStations(data.stations ?? []);
      setItems(data.items ?? []);
      setTransfers(data.transfers ?? []);
      if (!productId && data.items?.length) {
        setProductId(data.items[0].productId);
      }
      if (!toStationId && data.stations?.length) {
        setToStationId(data.stations[0].id);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando barras");
    } finally {
      setLoading(false);
    }
  }, [productId, toStationId]);

  useEffect(() => {
    void loadData();
  }, [loadData, activeBranchId]);

  useSocketEvent("stock:transferred", () => void loadData());

  async function submitTransfer() {
    const qty = Math.trunc(Number(quantity) || 0);
    if (!productId || qty <= 0) {
      toast.error("Selecciona producto y cantidad válida");
      return;
    }
    if ((fromStationId || null) === (toStationId || null)) {
      toast.error("El origen y destino no pueden ser iguales");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/bar-inventory/transfers", {
        productId,
        fromStationId: fromStationId || null,
        toStationId: toStationId || null,
        quantity: qty,
        notes: notes.trim() || undefined,
      });
      toast.success("Traslado registrado correctamente");
      setModalOpen(false);
      setNotes("");
      await loadData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo realizar el traslado");
    } finally {
      setSubmitting(false);
    }
  }

  const filteredItems = items.filter(
    (it) =>
      !search.trim() ||
      it.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      it.categoryName.toLowerCase().includes(search.trim().toLowerCase()),
  );

  if (loading) {
    return <div className="py-8 text-center text-sm text-zinc-500">Cargando barras y bodega...</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base flex items-center gap-2">
            <Warehouse className="w-4 h-4 text-amber-500" />
            Bodega Central y Existencias por Barra
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Al vender en una barra, primero se descuenta su stock asignado y luego la bodega central.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)} disabled={items.length === 0}>
          <Plus className="w-4 h-4" />
          Trasladar Stock
        </Button>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Buscar licor, cerveza o producto..."
        className="w-full max-w-sm px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
      />

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs uppercase text-zinc-500 border-b border-slate-200 dark:border-zinc-800">
              <th className="text-left py-2 pr-2">Producto</th>
              <th className="text-right py-2 px-2">Bodega Central</th>
              {stations.map((st) => (
                <th key={st.id} className="text-right py-2 px-2">
                  {st.name}
                </th>
              ))}
              <th className="text-right py-2 pl-2">Total</th>
            </tr>
          </thead>
          <tbody>
            {filteredItems.map((it) => (
              <tr
                key={it.productId}
                className="border-t border-slate-100 dark:border-zinc-800"
              >
                <td className="py-2 pr-2">
                  <div className="font-medium">{it.name}</div>
                  <div className="text-[11px] text-zinc-500">{it.categoryName}</div>
                </td>
                <td className="py-2 px-2 text-right font-semibold tabular-nums">
                  {it.warehouseStock}
                </td>
                {it.stationStocks.map((ss) => (
                  <td
                    key={ss.stationId}
                    className={`py-2 px-2 text-right tabular-nums font-medium ${
                      ss.stock > 0 ? "text-amber-500" : "text-zinc-400"
                    }`}
                  >
                    {ss.stock}
                  </td>
                ))}
                <td className="py-2 pl-2 text-right font-bold tabular-nums">
                  {it.totalStock}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {transfers.length > 0 && (
        <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Últimos Traslados
          </div>
          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {transfers.map((tr) => (
              <div
                key={tr.id}
                className="flex flex-wrap items-center justify-between gap-2 text-xs px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900"
              >
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-amber-500" />
                  <span className="font-bold tabular-nums">{tr.quantity}×</span>
                  <span className="font-semibold">{tr.product.name}</span>
                  <span className="text-zinc-500">
                    ({tr.fromStation?.name ?? "Bodega Central"} →{" "}
                    {tr.toStation?.name ?? "Bodega Central"})
                  </span>
                </div>
                <span className="text-zinc-500">
                  {tr.createdBy.name} ·{" "}
                  {new Date(tr.createdAt).toLocaleTimeString("es-CO", {
                    timeZone: "America/Bogota",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Registrar Traslado de Inventario"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Producto</label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            >
              {items.map((it) => (
                <option key={it.productId} value={it.productId}>
                  {it.name} (Bodega: {it.warehouseStock})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Origen</label>
              <select
                value={fromStationId}
                onChange={(e) => setFromStationId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="">Bodega Central</option>
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Destino</label>
              <select
                value={toStationId}
                onChange={(e) => setToStationId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="">Bodega Central</option>
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Cantidad</label>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Nota (opcional)</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Reposición barra VIP sábado"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submitTransfer} disabled={submitting}>
              {submitting ? "Trasladando..." : "Confirmar Traslado"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
