import { useCallback, useEffect, useState } from "react";
import { ChefHat, MonitorSmartphone, Pencil, Plus, Power } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useBranch } from "../../../lib/branch";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Modal } from "../../../components/ui/Modal";
import { INPUT_CLASS } from "./types";

interface RegisterRow {
  id: string;
  name: string;
  isActive: boolean;
  openShift: { id: string; openedAt: string } | null;
}

interface StationRow {
  id: string;
  name: string;
  key: string;
  sortOrder: number;
  isActive: boolean;
}

const STATION_KEY_LABELS: Record<string, string> = {
  BAR: "Barra",
  KITCHEN: "Cocina",
  VIP: "VIP",
};

export function RegistersStationsTab({
  onAuditRefresh,
}: {
  onAuditRefresh: () => Promise<void>;
}) {
  const { activeBranch, activeBranchId } = useBranch();
  const [registers, setRegisters] = useState<RegisterRow[]>([]);
  const [stations, setStations] = useState<StationRow[]>([]);

  const [regModal, setRegModal] = useState(false);
  const [editingReg, setEditingReg] = useState<RegisterRow | null>(null);
  const [regName, setRegName] = useState("");
  const [savingReg, setSavingReg] = useState(false);

  const [stModal, setStModal] = useState(false);
  const [editingSt, setEditingSt] = useState<StationRow | null>(null);
  const [stName, setStName] = useState("");
  const [stKey, setStKey] = useState("");
  const [stOrder, setStOrder] = useState("0");
  const [savingSt, setSavingSt] = useState(false);

  const load = useCallback(async () => {
    try {
      const [regRes, stRes] = await Promise.all([
        api.get("/registers"),
        api.get("/stations"),
      ]);
      setRegisters(regRes.data ?? []);
      setStations(stRes.data ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando cajas y estaciones");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, activeBranchId]);

  async function saveRegister() {
    if (regName.trim().length < 2) {
      toast.error("Ingresa un nombre válido para la caja");
      return;
    }
    setSavingReg(true);
    try {
      if (editingReg) {
        await api.patch(`/registers/${editingReg.id}`, { name: regName.trim() });
        toast.success("Caja actualizada");
      } else {
        await api.post("/registers", { name: regName.trim() });
        toast.success("Caja creada");
      }
      setRegModal(false);
      await Promise.all([load(), onAuditRefresh()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la caja");
    } finally {
      setSavingReg(false);
    }
  }

  async function toggleRegister(reg: RegisterRow) {
    try {
      await api.patch(`/registers/${reg.id}`, { isActive: !reg.isActive });
      toast.success(reg.isActive ? "Caja desactivada" : "Caja activada");
      await Promise.all([load(), onAuditRefresh()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cambiar estado de la caja");
    }
  }

  async function saveStation() {
    if (stName.trim().length < 2) {
      toast.error("Ingresa el nombre de la estación");
      return;
    }
    if (!editingSt && !/^[A-Z0-9_]+$/.test(stKey.trim().toUpperCase())) {
      toast.error("La clave solo admite letras, números y guion bajo (ej. BAR, KITCHEN)");
      return;
    }
    setSavingSt(true);
    try {
      if (editingSt) {
        await api.patch(`/stations/${editingSt.id}`, {
          name: stName.trim(),
          sortOrder: Number(stOrder) || 0,
        });
        toast.success("Estación actualizada");
      } else {
        await api.post("/stations", {
          name: stName.trim(),
          key: stKey.trim().toUpperCase(),
          sortOrder: Number(stOrder) || 0,
        });
        toast.success("Estación creada");
      }
      setStModal(false);
      await Promise.all([load(), onAuditRefresh()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la estación");
    } finally {
      setSavingSt(false);
    }
  }

  async function toggleStation(st: StationRow) {
    try {
      await api.patch(`/stations/${st.id}`, { isActive: !st.isActive });
      toast.success(st.isActive ? "Estación desactivada" : "Estación activada");
      await Promise.all([load(), onAuditRefresh()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar la estación");
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* Cajas */}
      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <MonitorSmartphone className="w-4 h-4 text-amber-500" />
              Cajas Registradoras
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {activeBranch ? `Sede: ${activeBranch.name}` : "Sede actual"} · Cada caja maneja su turno ciego independiente.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() => {
              setEditingReg(null);
              setRegName("");
              setRegModal(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Nueva caja
          </Button>
        </div>

        <div className="space-y-2">
          {registers.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800"
            >
              <div className="min-w-0">
                <div className="font-medium flex items-center gap-2 flex-wrap">
                  <span>{r.name}</span>
                  <Badge tone={r.isActive ? "success" : "danger"}>
                    {r.isActive ? "Activa" : "Inactiva"}
                  </Badge>
                  {r.openShift && <Badge tone="info">Turno abierto</Badge>}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingReg(r);
                    setRegName(r.name);
                    setRegModal(true);
                  }}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
                <Button
                  variant={r.isActive ? "ghost" : "secondary"}
                  size="sm"
                  onClick={() => toggleRegister(r)}
                >
                  <Power className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Estaciones KDS */}
      <Card className="p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <ChefHat className="w-4 h-4 text-amber-500" />
              Estaciones de Preparación (KDS)
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Separa barra de cocina o barra VIP según el producto.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() => {
              setEditingSt(null);
              setStName("");
              setStKey("");
              setStOrder(String(stations.length));
              setStModal(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Nueva estación
          </Button>
        </div>

        <div className="space-y-2">
          {stations.map((st) => (
            <div
              key={st.id}
              className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800"
            >
              <div className="min-w-0">
                <div className="font-medium flex items-center gap-2 flex-wrap">
                  <span>{st.name}</span>
                  <Badge tone="neutral">{STATION_KEY_LABELS[st.key] ?? st.key}</Badge>
                  <Badge tone={st.isActive ? "success" : "danger"}>
                    {st.isActive ? "Activa" : "Inactiva"}
                  </Badge>
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Orden: {st.sortOrder}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingSt(st);
                    setStName(st.name);
                    setStKey(st.key);
                    setStOrder(String(st.sortOrder));
                    setStModal(true);
                  }}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
                <Button
                  variant={st.isActive ? "ghost" : "secondary"}
                  size="sm"
                  onClick={() => toggleStation(st)}
                >
                  <Power className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Register modal */}
      <Modal
        open={regModal}
        onClose={() => setRegModal(false)}
        title={editingReg ? "Editar caja" : "Nueva caja"}
        className="max-w-sm"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              Nombre de la caja
            </label>
            <input
              className={INPUT_CLASS}
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="Ej. Caja Terraza"
            />
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setRegModal(false)}>
              Cancelar
            </Button>
            <Button className="flex-1" onClick={saveRegister} disabled={savingReg}>
              {savingReg ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Station modal */}
      <Modal
        open={stModal}
        onClose={() => setStModal(false)}
        title={editingSt ? "Editar estación" : "Nueva estación"}
        className="max-w-sm"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Nombre</label>
            <input
              className={INPUT_CLASS}
              value={stName}
              onChange={(e) => setStName(e.target.value)}
              placeholder="Ej. Barra VIP"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              Clave de ruteo (ej. BAR, COCINA, VIP)
            </label>
            <input
              className={INPUT_CLASS}
              value={stKey}
              onChange={(e) => setStKey(e.target.value.toUpperCase())}
              placeholder="VIP"
              disabled={Boolean(editingSt)}
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Orden</label>
            <input
              type="number"
              className={INPUT_CLASS}
              value={stOrder}
              onChange={(e) => setStOrder(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setStModal(false)}>
              Cancelar
            </Button>
            <Button className="flex-1" onClick={saveStation} disabled={savingSt}>
              {savingSt ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
