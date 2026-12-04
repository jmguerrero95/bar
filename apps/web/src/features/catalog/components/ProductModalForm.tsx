import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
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
  allProducts,
  defaultCategoryId,
  onClose,
  onDone,
}: {
  product: Product | null;
  categories: Category[];
  stations: StationOption[];
  allProducts: Product[];
  defaultCategoryId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { user, hasFeature } = useAuth();
  const inventoryEnabled = hasFeature("inventory");
  const { isMultiBranch, activeBranch } = useBranch();
  const showBranchScope = isMultiBranch || !user?.allBranches;
  const [name, setName] = useState(product?.name ?? "");
  const [categoryId, setCategoryId] = useState(
    product?.categoryId ?? defaultCategoryId,
  );
  const [price, setPrice] = useState(
    String(product?.basePriceCop ?? product?.priceCop ?? 0),
  );
  const [costCop, setCostCop] = useState(String(product?.costCop ?? 0));
  const [sendToKds, setSendToKds] = useState(product?.sendToKds ?? true);
  const [stationKey, setStationKey] = useState(product?.stationKey ?? "BAR");
  const [trackInventory, setTrackInventory] = useState(
    product?.trackInventory ?? true,
  );
  const [trackBottleCount, setTrackBottleCount] = useState(
    product?.trackBottleCount ?? false,
  );
  const [isCombo, setIsCombo] = useState(product?.isCombo ?? false);
  const [isPortion, setIsPortion] = useState(product?.isPortion ?? false);
  const [parentProductId, setParentProductId] = useState(
    product?.parentProductId ?? "",
  );
  const [portionsPerBottle, setPortionsPerBottle] = useState(
    String(product?.portionsPerBottle ?? 15),
  );
  const [comboComponents, setComboComponents] = useState<
    { componentProductId: string; quantity: string }[]
  >(() =>
    (product?.comboComponents ?? []).map((c) => ({
      componentProductId: c.componentProductId,
      quantity: String(c.quantity),
    })),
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
  const standardProducts = allProducts.filter(
    (p) => p.id !== product?.id && !p.isCombo && !p.isPortion && p.isActive,
  );

  const priceN = Number(price) || 0;
  const costN = Number(costCop) || 0;
  const marginPct =
    priceN > 0 ? Math.round(((priceN - costN) / priceN) * 1000) / 10 : 0;

  const estimatedComboCost = comboComponents.reduce((sum, item) => {
    const comp = standardProducts.find((p) => p.id === item.componentProductId);
    return sum + (comp?.costCop ?? 0) * (Number(item.quantity) || 0);
  }, 0);

  async function submit() {
    if (!name.trim()) {
      setError("Nombre requerido");
      return;
    }
    if (!categoryId) {
      setError("Selecciona una categoría");
      return;
    }
    const parsedPrice = Number(price);
    if (!Number.isInteger(parsedPrice) || parsedPrice < 0) {
      setError("Precio inválido");
      return;
    }
    const parsedCost = Math.max(0, Math.trunc(Number(costCop) || 0));

    if (isPortion) {
      const perBottle = Math.trunc(Number(portionsPerBottle) || 0);
      if (!parentProductId || perBottle < 2) {
        setError("Selecciona la botella madre y cuántos tragos rinde (mínimo 2)");
        return;
      }
    }

    const cleanedCombo = comboComponents
      .filter((c) => c.componentProductId && (Number(c.quantity) || 0) > 0)
      .map((c) => ({
        componentProductId: c.componentProductId,
        quantity: Math.trunc(Number(c.quantity) || 1),
      }));

    if (isCombo && cleanedCombo.length === 0) {
      setError("Agrega al menos un producto componente al combo/cubeta");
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
        priceCop: parsedPrice,
        costCop: parsedCost,
        sendToKds,
        stationKey,
        trackInventory: isCombo || isPortion ? false : trackInventory,
        trackBottleCount:
          !isCombo && !isPortion && trackInventory ? trackBottleCount : false,
        isCombo,
        isPortion,
        parentProductId: isPortion ? parentProductId : null,
        portionsPerBottle: isPortion ? Math.trunc(Number(portionsPerBottle) || 15) : null,
        comboComponents: isCombo ? cleanedCombo : [],
      };
      if (!isCombo && !isPortion && trackInventory) {
        payload.stock = Number(stock) || 0;
        payload.minStock = Number(minStock) || 0;
      }
      if (product) {
        payload.isActive = isActive;
        await api.patch(`/catalog/products/${product.id}`, payload);
        if (showBranchScope) {
          const matchingStation = stationOptions.find((s) => s.key === stationKey);
          await api.patch(`/catalog/products/${product.id}/branch`, {
            priceCopOverride: parsedOverride,
            ...(!isCombo && !isPortion && trackInventory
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
          placeholder="Ej. Poker, Cubeta x6, Shot Aguardiente"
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
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
            {isMultiBranch ? "Precio venta base (COP)" : "Precio de venta (COP)"}
          </label>
          <input
            type="number"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
          />
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {formatCop(priceN)}
          </div>
        </div>
        {inventoryEnabled && (
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
              Costo unitario real (COP)
            </label>
            <input
              type="number"
              min={0}
              value={costCop}
              onChange={(e) => setCostCop(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
            />
            <div className="text-xs mt-1 tabular-nums">
              <span className="text-zinc-500 dark:text-zinc-400">Margen bruto: </span>
              <span
                className={
                  marginPct >= 40
                    ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                    : marginPct > 0
                      ? "text-amber-600 dark:text-amber-400 font-semibold"
                      : "text-zinc-500"
                }
              >
                {marginPct}%
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Special Liquor Intelligence Modes */}
      {inventoryEnabled && (
      <div className="space-y-2">
        <ToggleCard
          label="Es Combo / Cubeta"
          description="Descuenta automáticamente múltiples productos del inventario al venderlo (ej. Cubeta x6 = 6 cervezas)."
          value={isCombo}
          onChange={(v) => {
            setIsCombo(v);
            if (v) {
              setIsPortion(false);
              setTrackInventory(false);
              setTrackBottleCount(false);
              if (comboComponents.length === 0 && standardProducts.length > 0) {
                setComboComponents([
                  { componentProductId: standardProducts[0].id, quantity: "6" },
                ]);
              }
            }
          }}
        />

        {isCombo && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                Componentes del combo
              </span>
              {estimatedComboCost > 0 && (
                <button
                  type="button"
                  onClick={() => setCostCop(String(estimatedComboCost))}
                  className="text-amber-600 dark:text-amber-400 hover:underline"
                >
                  Usar costo estimado ({formatCop(estimatedComboCost)})
                </button>
              )}
            </div>
            {comboComponents.map((row, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <select
                  value={row.componentProductId}
                  onChange={(e) => {
                    const next = [...comboComponents];
                    next[idx] = { ...next[idx], componentProductId: e.target.value };
                    setComboComponents(next);
                  }}
                  className="flex-1 px-2.5 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs outline-none"
                >
                  <option value="">Selecciona producto...</option>
                  {standardProducts.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name} ({sp.stock} uds)
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={row.quantity}
                  onChange={(e) => {
                    const next = [...comboComponents];
                    next[idx] = { ...next[idx], quantity: e.target.value };
                    setComboComponents(next);
                  }}
                  className="w-16 px-2 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs tabular-nums outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setComboComponents((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="p-2 text-rose-500 hover:bg-rose-500/10 rounded-lg"
                  aria-label="Quitar componente"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setComboComponents((prev) => [
                  ...prev,
                  { componentProductId: standardProducts[0]?.id ?? "", quantity: "1" },
                ])
              }
              className="w-full"
            >
              <Plus className="w-3.5 h-3.5" />
              Agregar componente
            </Button>
          </div>
        )}

        <ToggleCard
          label="Es Trago / Porción de Botella"
          description="Descuenta fracciones de una botella madre y descuenta la botella completa al completar los tragos."
          value={isPortion}
          onChange={(v) => {
            setIsPortion(v);
            if (v) {
              setIsCombo(false);
              setTrackInventory(false);
              setTrackBottleCount(false);
            }
          }}
        />

        {isPortion && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="sm:col-span-2">
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Botella madre
              </label>
              <select
                value={parentProductId}
                onChange={(e) => {
                  const id = e.target.value;
                  setParentProductId(id);
                  const parent = standardProducts.find((p) => p.id === id);
                  const per = Math.max(2, Number(portionsPerBottle) || 15);
                  if (parent && (parent.costCop ?? 0) > 0) {
                    setCostCop(String(Math.round((parent.costCop ?? 0) / per)));
                  }
                }}
                className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs outline-none"
              >
                <option value="">Selecciona botella...</option>
                {standardProducts.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Tragos x botella
              </label>
              <input
                type="number"
                min={2}
                max={200}
                value={portionsPerBottle}
                onChange={(e) => setPortionsPerBottle(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-xs tabular-nums outline-none"
              />
            </div>
          </div>
        )}
      </div>
      )}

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

        {!isCombo && !isPortion && (
          <>
            <ToggleCard
              label="Controlar inventario por unidad"
              description="Descuenta 1 a 1 automáticamente al enviar rondas (ideal para cervezas, botellas y snacks)."
              value={trackInventory}
              onChange={setTrackInventory}
            />
            {trackInventory && inventoryEnabled && (
              <ToggleCard
                label="Conteo ciego de botellas al cierre de turno"
                description="Exige al cajero ingresar el inventario físico de este licor sin ver el esperado."
                value={trackBottleCount}
                onChange={setTrackBottleCount}
              />
            )}
          </>
        )}
      </div>

      {!isCombo && !isPortion && trackInventory && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
              {showBranchScope && activeBranch ? `Stock en ${activeBranch.name}` : "Stock actual"}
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

      {product && showBranchScope && activeBranch && (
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
              placeholder={`Base: ${formatCop(priceN)}`}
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
            {showBranchScope ? "Producto activo globalmente" : "Producto disponible en menú"}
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
