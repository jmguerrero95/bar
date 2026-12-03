import { useCallback, useEffect, useState } from "react";
import { Building2, MapPin, Pencil, Plus, Power } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useBranch } from "../../../lib/branch";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Modal } from "../../../components/ui/Modal";
import { INPUT_CLASS } from "./types";

interface ManagedBranch {
  id: string;
  name: string;
  code: string;
  city: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
  openShiftsCount: number;
  counts: {
    tables: number;
    cashRegisters: number;
    stations: number;
    userBranches: number;
  };
}

function slugifyCode(val: string) {
  return val
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function BranchesTab({ onAuditRefresh }: { onAuditRefresh: () => Promise<void> }) {
  const { refreshBranches, activeBranchId, setActiveBranchId } = useBranch();
  const [maxBranches, setMaxBranches] = useState(1);
  const [branches, setBranches] = useState<ManagedBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedBranch | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const [city, setCity] = useState("Medellín");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get("/branches/manage");
      setMaxBranches(res.data.maxBranches ?? 1);
      setBranches(res.data.branches ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron cargar las sedes");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setName("");
    setCode("");
    setCodeTouched(false);
    setCity("Medellín");
    setAddress("");
    setPhone("");
    setModalOpen(true);
  }

  function openEdit(b: ManagedBranch) {
    setEditing(b);
    setName(b.name);
    setCode(b.code);
    setCodeTouched(true);
    setCity(b.city);
    setAddress(b.address ?? "");
    setPhone(b.phone ?? "");
    setModalOpen(true);
  }

  async function save() {
    if (name.trim().length < 2) {
      toast.error("Ingresa el nombre de la sede");
      return;
    }
    if (!editing && !/^[a-z0-9-]+$/.test(code.trim())) {
      toast.error("El código solo admite minúsculas, números y guiones");
      return;
    }
    if (city.trim().length < 2) {
      toast.error("Ingresa la ciudad de la sede");
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/branches/${editing.id}`, {
          name: name.trim(),
          city: city.trim(),
          address: address.trim() || null,
          phone: phone.trim() || null,
        });
        toast.success("Sede actualizada");
      } else {
        await api.post("/branches", {
          name: name.trim(),
          code: code.trim(),
          city: city.trim(),
          address: address.trim() || undefined,
          phone: phone.trim() || undefined,
        });
        toast.success("Sede creada con caja, estaciones y 6 mesas");
      }
      setModalOpen(false);
      await Promise.all([load(), refreshBranches(), onAuditRefresh()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la sede");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(b: ManagedBranch) {
    try {
      await api.patch(`/branches/${b.id}`, { isActive: !b.isActive });
      toast.success(b.isActive ? "Sede desactivada" : "Sede activada");
      await Promise.all([load(), refreshBranches(), onAuditRefresh()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar la sede");
    }
  }

  const atLimit = branches.length >= maxBranches;

  return (
    <>
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <Building2 className="w-4 h-4 text-amber-500" />
              Sedes y Sucursales
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Cupo del plan: <strong>{branches.length} / {maxBranches}</strong> sede(s). Cada sede opera con cajas, inventario y KDS independientes.
            </p>
          </div>
          <Button onClick={openCreate} disabled={atLimit}>
            <Plus className="w-4 h-4" />
            Nueva sede
          </Button>
        </div>

        {atLimit && maxBranches === 1 && (
          <div className="text-xs rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-slate-800 px-3 py-2 text-zinc-600 dark:text-zinc-300">
            Tu plan actual incluye 1 sede. Si abres otra sucursal, solicita ampliación de cupo en plataforma.
          </div>
        )}

        {loading ? (
          <div className="text-sm text-zinc-500 py-4">Cargando sedes...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {branches.map((b) => {
              const isCurrent = b.id === activeBranchId;
              return (
                <div
                  key={b.id}
                  className={`rounded-xl border p-4 space-y-2.5 ${
                    isCurrent
                      ? "border-amber-500/40 bg-amber-500/5"
                      : "border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold flex items-center gap-2 flex-wrap">
                        <span>{b.name}</span>
                        {isCurrent && <Badge tone="warning">Activa aquí</Badge>}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3 h-3" />
                        {b.city} · código <span className="font-mono">{b.code}</span>
                      </div>
                    </div>
                    <Badge tone={b.isActive ? "success" : "danger"}>
                      {b.isActive ? "Activa" : "Inactiva"}
                    </Badge>
                  </div>

                  {(b.address || b.phone) && (
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      {[b.address, b.phone].filter(Boolean).join(" · ")}
                    </div>
                  )}

                  <div className="text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap gap-3">
                    <span>{b.counts.tables} mesas</span>
                    <span>{b.counts.cashRegisters} caja(s)</span>
                    <span>{b.counts.stations} estación(es)</span>
                    <span>{b.openShiftsCount} turno(s) abierto(s)</span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {!isCurrent && b.isActive && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setActiveBranchId(b.id)}
                      >
                        Cambiar a esta sede
                      </Button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => openEdit(b)}>
                      <Pencil className="w-3.5 h-3.5" />
                      Editar
                    </Button>
                    <Button
                      variant={b.isActive ? "ghost" : "secondary"}
                      size="sm"
                      onClick={() => toggleActive(b)}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {b.isActive ? "Desactivar" : "Activar"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Editar sede" : "Nueva sede"}
        className="max-w-md"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Nombre</label>
            <input
              className={INPUT_CLASS}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!editing && !codeTouched) setCode(slugifyCode(e.target.value));
              }}
              placeholder="Ej. Sede Laureles"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Código único</label>
            <input
              className={INPUT_CLASS}
              value={code}
              onChange={(e) => {
                setCodeTouched(true);
                setCode(e.target.value.toLowerCase());
              }}
              placeholder="laureles"
              disabled={Boolean(editing)}
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Ciudad</label>
            <input
              className={INPUT_CLASS}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Medellín"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Dirección (opcional)</label>
            <input
              className={INPUT_CLASS}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Cra 70 #44-12"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Teléfono (opcional)</label>
            <input
              className={INPUT_CLASS}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="3001234567"
            />
          </div>
          <div className="flex gap-2 pt-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button className="flex-1" onClick={save} disabled={saving}>
              {saving ? "Guardando..." : editing ? "Guardar" : "Crear sede"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
