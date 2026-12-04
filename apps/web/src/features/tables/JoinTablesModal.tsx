import { useMemo, useState } from "react";
import { Layers } from "lucide-react";
import { toast } from "sonner";
import api from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import type { FloorTableNode } from "./FloorPlanView";

export function JoinTablesModal({
  open,
  tables,
  onClose,
  onJoined,
}: {
  open: boolean;
  tables: FloorTableNode[];
  onClose: () => void;
  onJoined: (orderId: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [primaryId, setPrimaryId] = useState<string>("");
  const [groupName, setGroupName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const available = useMemo(
    () =>
      tables.filter(
        (t) => !t.tableGroupId || selectedIds.includes(t.id),
      ),
    [tables, selectedIds],
  );

  function toggleTable(id: string) {
    triggerHaptic("tap");
    setSelectedIds((prev) => {
      const next = prev.includes(id)
        ? prev.filter((x) => x !== id)
        : [...prev, id];
      if (!next.includes(primaryId)) {
        setPrimaryId(next[0] ?? "");
      }
      return next;
    });
  }

  async function submit() {
    if (selectedIds.length < 2) {
      toast.error("Selecciona al menos 2 mesas para unir físicamente");
      return;
    }
    const anchor = primaryId && selectedIds.includes(primaryId) ? primaryId : selectedIds[0];
    setSubmitting(true);
    try {
      const res = await api.post<{ order: { id: string } }>("/tables/groups", {
        primaryTableId: anchor,
        tableIds: selectedIds,
        ...(groupName.trim() ? { name: groupName.trim() } : {}),
      });
      triggerHaptic("success");
      toast.success("Mesas unidas en un grupo físico");
      onJoined(res.data.order.id);
    } catch (err) {
      triggerHaptic("error");
      toast.error(err instanceof Error ? err.message : "No se pudieron unir las mesas");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Unir mesas físicamente">
      <div className="space-y-4">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Marca 2 o más mesas para unirlas temporalmente en una sola cuenta y bloquearlas en el mapa hasta el cobro.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-auto">
          {available.map((t) => {
            const picked = selectedIds.includes(t.id);
            const isPrimary = primaryId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleTable(t.id)}
                className={`p-3 rounded-xl border text-left transition min-h-14 ${
                  picked
                    ? "border-amber-500 bg-amber-500/15"
                    : "border-slate-200 dark:border-zinc-700 hover:border-slate-300"
                }`}
              >
                <div className="font-semibold text-sm flex items-center justify-between gap-1">
                  <span className="truncate">{t.name}</span>
                  {isPrimary && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-bold">
                      Ancla
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {t.zone} · {t.status === "FREE" ? "Libre" : "Ocupada"}
                </div>
              </button>
            );
          })}
        </div>

        {selectedIds.length >= 2 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Mesa principal (ancla)</label>
              <select
                value={primaryId || selectedIds[0]}
                onChange={(e) => setPrimaryId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              >
                {selectedIds.map((id) => {
                  const found = tables.find((t) => t.id === id);
                  return (
                    <option key={id} value={id}>
                      {found?.name ?? id}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Etiqueta (opcional)</label>
              <input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Ej. Cumpleaños Mesa 4+5"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">
            Cancelar
          </Button>
          <Button
            onClick={() => void submit()}
            disabled={selectedIds.length < 2 || submitting}
            className="flex-1"
          >
            <Layers className="w-4 h-4" />
            {submitting ? "Uniendo..." : `Unir (${selectedIds.length})`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
