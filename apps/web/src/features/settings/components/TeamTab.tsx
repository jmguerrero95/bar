import { useCallback, useEffect, useState } from "react";
import { KeyRound, Pencil, Plus, Power, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { UserRole } from "@app/shared";
import api from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { useBranch } from "../../../lib/branch";
import { USER_ROLE_LABELS } from "../../../lib/labels";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Modal } from "../../../components/ui/Modal";
import {
  INPUT_CLASS,
  type CreateUserPayload,
  type ManagedZone,
  type TeamMember,
  type UpdateUserPayload,
} from "./types";

export function TeamTab({
  users,
  onChanged,
}: {
  users: TeamMember[];
  onChanged: () => Promise<void>;
}) {
  const { user } = useAuth();
  const { branches, isMultiBranch, activeBranchId } = useBranch();
  const canAssignAllBranches = Boolean(user?.allBranches);
  const [branchZones, setBranchZones] = useState<ManagedZone[]>([]);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<TeamMember | null>(null);
  const [userForm, setUserForm] = useState({
    name: "",
    username: "",
    password: "",
    role: "WAITER" as UserRole,
    pin: "",
    quickPin: "",
    allBranches: false,
    branchIds: [] as string[],
    allZones: true,
    zoneIds: [] as string[],
  });
  const [clearPin, setClearPin] = useState(false);
  const [clearQuickPin, setClearQuickPin] = useState(false);
  const [savingUser, setSavingUser] = useState(false);

  const loadZones = useCallback(async () => {
    try {
      const res = await api.get("/zones");
      setBranchZones((res.data ?? []) as ManagedZone[]);
    } catch {
      /* optional */
    }
  }, []);

  useEffect(() => {
    void loadZones();
  }, [loadZones, activeBranchId]);

  function openCreateUser() {
    setEditingUser(null);
    setUserForm({
      name: "",
      username: "",
      password: "",
      role: "WAITER",
      pin: "",
      quickPin: "",
      allBranches: false,
      branchIds: activeBranchId ? [activeBranchId] : branches[0] ? [branches[0].id] : [],
      allZones: true,
      zoneIds: [],
    });
    setClearPin(false);
    setClearQuickPin(false);
    setUserModalOpen(true);
  }

  function openEditUser(member: TeamMember) {
    setEditingUser(member);
    setUserForm({
      name: member.name,
      username: member.username,
      password: "",
      role: member.role as UserRole,
      pin: "",
      quickPin: "",
      allBranches: member.allBranches,
      branchIds: (member.branches ?? []).map((b) => b.id),
      allZones: member.allZones ?? true,
      zoneIds: (member.zones ?? []).map((z) => z.id),
    });
    setClearPin(false);
    setClearQuickPin(false);
    setUserModalOpen(true);
  }

  function toggleZoneSelection(zoneId: string) {
    setUserForm((prev) => {
      const exists = prev.zoneIds.includes(zoneId);
      return {
        ...prev,
        zoneIds: exists
          ? prev.zoneIds.filter((id) => id !== zoneId)
          : [...prev.zoneIds, zoneId],
      };
    });
  }

  function toggleBranchSelection(branchId: string) {
    setUserForm((prev) => {
      const exists = prev.branchIds.includes(branchId);
      return {
        ...prev,
        branchIds: exists
          ? prev.branchIds.filter((id) => id !== branchId)
          : [...prev.branchIds, branchId],
      };
    });
  }

  async function saveUser() {
    const name = userForm.name.trim();
    const username = userForm.username.trim().toLowerCase();
    const pin = userForm.pin.trim();

    if (name.length < 2) {
      toast.error("El nombre debe tener al menos 2 caracteres");
      return;
    }
    if (username.length < 3 || !/^[a-z0-9-]+$/.test(username)) {
      toast.error("El usuario debe tener mínimo 3 caracteres: minúsculas, números y guiones");
      return;
    }
    if (!editingUser && userForm.password.length < 6) {
      toast.error("La contraseña debe tener al menos 6 caracteres");
      return;
    }
    if (editingUser && userForm.password !== "" && userForm.password.length < 6) {
      toast.error("La nueva contraseña debe tener al menos 6 caracteres");
      return;
    }
    if (!clearPin && pin !== "" && !/^\d{4,6}$/.test(pin)) {
      toast.error("El PIN debe tener entre 4 y 6 dígitos");
      return;
    }
    const quickPin = userForm.quickPin.trim();
    if (!clearQuickPin && quickPin !== "" && !/^\d{4,6}$/.test(quickPin)) {
      toast.error("El PIN rápido debe tener entre 4 y 6 dígitos");
      return;
    }
    if (isMultiBranch && !userForm.allBranches && userForm.branchIds.length === 0) {
      toast.error("Asigna al menos una sede al integrante");
      return;
    }

    setSavingUser(true);
    try {
      if (editingUser) {
        const payload: UpdateUserPayload = {
          name,
          role: userForm.role,
          allZones: userForm.allZones,
          zoneIds: userForm.allZones ? [] : userForm.zoneIds,
        };
        if (userForm.password !== "") payload.password = userForm.password;
        if (clearPin) payload.pin = null;
        else if (userForm.role === "OWNER" && pin !== "") payload.pin = pin;
        if (clearQuickPin) payload.quickPin = null;
        else if (quickPin !== "") payload.quickPin = quickPin;
        if (isMultiBranch || !canAssignAllBranches) {
          payload.allBranches = canAssignAllBranches ? userForm.allBranches : false;
          payload.branchIds = payload.allBranches ? [] : userForm.branchIds;
        }
        await api.patch(`/users/${editingUser.id}`, payload);
        toast.success("Integrante actualizado");
      } else {
        const effectiveAllBranches = canAssignAllBranches ? userForm.allBranches : false;
        const payload: CreateUserPayload = {
          name,
          username,
          password: userForm.password,
          role: userForm.role,
          allZones: userForm.allZones,
          zoneIds: userForm.allZones ? [] : userForm.zoneIds,
          ...(isMultiBranch || !canAssignAllBranches
            ? {
                allBranches: effectiveAllBranches,
                branchIds: effectiveAllBranches ? [] : userForm.branchIds,
              }
            : {}),
        };
        if (userForm.role === "OWNER" && pin !== "") payload.pin = pin;
        if (quickPin !== "") payload.quickPin = quickPin;
        await api.post("/users", payload);
        toast.success("Integrante creado");
      }
      setUserModalOpen(false);
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el integrante");
    } finally {
      setSavingUser(false);
    }
  }

  async function toggleUser(member: TeamMember) {
    try {
      await api.patch(`/users/${member.id}`, { isActive: !member.isActive });
      toast.success(member.isActive ? "Integrante desactivado" : "Integrante activado");
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar el integrante");
    }
  }

  return (
    <>
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Equipo y Roles</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {users.length} integrante(s) registrado(s)
            </p>
          </div>
          <Button onClick={openCreateUser}>
            <Plus className="w-4 h-4" />
            Nuevo integrante
          </Button>
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400">
                <th className="text-left py-2 pr-2">Integrante</th>
                <th className="text-left py-2 px-2">Rol</th>
                {isMultiBranch && <th className="text-left py-2 px-2">Sedes</th>}
                <th className="text-left py-2 px-2">PIN</th>
                <th className="text-left py-2 px-2">Estado</th>
                <th className="text-right py-2 pl-2">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {users.map((member) => (
                <tr
                  key={member.id}
                  className="border-t border-slate-100 dark:border-slate-800"
                >
                  <td className="py-2.5 pr-2">
                    <div className="font-medium">{member.name}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      @{member.username}
                    </div>
                  </td>
                  <td className="py-2.5 px-2 whitespace-nowrap">
                    <Badge tone={member.role === "OWNER" ? "warning" : "neutral"}>
                      {USER_ROLE_LABELS[member.role] ?? member.role}
                    </Badge>
                  </td>
                  {isMultiBranch && (
                    <td className="py-2.5 px-2">
                      {member.allBranches ? (
                        <Badge tone="info">Todas las sedes</Badge>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {(member.branches ?? []).map((b) => (
                            <Badge key={b.id} tone="neutral">
                              {b.name}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </td>
                  )}
                  <td className="py-2.5 px-2 whitespace-nowrap">
                    {member.hasPin ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Activo
                      </span>
                    ) : (
                      <span className="text-xs text-zinc-400">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-2 whitespace-nowrap">
                    <Badge tone={member.isActive ? "success" : "danger"}>
                      {member.isActive ? "Activo" : "Inactivo"}
                    </Badge>
                  </td>
                  <td className="py-2.5 pl-2 whitespace-nowrap">
                    <div className="flex justify-end gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => openEditUser(member)}>
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </Button>
                      <Button
                        variant={member.isActive ? "ghost" : "secondary"}
                        size="sm"
                        onClick={() => toggleUser(member)}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {member.isActive ? "Desactivar" : "Activar"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="md:hidden space-y-3">
          {users.map((member) => (
            <div
              key={member.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{member.name}</div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">{member.username}</div>
                </div>
                <Badge tone={member.isActive ? "success" : "danger"}>
                  {member.isActive ? "Activo" : "Inactivo"}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={member.role === "OWNER" ? "warning" : "neutral"}>
                  {USER_ROLE_LABELS[member.role] ?? member.role}
                </Badge>
                {isMultiBranch && (
                  <Badge tone={member.allBranches ? "info" : "neutral"}>
                    {member.allBranches
                      ? "Todas las sedes"
                      : `${(member.branches ?? []).length} sede(s)`}
                  </Badge>
                )}
                <span className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5" />
                  {member.hasPin ? "PIN activo" : "Sin PIN"}
                </span>
              </div>
              <div className="flex gap-2 pt-1">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => openEditUser(member)}>
                  <Pencil className="w-3.5 h-3.5" />
                  Editar
                </Button>
                <Button
                  variant={member.isActive ? "ghost" : "secondary"}
                  size="sm"
                  className="flex-1"
                  onClick={() => toggleUser(member)}
                >
                  <Power className="w-3.5 h-3.5" />
                  {member.isActive ? "Desactivar" : "Activar"}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title={editingUser ? "Editar integrante" : "Nuevo integrante"}
        className="max-w-lg"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Nombre</label>
            <input
              className={INPUT_CLASS}
              value={userForm.name}
              onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
              placeholder="Nombre completo"
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Usuario</label>
            <input
              className={INPUT_CLASS}
              value={userForm.username}
              onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
              placeholder="usuario"
              disabled={Boolean(editingUser)}
            />
            {editingUser && (
              <p className="text-[11px] text-zinc-400 mt-1">
                El nombre de usuario no se puede modificar.
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Rol</label>
            <select
              className={INPUT_CLASS}
              value={userForm.role}
              onChange={(e) => {
                const role = e.target.value as UserRole;
                setUserForm((prev) => ({
                  ...prev,
                  role,
                  allBranches: role === "OWNER" ? true : prev.allBranches,
                }));
              }}
            >
              {Object.entries(USER_ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {(isMultiBranch || !canAssignAllBranches) && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2">
              {canAssignAllBranches && (
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={userForm.allBranches}
                    onChange={(e) =>
                      setUserForm((prev) => ({ ...prev, allBranches: e.target.checked }))
                    }
                  />
                  Acceso a todas las sedes del negocio
                </label>
              )}
              {(!canAssignAllBranches || !userForm.allBranches) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {branches.map((b) => (
                    <label
                      key={b.id}
                      className="flex items-center gap-2 text-xs p-2 rounded-lg border border-slate-200 dark:border-zinc-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={userForm.branchIds.includes(b.id)}
                        onChange={() => toggleBranchSelection(b.id)}
                      />
                      <span className="truncate">
                        {b.name} ({b.city})
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              {editingUser ? "Nueva contraseña (opcional)" : "Contraseña"}
            </label>
            <input
              type="password"
              className={INPUT_CLASS}
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              placeholder={editingUser ? "Dejar vacío para no cambiar" : "Mínimo 6 caracteres"}
            />
          </div>

          {branchZones.length > 0 && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-2">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={userForm.allZones}
                  onChange={(e) =>
                    setUserForm((prev) => ({ ...prev, allZones: e.target.checked }))
                  }
                />
                Acceso a todos los pisos y zonas
              </label>
              {!userForm.allZones && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {branchZones.map((z) => (
                    <label
                      key={z.id}
                      className="flex items-center gap-2 text-xs p-2 rounded-lg border border-slate-200 dark:border-zinc-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={userForm.zoneIds.includes(z.id)}
                        onChange={() => toggleZoneSelection(z.id)}
                      />
                      <span className="truncate">
                        P{z.floorNumber} · {z.name}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              PIN rápido de cambio en barra/salón (4 a 6 dígitos · opcional)
            </label>
            <input
              className={INPUT_CLASS}
              value={userForm.quickPin}
              onChange={(e) => setUserForm({ ...userForm, quickPin: e.target.value })}
              placeholder={
                editingUser?.hasQuickPin
                  ? "Dejar vacío para conservar actual"
                  : "Ej. 4589 (único en el local)"
              }
              inputMode="numeric"
              disabled={clearQuickPin}
            />
            {editingUser?.hasQuickPin && (
              <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={clearQuickPin}
                  onChange={(e) => {
                    setClearQuickPin(e.target.checked);
                    if (e.target.checked) setUserForm({ ...userForm, quickPin: "" });
                  }}
                />
                Quitar PIN rápido
              </label>
            )}
          </div>

          {userForm.role === "OWNER" && (
            <div className="space-y-2">
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                PIN de autorización (4 a 6 dígitos)
              </label>
              <input
                className={INPUT_CLASS}
                value={userForm.pin}
                onChange={(e) => setUserForm({ ...userForm, pin: e.target.value })}
                placeholder={editingUser ? "Dejar vacío para no cambiar" : "Ej. 1234"}
                inputMode="numeric"
                disabled={clearPin}
              />
              {editingUser && editingUser.hasPin && (
                <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={clearPin}
                    onChange={(e) => {
                      setClearPin(e.target.checked);
                      if (e.target.checked) setUserForm({ ...userForm, pin: "" });
                    }}
                  />
                  Quitar PIN actual
                </label>
              )}
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setUserModalOpen(false)}
              disabled={savingUser}
            >
              Cancelar
            </Button>
            <Button className="flex-1" onClick={saveUser} disabled={savingUser}>
              {savingUser ? "Guardando..." : editingUser ? "Guardar cambios" : "Crear integrante"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
