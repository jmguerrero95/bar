import { useState } from "react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useBranch } from "../../../lib/branch";
import { formatCop } from "../../../lib/utils";
import { Button } from "../../../components/ui/Button";
import type { Category, Product, StationOption } from "./types";

function ToggleCard({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className={`w-full text-left p-3 rounded-xl border transition ${
        value
          ? "border-amber-500/40 bg-amber-500/5"
          : "border-slate-200 dark:border-zinc-700 hover:border-slate-300 dark:hover:border-zinc-600"
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="pr-3">
          <div className="text-sm font-medium">{label}</div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            {description}
          </div>
        </div>
        <div
          className={`relative w-10 h-5 rounded-full transition shrink-0 ${
            value ? "bg-amber-500" : "bg-slate-300 dark:bg-zinc-700"
          }`}
        >
          <span
            className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${
              value ? "left-5" : "left-0.5"
            }`}
          />
        </div>
      </div>
    </button>
  );
}

const FALLBACK_STATIONS: StationOption[] = [
  { id: "bar", name: "Barra Principal", key: "BAR" },
  { id: "kitchen", name: "Cocina", key: "KITCHEN" },
];

export function ProductModalForm({
  product,
  categories,
  stations,
  defaultCategoryId,
  onClose,
  onDone,
}: {
  product: Product | null;
  categories: Category[];
  stations: StationOption[];
  defaultCategoryId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { isMultiBranch, activeBranch } = useBranch();
  const [name, setName] = useState(product?.name ?? "");
  const [categoryId, setCategoryId] = useState(
    product?.categoryId ?? defaultCategoryId,
  );
  const [price, setPrice] = useState(
    String(product?.basePriceCop ?? product?.priceCop ?? 0),
  );
  const [sendToKds, setSendToKds] = useState(product?.sendToKds ?? true);
  const [stationKey, setStationKey] = useState(product?.stationKey ?? "BAR");
  const [trackInventory, setTrackInventory] = useState(
    product?.trackInventory ?? true,
  );
  const [stock, setStock] = useState(String(product?.stock ?? 0));
  const [minStock, setMinStock] = useState(String(product?.minStock ?? 5));
  const [isActive, setIsActive] = useState(product?.isActive ?? true);

  // Branch overrides (shown on edit when multi-branch)
  const [priceOverride, setPriceOverride] = useState(
    product?.priceCopOverride != null ? String(product.priceCopOverride) : "",
  );
  const [branchIsActive, setBranchIsActive] = useState(
    product?.branchIsActive ?? product?.isActive ?? true,
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stationOptions = stations.length > 0 ? stations : FALLBACK_STATIONS;

  async function submit() {
    if (!name.trim()) {
      setError("Nombre requerido");
      return;
    }
    if (!categoryId) {
      setError("Selecciona una categoría");
      return;
    }
    const priceN = Number(price);
    if (!Number.isInteger(priceN) || priceN < 0) {
      setError("Precio inválido");
      return;
    }

    const trimmedOverride = priceOverride.trim();
    let parsedOverride: number | null = null;
    if (trimmedOverride !== "") {
      const ov = Number(trimmedOverride);
      if (!Number.isInteger(ov) || ov < 0) {
        setError("El precio local debe ser un entero positivo");
        return;
      }
      parsedOverride = ov;
    }

    setLoading(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        categoryId,
        name: name.trim(),
        priceCop: priceN,
        sendToKds,
        stationKey,
        trackInventory,
      };
      if (trackInventory) {
        payload.stock = Number(stock) || 0;
        payload.minStock = Number(minStock) || 0;
      }
      if (product) {
        payload.isActive = isActive;
        await api.patch(`/catalog/products/${product.id}`, payload);
        if (isMultiBranch) {
          const matchingStation = stationOptions.find((s) => s.key === stationKey);
          await api.patch(`/catalog/products/${product.id}/branch`, {
            priceCopOverride: parsedOverride,
            ...(trackInventory
              ? { stock: Number(stock) || 0, minStock: Number(minStock) || 0 }
              : {}),
            isActive: branchIsActive,
            ...(matchingStation?.id && matchingStation.id.length > 8
              ? { stationId: matchingStation.id }
              : {}),
          });
        }
      } else {
        await api.post("/catalog/products", payload);
      }
      toast.success("Producto guardado");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <div className="text-sm text-rose-500">{error}</div>}
      <div>
        <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
          Nombre del producto
        </label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ej. Poker, Corona, Cubeta x6"
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
          Categoría
        </label>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
        >
          <option value="">Selecciona</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
          {isMultiBranch ? "Precio base global en COP" : "Precio en COP"}
        </label>
        <input
          type="number"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
        />
        <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          Vista previa: {formatCop(Number(price) || 0)}
        </div>
      </div>

      <div className="space-y-2">
        <ToggleCard
          label="Enviar a pantalla de preparación (KDS)"
          description="Al pedirlo en mesa, aparecerá automáticamente en la pantalla de la estación elegida."
          value={sendToKds}
          onChange={setSendToKds}
        />
        {sendToKds && (
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
              Estación por defecto
            </label>
            <select
              value={stationKey}
              onChange={(e) => setStationKey(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
            >
              {stationOptions.map((st) => (
                <option key={st.key} value={st.key}>
                  {st.name} ({st.key})
                </option>
              ))}
              {!stationOptions.some((s) => s.key === stationKey) && (
                <option value={stationKey}>{stationKey}</option>
              )}
            </select>
          </div>
        )}
        <ToggleCard
          label="Controlar inventario por unidad"
          description="Descuenta 1 a 1 automáticamente al enviar rondas (ideal para cervezas, botellas y cubetas)."
          value={trackInventory}
          onChange={setTrackInventory}
        />
      </div>

      {trackInventory && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
              {isMultiBranch && activeBranch ? `Stock en ${activeBranch.name}` : "Stock actual"}
            </label>
            <input
              type="number"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
              Alerta de stock mínimo
            </label>
            <input
              type="number"
              value={minStock}
              onChange={(e) => setMinStock(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
          </div>
        </div>
      )}

      {product && isMultiBranch && activeBranch && (
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2.5">
          <div className="text-xs font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wide">
            Ajuste local · {activeBranch.name}
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              Precio especial en esta sede (vacío = usar precio base)
            </label>
            <input
              type="number"
              value={priceOverride}
              onChange={(e) => setPriceOverride(e.target.value)}
              placeholder={`Base: ${formatCop(Number(price) || 0)}`}
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs">Disponible en {activeBranch.name}</span>
            <button
              type="button"
              onClick={() => setBranchIsActive((v) => !v)}
              className={`relative w-10 h-5 rounded-full transition ${
                branchIsActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-zinc-700"
              }`}
              aria-label="Disponibilidad local en sede"
            >
              <span
                className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${
                  branchIsActive ? "left-5" : "left-0.5"
                }`}
              />
            </button>
          </div>
        </div>
      )}

      {product && (
        <div className="flex items-center justify-between">
          <span className="text-sm">
            {isMultiBranch ? "Producto activo globalmente" : "Producto disponible en menú"}
          </span>
          <button
            type="button"
            onClick={() => setIsActive((v) => !v)}
            className={`relative w-10 h-5 rounded-full transition ${
              isActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-zinc-700"
            }`}
            aria-label={isActive ? "Desactivar producto" : "Activar producto"}
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${
                isActive ? "left-5" : "left-0.5"
              }`}
            />
          </button>
        </div>
      )}

      <div className="flex gap-2">
        <Button variant="secondary" onClick={onClose} className="flex-1">
          Cancelar
        </Button>
        <Button onClick={submit} disabled={loading} className="flex-1">
          {loading ? "..." : "Guardar"}
        </Button>
      </div>
    </div>
  );
}
