import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Power, UserCheck } from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { useBranch } from "../../../lib/branch";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Modal } from "../../../components/ui/Modal";
import { INPUT_CLASS } from "./types";

interface PromoterRow {
  id: string;
  name: string;
  phone: string | null;
  docNumber: string | null;
  branchId: string | null;
  branch?: { id: string; name: string } | null;
  commissionCoverPct: number;
  commissionVipPct: number;
  commissionBottlePct: number;
  isActive: boolean;
}

export function PromotersTab({ onAuditRefresh }: { onAuditRefresh?: () => void }) {
  const { user } = useAuth();
  const { branches, isMultiBranch, activeBranchId } = useBranch();
  const [promoters, setPromoters] = useState<PromoterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PromoterRow | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [docNumber, setDocNumber] = useState("");
  const [branchId, setBranchId] = useState("");
  const [commissionCoverPct, setCommissionCoverPct] = useState("10");
  const [commissionVipPct, setCommissionVipPct] = useState("5");

  const loadPromoters = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/promoters");
      setPromoters((res.data ?? []) as PromoterRow[]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando promotores");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPromoters();
  }, [loadPromoters, activeBranchId]);

  function openCreate() {
    setEditing(null);
    setName("");
    setPhone("");
    setDocNumber("");
    setBranchId(user?.allBranches ? "" : (activeBranchId ?? branches[0]?.id ?? ""));
    setCommissionCoverPct("10");
    setCommissionVipPct("5");
    setModalOpen(true);
  }

  function openEdit(p: PromoterRow) {
    setEditing(p);
    setName(p.name);
    setPhone(p.phone ?? "");
    setDocNumber(p.docNumber ?? "");
    setBranchId(p.branchId ?? "");
    setCommissionCoverPct(String(p.commissionCoverPct));
    setCommissionVipPct(String(p.commissionVipPct));
    setModalOpen(true);
  }

  async function savePromoter() {
    if (name.trim().length < 2) {
      toast.error("El nombre del promotor es obligatorio");
      return;
    }
    const coverPct = Math.min(100, Math.max(0, Math.trunc(Number(commissionCoverPct) || 0)));
    const vipPct = Math.min(100, Math.max(0, Math.trunc(Number(commissionVipPct) || 0)));

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        phone: phone.trim() || null,
        docNumber: docNumber.trim() || null,
        branchId: branchId || null,
        commissionCoverPct: coverPct,
        commissionVipPct: vipPct,
      };
      if (editing) {
        await api.patch(`/promoters/${editing.id}`, payload);
        toast.success("Promotor actualizado");
      } else {
        await api.post("/promoters", payload);
        toast.success("Promotor creado");
      }
      setModalOpen(false);
      await loadPromoters();
      onAuditRefresh?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el promotor");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(p: PromoterRow) {
    try {
      await api.patch(`/promoters/${p.id}`, { isActive: !p.isActive });
      toast.success(p.isActive ? "Promotor desactivado" : "Promotor activado");
      await loadPromoters();
      onAuditRefresh?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error actualizando estado");
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-amber-500" />
            Promotores y Relaciones Públicas (RRPP)
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Configura comisiones por venta de covers en taquilla y consumo en palcos VIP.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="w-4 h-4" />
          Nuevo promotor
        </Button>
      </Card>

      <Card className="p-4">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400 border-b border-slate-200 dark:border-slate-800">
                <th className="text-left py-2 pr-2">Promotor</th>
                <th className="text-left py-2 px-2">Contacto</th>
                <th className="text-right py-2 px-2">Cover / VIP</th>
                <th className="text-center py-2 px-2">Estado</th>
                <th className="text-right py-2 pl-2">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {!loading && promoters.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-zinc-500 dark:text-zinc-400">
                    Sin promotores registrados
                  </td>
                </tr>
              )}
              {promoters.map((p) => (
                <tr
                  key={p.id}
                  className="border-t border-slate-100 dark:border-slate-800"
                >
                  <td className="py-2.5 pr-2">
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-[11px] text-zinc-500">
                      {p.branch?.name ?? "Todas las sedes"}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 text-xs text-zinc-600 dark:text-zinc-300 tabular-nums">
                    <div>{p.phone ?? "—"}</div>
                    {p.docNumber && (
                      <div className="text-zinc-500">CC: {p.docNumber}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-right font-semibold tabular-nums whitespace-nowrap">
                    {p.commissionCoverPct}% / {p.commissionVipPct}%
                  </td>
                  <td className="py-2.5 px-2 text-center whitespace-nowrap">
                    <Badge tone={p.isActive ? "success" : "danger"}>
                      {p.isActive ? "Activo" : "Inactivo"}
                    </Badge>
                  </td>
                  <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                    <div className="flex justify-end gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => openEdit(p)}>
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </Button>
                      <Button
                        variant={p.isActive ? "ghost" : "secondary"}
                        size="sm"
                        onClick={() => toggleActive(p)}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {p.isActive ? "Desactivar" : "Activar"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="md:hidden space-y-3">
          {!loading && promoters.length === 0 && (
            <div className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Sin promotores registrados
            </div>
          )}
          {promoters.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{p.name}</div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    {p.branch?.name ?? "Todas las sedes"}
                    {p.phone ? ` · ${p.phone}` : ""}
                    {p.docNumber ? ` · CC ${p.docNumber}` : ""}
                  </div>
                </div>
                <Badge tone={p.isActive ? "success" : "danger"}>
                  {p.isActive ? "Activo" : "Inactivo"}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Cover: </span>
                  <strong className="tabular-nums">{p.commissionCoverPct}%</strong>
                </div>
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Palcos VIP: </span>
                  <strong className="tabular-nums">{p.commissionVipPct}%</strong>
                </div>
              </div>
              <div className="flex gap-2 pt-1">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => openEdit(p)}>
                  <Pencil className="w-3.5 h-3.5" />
                  Editar
                </Button>
                <Button
                  variant={p.isActive ? "ghost" : "secondary"}
                  size="sm"
                  className="flex-1"
                  onClick={() => toggleActive(p)}
                >
                  <Power className="w-3.5 h-3.5" />
                  {p.isActive ? "Desactivar" : "Activar"}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Editar promotor RRPP" : "Nuevo promotor RRPP"}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              Nombre completo *
            </label>
            <input
              className={INPUT_CLASS}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Camilo Restrepo"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Cédula / Documento
              </label>
              <input
                className={INPUT_CLASS}
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="1020..."
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                WhatsApp / Teléfono
              </label>
              <input
                className={INPUT_CLASS}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="300..."
              />
            </div>
          </div>
          {(isMultiBranch || !user?.allBranches) && (
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                {user?.allBranches ? "Sede asignada (vacío = global)" : "Sede asignada"}
              </label>
              <select
                className={INPUT_CLASS}
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
              >
                {user?.allBranches && <option value="">Todas las sedes (Global)</option>}
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                % Comisión por Cover
              </label>
              <input
                type="number"
                min={0}
                max={100}
                className={INPUT_CLASS}
                value={commissionCoverPct}
                onChange={(e) => setCommissionCoverPct(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                % Comisión Palcos VIP
              </label>
              <input
                type="number"
                min={0}
                max={100}
                className={INPUT_CLASS}
                value={commissionVipPct}
                onChange={(e) => setCommissionVipPct(e.target.value)}
              />
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => setModalOpen(false)}
              className="flex-1"
            >
              Cancelar
            </Button>
            <Button onClick={savePromoter} disabled={saving} className="flex-1">
              {saving ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
