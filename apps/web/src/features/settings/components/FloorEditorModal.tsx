import { useState } from "react";
import type { FloorLandmarkKind, TableShape } from "@app/shared";
import { Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { Button } from "../../../components/ui/Button";
import { Modal } from "../../../components/ui/Modal";
import type { ManagedTable, ManagedZone } from "./types";

interface EditableTableLayout {
  id: string;
  name: string;
  posX: number | null;
  posY: number | null;
  width: number;
  height: number;
  shape: TableShape;
}

type LandmarkItem = NonNullable<ManagedZone["landmarks"]>[number];

const LANDMARK_PRESETS: { kind: FloorLandmarkKind; label: string }[] = [
  { kind: "BAR", label: "Barra" },
  { kind: "DJ", label: "Cabina DJ" },
  { kind: "STAGE", label: "Tarima" },
  { kind: "ENTRANCE", label: "Entrada" },
  { kind: "RESTROOMS", label: "Baños" },
];

export function FloorEditorModal({
  zone,
  tables,
  onClose,
  onSaved,
}: {
  zone: ManagedZone;
  tables: ManagedTable[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [items, setItems] = useState<EditableTableLayout[]>(() =>
    tables
      .filter((t) => (t.zoneId ? t.zoneId === zone.id : t.zone === zone.name))
      .map((t) => ({
        id: t.id,
        name: t.name,
        posX: t.posX ?? null,
        posY: t.posY ?? null,
        width: t.width ?? 1,
        height: t.height ?? 1,
        shape: t.shape ?? "SQUARE",
      })),
  );
  const [landmarks, setLandmarks] = useState<LandmarkItem[]>(() =>
    Array.isArray(zone.landmarks) ? zone.landmarks : [],
  );
  const [selectedTableId, setSelectedTableId] = useState<string | null>(
    items[0]?.id ?? null,
  );
  const [pendingLandmark, setPendingLandmark] = useState<{
    kind: FloorLandmarkKind;
    label: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedTable = items.find((i) => i.id === selectedTableId) ?? null;

  function placeOnCell(x: number, y: number) {
    if (pendingLandmark) {
      setLandmarks((prev) => [
        ...prev,
        {
          id: `lm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: pendingLandmark.kind,
          label: pendingLandmark.label,
          posX: x,
          posY: y,
          width: Math.min(2, 12 - x),
          height: 1,
        },
      ]);
      setPendingLandmark(null);
      return;
    }
    if (!selectedTableId) return;
    setItems((prev) =>
      prev.map((t) => (t.id === selectedTableId ? { ...t, posX: x, posY: y } : t)),
    );
  }

  function updateSelected(patch: Partial<EditableTableLayout>) {
    if (!selectedTableId) return;
    setItems((prev) =>
      prev.map((t) => (t.id === selectedTableId ? { ...t, ...patch } : t)),
    );
  }

  async function save() {
    setSaving(true);
    try {
      await api.put(`/zones/${zone.id}/layout`, {
        landmarks,
        tables: items.map((t) => ({
          id: t.id,
          posX: t.posX,
          posY: t.posY,
          width: t.width,
          height: t.height,
          shape: t.shape,
        })),
      });
      toast.success("Plano 2D guardado");
      await onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el plano");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Diseñar Plano 2D · Piso ${zone.floorNumber} · ${zone.name}`}
      className="max-w-5xl"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 space-y-3">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2">
            <div className="text-xs font-semibold uppercase text-zinc-500">
              1. Elige una mesa y haz clic en la grilla
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-40 overflow-auto">
              {items.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setPendingLandmark(null);
                    setSelectedTableId(t.id);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                    selectedTableId === t.id && !pendingLandmark
                      ? "border-amber-500 bg-amber-500/20 text-amber-600 dark:text-amber-300"
                      : t.posX != null
                        ? "border-emerald-500/40 bg-emerald-500/10"
                        : "border-slate-200 dark:border-zinc-700"
                  }`}
                >
                  {t.name} {t.posX != null ? `(${t.posX + 1},${t.posY! + 1})` : ""}
                </button>
              ))}
            </div>
            {selectedTable && !pendingLandmark && (
              <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 space-y-2 text-xs">
                <div className="font-semibold">Estilo · {selectedTable.name}</div>
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={selectedTable.shape}
                    onChange={(e) => updateSelected({ shape: e.target.value as TableShape })}
                    className="col-span-3 px-2 py-1.5 rounded-lg bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700"
                  >
                    <option value="SQUARE">Cuadrada</option>
                    <option value="ROUND">Redonda</option>
                    <option value="RECT">Rectangular</option>
                    <option value="VIP_BOOTH">Palco VIP</option>
                  </select>
                  <label className="flex flex-col gap-0.5">
                    <span>Ancho</span>
                    <input
                      type="number"
                      min={1}
                      max={4}
                      value={selectedTable.width}
                      onChange={(e) =>
                        updateSelected({ width: Math.max(1, Math.min(4, Number(e.target.value) || 1)) })
                      }
                      className="px-2 py-1 rounded bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span>Alto</span>
                    <input
                      type="number"
                      min={1}
                      max={4}
                      value={selectedTable.height}
                      onChange={(e) =>
                        updateSelected({ height: Math.max(1, Math.min(4, Number(e.target.value) || 1)) })
                      }
                      className="px-2 py-1 rounded bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => updateSelected({ posX: null, posY: null })}
                    className="mt-auto px-2 py-1 rounded bg-rose-500/15 text-rose-500 font-medium"
                  >
                    Quitar
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2">
            <div className="text-xs font-semibold uppercase text-zinc-500">
              2. Puntos de referencia
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LANDMARK_PRESETS.map((p) => (
                <button
                  key={p.kind}
                  type="button"
                  onClick={() => setPendingLandmark(p)}
                  className={`px-2 py-1 rounded-lg text-xs border transition ${
                    pendingLandmark?.kind === p.kind
                      ? "border-amber-500 bg-amber-500/20 text-amber-500 font-semibold"
                      : "border-slate-200 dark:border-zinc-700"
                  }`}
                >
                  + {p.label}
                </button>
              ))}
            </div>
            {landmarks.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {landmarks.map((lm) => (
                  <span
                    key={lm.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700"
                  >
                    {lm.label}
                    <button
                      type="button"
                      onClick={() =>
                        setLandmarks((prev) => prev.filter((x) => x.id !== lm.id))
                      }
                      className="text-rose-500"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-8 overflow-x-auto">
          <div
            className="grid gap-1 min-w-[540px] p-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-100/70 dark:bg-[#050814]"
            style={{
              gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
              gridTemplateRows: "repeat(8, minmax(44px, auto))",
            }}
          >
            {Array.from({ length: 8 * 12 }).map((_, idx) => {
              const x = idx % 12;
              const y = Math.floor(idx / 12);
              const tableAt = items.find((t) => t.posX === x && t.posY === y);
              const lmAt = landmarks.find((l) => l.posX === x && l.posY === y);
              return (
                <button
                  key={`${x}-${y}`}
                  type="button"
                  onClick={() => placeOnCell(x, y)}
                  className={`min-h-11 rounded-md border text-[10px] font-semibold p-1 truncate transition ${
                    tableAt
                      ? tableAt.id === selectedTableId
                        ? "bg-amber-500 text-slate-950 border-amber-400"
                        : "bg-emerald-500/20 text-emerald-300 border-emerald-500/50"
                      : lmAt
                        ? "bg-purple-500/20 text-purple-300 border-purple-500/50"
                        : "border-slate-200/70 dark:border-zinc-800/80 hover:border-amber-500/50 text-zinc-500"
                  }`}
                >
                  {tableAt ? tableAt.name : lmAt ? lmAt.label : ""}
                </button>
              );
            })}
          </div>
          <div className="flex justify-between items-center mt-3 gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setItems((prev) => prev.map((t) => ({ ...t, posX: null, posY: null })));
                setLandmarks([]);
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpiar tablero
            </Button>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancelar
              </Button>
              <Button onClick={() => void save()} disabled={saving}>
                <Save className="w-4 h-4" />
                {saving ? "Guardando..." : "Guardar plano 2D"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
