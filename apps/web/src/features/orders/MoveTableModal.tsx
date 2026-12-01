import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import api from "../../lib/api";
import { Button } from "../../components/ui/Button";
import { Modal } from "../../components/ui/Modal";
import { toast } from "sonner";

export default function MoveTableModal({
  orderId,
  onClose,
  onDone,
}: {
  orderId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [tables, setTables] = useState<{ id: string; name: string; status: string; number: number; capacity: number }[]>([]);
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get("/tables").then((r) => setTables(r.data.filter((t: { status: string }) => t.status === "FREE")));
  }, []);

  async function submit() {
    if (!target) return;
    setLoading(true);
    setError(null);
    try {
      await api.post(`/orders/${orderId}/move`, { targetTableId: target });
      toast.success("Mesa movida");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={true} onClose={onClose} title="Mover a otra mesa">
      <div className="space-y-3">
        {error && <div className="text-sm text-rose-500">{error}</div>}
        <div className="grid grid-cols-2 gap-2 max-h-64 overflow-auto">
          {tables.map((t) => (
            <button
              key={t.id}
              onClick={() => setTarget(t.id)}
              className={`p-3 rounded-xl border text-left transition ${
                target === t.id
                  ? "border-amber-500 bg-amber-500/10"
                  : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
              }`}
            >
              <div className="font-medium text-sm">{t.name}</div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400">
                Cap. {t.capacity}
              </div>
            </button>
          ))}
          {tables.length === 0 && (
            <div className="col-span-2 text-sm text-zinc-500 py-4 text-center">
              No hay mesas libres
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} className="flex-1">
            Cancelar
          </Button>
          <Button onClick={submit} disabled={!target || loading} className="flex-1">
            <ArrowRight className="w-4 h-4" />
            {loading ? "..." : "Mover"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}