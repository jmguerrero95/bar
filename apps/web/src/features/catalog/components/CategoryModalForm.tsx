import { useState } from "react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { Button } from "../../../components/ui/Button";
import type { Category } from "./types";

export function CategoryModalForm({
  category,
  onClose,
  onDone,
}: {
  category: Category | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [sortOrder, setSortOrder] = useState(String(category?.sortOrder ?? 0));
  const [isActive, setIsActive] = useState(category?.isActive ?? true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!name.trim()) {
      setError("Nombre requerido");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (category) {
        await api.patch(`/catalog/categories/${category.id}`, {
          name: name.trim(),
          sortOrder: Number(sortOrder) || 0,
          isActive,
        });
      } else {
        await api.post("/catalog/categories", {
          name: name.trim(),
          sortOrder: Number(sortOrder) || 0,
        });
      }
      toast.success("Categoría guardada");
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
          Nombre de la categoría
        </label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ej. Cervezas, Botellas, Cocteles"
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
          Orden de visualización
        </label>
        <input
          type="number"
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm tabular-nums"
        />
      </div>
      {category && (
        <div className="flex items-center justify-between">
          <span className="text-sm">Categoría activa</span>
          <button
            type="button"
            onClick={() => setIsActive((v) => !v)}
            className={`relative w-10 h-5 rounded-full transition ${
              isActive ? "bg-emerald-500" : "bg-slate-300 dark:bg-zinc-700"
            }`}
            aria-label={isActive ? "Desactivar categoría" : "Activar categoría"}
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
