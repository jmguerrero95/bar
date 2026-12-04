import { useCallback, useEffect, useState } from "react";
import { Clock, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { PriceRuleMode, PriceRuleScope } from "@app/shared";
import api from "../../../lib/api";
import { useBranch } from "../../../lib/branch";
import { useSocketEvent } from "../../../lib/socket";
import { formatCop } from "../../../lib/utils";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Modal } from "../../../components/ui/Modal";
import type { Category } from "./types";

interface PriceRuleRow {
  id: string;
  name: string;
  scope: PriceRuleScope;
  categoryId: string | null;
  productId: string | null;
  mode: PriceRuleMode;
  value: number;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  priority: number;
  isActive: boolean;
  isActiveNow: boolean;
  category?: { id: string; name: string } | null;
  product?: { id: string; name: string; priceCop: number } | null;
}

const DAY_BUTTONS = [
  { d: 1, label: "L" },
  { d: 2, label: "M" },
  { d: 3, label: "X" },
  { d: 4, label: "J" },
  { d: 5, label: "V" },
  { d: 6, label: "S" },
  { d: 0, label: "D" },
];

export function PriceRulesTab({ categories }: { categories: Category[] }) {
  const { activeBranchId } = useBranch();
  const [rules, setRules] = useState<PriceRuleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [name, setName] = useState("");
  const [scope, setScope] = useState<PriceRuleScope>("CATEGORY");
  const [categoryId, setCategoryId] = useState("");
  const [productId, setProductId] = useState("");
  const [mode, setMode] = useState<PriceRuleMode>("PERCENT_DISCOUNT");
  const [value, setValue] = useState("20");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([4, 5, 6]);
  const [startTime, setStartTime] = useState("17:00");
  const [endTime, setEndTime] = useState("20:00");
  const [priority, setPriority] = useState("10");
  const [saving, setSaving] = useState(false);

  const allProducts = categories.flatMap((c) => c.products);

  const loadRules = useCallback(async () => {
    try {
      const res = await api.get("/price-rules");
      setRules((res.data ?? []) as PriceRuleRow[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando reglas de precio");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRules();
  }, [loadRules, activeBranchId]);

  useSocketEvent("price_rule:updated", () => void loadRules());

  function toggleDay(day: number) {
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((x) => x !== day) : [...prev, day],
    );
  }

  async function createRule() {
    if (!name.trim()) {
      toast.error("Ingresa un nombre para la regla");
      return;
    }
    setSaving(true);
    try {
      await api.post("/price-rules", {
        name: name.trim(),
        scope,
        categoryId: scope === "CATEGORY" ? categoryId || categories[0]?.id : null,
        productId: scope === "PRODUCT" ? productId || allProducts[0]?.id : null,
        mode,
        value: Math.max(0, Math.trunc(Number(value) || 0)),
        daysOfWeek,
        startTime,
        endTime,
        priority: Math.max(0, Math.trunc(Number(priority) || 0)),
      });
      toast.success("Regla de precio creada");
      setModalOpen(false);
      setName("");
      await loadRules();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear la regla");
    } finally {
      setSaving(false);
    }
  }

  async function toggleRule(rule: PriceRuleRow) {
    try {
      await api.patch(`/price-rules/${rule.id}`, { isActive: !rule.isActive });
      await loadRules();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error actualizando regla");
    }
  }

  async function deleteRule(id: string) {
    try {
      await api.delete(`/price-rules/${id}`);
      toast.success("Regla eliminada");
      await loadRules();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error eliminando regla");
    }
  }

  function describeEffect(r: PriceRuleRow): string {
    if (r.mode === "PERCENT_DISCOUNT") return `-${r.value}%`;
    if (r.mode === "FIXED_PRICE") return `Precio fijo ${formatCop(r.value)}`;
    return `+${formatCop(r.value)} recargo`;
  }

  if (loading) {
    return <div className="py-8 text-center text-sm text-zinc-500">Cargando Happy Hour...</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-base flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500" />
            Happy Hour &amp; Tarifas Programadas
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Cambia precios automáticamente por horario y día (soporta franjas nocturnas ej. 23:00 a 04:00).
          </p>
        </div>
        <Button
          onClick={() => {
            if (!categoryId && categories[0]) setCategoryId(categories[0].id);
            if (!productId && allProducts[0]) setProductId(allProducts[0].id);
            setModalOpen(true);
          }}
        >
          <Plus className="w-4 h-4" />
          Nueva Regla
        </Button>
      </div>

      {rules.length === 0 ? (
        <div className="py-10 text-center text-sm text-zinc-500">
          Sin reglas programadas. Crea tu primer Happy Hour o tarifa de madrugada.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rules.map((r) => (
            <Card key={r.id} className="p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm">{r.name}</span>
                    {r.isActiveNow && <Badge tone="success">ACTIVA AHORA</Badge>}
                    {!r.isActive && <Badge tone="neutral">Pausada</Badge>}
                  </div>
                  <div className="text-xs text-amber-600 dark:text-amber-400 font-semibold mt-0.5">
                    {describeEffect(r)} ·{" "}
                    {r.scope === "PRODUCT"
                      ? r.product?.name ?? "Producto"
                      : r.scope === "CATEGORY"
                        ? `Categoría: ${r.category?.name ?? ""}`
                        : "Todo el menú"}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => toggleRule(r)}
                  >
                    {r.isActive ? "Pausar" : "Activar"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => deleteRule(r.id)}
                  >
                    <Trash2 className="w-4 h-4 text-rose-500" />
                  </Button>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs text-zinc-500">
                <Clock className="w-3.5 h-3.5" />
                <span className="tabular-nums">
                  {r.startTime} – {r.endTime}
                </span>
                <span>·</span>
                <span>
                  {r.daysOfWeek.length === 0
                    ? "Todos los días"
                    : DAY_BUTTONS.filter((b) => r.daysOfWeek.includes(b.d))
                        .map((b) => b.label)
                        .join(" ")}
                </span>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Nueva Tarifa Programada / Happy Hour"
        className="max-w-lg"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 mb-1">Nombre *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Happy Hour Cócteles / Recargo Madrugada"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Aplica a</label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as PriceRuleScope)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="CATEGORY">Categoría</option>
                <option value="PRODUCT">Producto específico</option>
                <option value="ALL">Todo el menú</option>
              </select>
            </div>
            {scope === "CATEGORY" && (
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Categoría</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {scope === "PRODUCT" && (
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Producto</label>
                <select
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
                >
                  {allProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Tipo ajuste</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as PriceRuleMode)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                <option value="PERCENT_DISCOUNT">% Descuento</option>
                <option value="FIXED_PRICE">Precio Fijo COP</option>
                <option value="FIXED_SURCHARGE">Recargo Fijo COP</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">
                {mode === "PERCENT_DISCOUNT" ? "Porcentaje (%)" : "Valor (COP)"}
              </label>
              <input
                type="number"
                min={0}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-zinc-500 mb-1">
              Días activos (vacío = todos los días)
            </label>
            <div className="flex gap-1.5 flex-wrap">
              {DAY_BUTTONS.map((b) => {
                const active = daysOfWeek.includes(b.d);
                return (
                  <button
                    key={b.d}
                    type="button"
                    onClick={() => toggleDay(b.d)}
                    className={`min-h-10 min-w-10 rounded-lg text-xs font-bold border transition ${
                      active
                        ? "bg-amber-500 text-slate-950 border-amber-500"
                        : "bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-700"
                    }`}
                  >
                    {b.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Desde</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Hasta</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Prioridad</label>
              <input
                type="number"
                min={0}
                max={100}
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={createRule} disabled={saving}>
              {saving ? "Guardando..." : "Crear Regla"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
