import { useEffect, useState } from "react";
import {
  Users,
  LayoutGrid,
  History,
  Plus,
  Pencil,
  Power,
  KeyRound,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Modal } from "../../components/ui/Modal";
import { USER_ROLE_LABELS } from "../../lib/labels";
import { formatCop } from "../../lib/utils";
import api from "../../lib/api";
import { toast } from "sonner";
import type { UserRole } from "@app/shared";

interface TeamMember {
  id: string;
  name: string;
  username: string;
  role: string;
  isActive: boolean;
  hasPin: boolean;
  createdAt: string;
}

interface ManagedTable {
  id: string;
  name: string;
  number: number;
  capacity: number;
  zone: string;
  isActive: boolean;
  status: string;
  hasOpenOrder: boolean;
  orderId: string | null;
  totalCop: number;
  paidCop: number;
}

interface AuditEntry {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  user: { name: string; role: string } | null;
}

interface CreateUserPayload {
  name: string;
  username: string;
  password: string;
  role: UserRole;
  pin?: string;
}

interface UpdateUserPayload {
  name?: string;
  role?: UserRole;
  isActive?: boolean;
  password?: string;
  pin?: string | null;
}

type Tab = "team" | "tables" | "audit";

const AUDIT_ACTION_LABELS: Record<string, string> = {
  USER_CREATED: "Integrante creado",
  USER_UPDATED: "Integrante actualizado",
  USER_ACTIVATED: "Integrante activado",
  USER_DEACTIVATED: "Integrante desactivado",
  USER_ROLE_CHANGED: "Rol actualizado",
  PIN_CHANGED: "PIN actualizado",
  PASSWORD_CHANGED: "Contraseña actualizada",
  TABLE_CREATED: "Mesa creada",
  TABLE_UPDATED: "Mesa actualizada",
  TABLE_ACTIVATED: "Mesa activada",
  TABLE_DEACTIVATED: "Mesa desactivada",
  PRODUCT_PRICE_CHANGED: "Precio actualizado",
  ORDER_DISCOUNT_APPLIED: "Descuento aplicado",
};

const DEFAULT_ZONES = ["Salón Principal", "Barra", "Terraza", "VIP"];

const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm focus:border-amber-500";

function metaString(meta: Record<string, unknown> | null, key: string): string | null {
  if (!meta) return null;
  const value = meta[key];
  return typeof value === "string" ? value : null;
}

function metaNumber(meta: Record<string, unknown> | null, key: string): number | null {
  if (!meta) return null;
  const value = meta[key];
  return typeof value === "number" ? value : null;
}

function metaBoolean(meta: Record<string, unknown> | null, key: string): boolean | null {
  if (!meta) return null;
  const value = meta[key];
  return typeof value === "boolean" ? value : null;
}

function auditDetail(entry: AuditEntry): string {
  const meta = entry.metadata;

  if (entry.action === "PRODUCT_PRICE_CHANGED") {
    const name = metaString(meta, "name") ?? "Producto";
    const from = metaNumber(meta, "from");
    const to = metaNumber(meta, "to");
    return `${name}: ${from !== null ? formatCop(from) : "—"} → ${to !== null ? formatCop(to) : "—"}`;
  }

  if (entry.action === "USER_ROLE_CHANGED") {
    const from = metaString(meta, "from");
    const to = metaString(meta, "to");
    return `${from ? (USER_ROLE_LABELS[from] ?? from) : "—"} → ${to ? (USER_ROLE_LABELS[to] ?? to) : "—"}`;
  }

  if (entry.action === "ORDER_DISCOUNT_APPLIED") {
    const orderNumber = metaNumber(meta, "orderNumber");
    const discountCop = metaNumber(meta, "discountCop");
    const reason = metaString(meta, "reason");
    const authorizedByName = metaString(meta, "authorizedByName");
    const parts = [
      orderNumber !== null ? `Comanda #${orderNumber}` : "Comanda",
      discountCop !== null ? formatCop(discountCop) : "—",
      authorizedByName ? `autorizó ${authorizedByName}` : null,
      reason ? `motivo: ${reason}` : null,
    ].filter((part): part is string => Boolean(part));
    return parts.join(" · ");
  }

  if (entry.action === "PIN_CHANGED") {
    return metaBoolean(meta, "cleared") ? "PIN eliminado" : "PIN asignado";
  }

  if (entry.entity === "Table") {
    const name = metaString(meta, "name") ?? "Mesa";
    const zone = metaString(meta, "zone");
    return zone ? `${name} · ${zone}` : name;
  }

  const name = metaString(meta, "name");
  const username = metaString(meta, "username");
  if (name && username) return `${name} (${username})`;
  if (name) return name;
  if (username) return username;
  return "—";
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "short",
    timeStyle: "short",
  });
}

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("team");
  const [loading, setLoading] = useState(true);

  const [users, setUsers] = useState<TeamMember[]>([]);
  const [tables, setTables] = useState<ManagedTable[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<TeamMember | null>(null);
  const [userForm, setUserForm] = useState({
    name: "",
    username: "",
    password: "",
    role: "WAITER" as UserRole,
    pin: "",
  });
  const [clearPin, setClearPin] = useState(false);
  const [savingUser, setSavingUser] = useState(false);

  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [editingTable, setEditingTable] = useState<ManagedTable | null>(null);
  const [tableForm, setTableForm] = useState({
    name: "",
    number: "",
    capacity: "4",
    zone: "Salón Principal",
  });
  const [savingTable, setSavingTable] = useState(false);

  const nextTableNumber = tables.reduce((max, t) => Math.max(max, t.number), 0) + 1;
  const zoneSuggestions = Array.from(
    new Set([...tables.map((t) => t.zone), ...DEFAULT_ZONES]),
  );
  const zones = Array.from(new Set(tables.map((t) => t.zone))).sort((a, b) => {
    if (a === "Salón Principal") return -1;
    if (b === "Salón Principal") return 1;
    return a.localeCompare(b);
  });

  async function loadUsers() {
    const res = await api.get("/users");
    setUsers(res.data as TeamMember[]);
  }

  async function loadTables() {
    const res = await api.get("/tables/manage");
    setTables(res.data as ManagedTable[]);
  }

  async function loadAudit() {
    const res = await api.get("/audit?limit=100");
    setAudit(res.data as AuditEntry[]);
  }

  async function loadAll() {
    try {
      await Promise.all([loadUsers(), loadTables(), loadAudit()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al cargar los ajustes");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function openCreateUser() {
    setEditingUser(null);
    setUserForm({ name: "", username: "", password: "", role: "WAITER", pin: "" });
    setClearPin(false);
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
    });
    setClearPin(false);
    setUserModalOpen(true);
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

    setSavingUser(true);
    try {
      if (editingUser) {
        const payload: UpdateUserPayload = { name, role: userForm.role };
        if (userForm.password !== "") payload.password = userForm.password;
        if (clearPin) payload.pin = null;
        else if (userForm.role === "OWNER" && pin !== "") payload.pin = pin;
        await api.patch(`/users/${editingUser.id}`, payload);
        toast.success("Integrante actualizado");
      } else {
        const payload: CreateUserPayload = {
          name,
          username,
          password: userForm.password,
          role: userForm.role,
        };
        if (userForm.role === "OWNER" && pin !== "") payload.pin = pin;
        await api.post("/users", payload);
        toast.success("Integrante creado");
      }
      setUserModalOpen(false);
      await Promise.all([loadUsers(), loadAudit()]);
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
      await Promise.all([loadUsers(), loadAudit()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar el integrante");
    }
  }

  function openCreateTable() {
    setEditingTable(null);
    setTableForm({
      name: `Mesa ${nextTableNumber}`,
      number: String(nextTableNumber),
      capacity: "4",
      zone: zones[0] ?? "Salón Principal",
    });
    setTableModalOpen(true);
  }

  function openEditTable(table: ManagedTable) {
    setEditingTable(table);
    setTableForm({
      name: table.name,
      number: String(table.number),
      capacity: String(table.capacity),
      zone: table.zone,
    });
    setTableModalOpen(true);
  }

  async function saveTable() {
    const name = tableForm.name.trim();
    const zone = tableForm.zone.trim();
    const number = Number(tableForm.number);
    const capacity = Number(tableForm.capacity);

    if (name.length < 1) {
      toast.error("El nombre de la mesa es obligatorio");
      return;
    }
    if (!Number.isInteger(number) || number < 1) {
      toast.error("El número de mesa debe ser mayor o igual a 1");
      return;
    }
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) {
      toast.error("La capacidad debe estar entre 1 y 50 personas");
      return;
    }
    if (zone.length < 1) {
      toast.error("La zona es obligatoria");
      return;
    }

    setSavingTable(true);
    try {
      if (editingTable) {
        await api.patch(`/tables/${editingTable.id}`, { name, number, capacity, zone });
        toast.success("Mesa actualizada");
      } else {
        await api.post("/tables", { name, number, capacity, zone });
        toast.success("Mesa creada");
      }
      setTableModalOpen(false);
      await Promise.all([loadTables(), loadAudit()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la mesa");
    } finally {
      setSavingTable(false);
    }
  }

  async function toggleTable(table: ManagedTable) {
    try {
      await api.patch(`/tables/${table.id}`, { isActive: !table.isActive });
      toast.success(table.isActive ? "Mesa desactivada" : "Mesa activada");
      await Promise.all([loadTables(), loadAudit()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar la mesa");
    }
  }

  if (loading) {
    return <div className="p-4 text-zinc-400">Cargando ajustes...</div>;
  }

  const tabs: { id: Tab; label: string; icon: typeof Users }[] = [
    { id: "team", label: "Equipo y Roles", icon: Users },
    { id: "tables", label: "Mesas y Zonas", icon: LayoutGrid },
    { id: "audit", label: "Auditoría", icon: History },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display">Ajustes del Local</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Administra el equipo, las mesas y revisa la trazabilidad del negocio.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl w-fit">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition ${
              tab === t.id
                ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow"
                : "text-zinc-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
          </button>
        ))}
      </div>

      {tab === "team" && (
        <Card className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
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
                  <th className="text-left py-2">Nombre</th>
                  <th className="text-left py-2">Usuario</th>
                  <th className="text-left py-2">Rol</th>
                  <th className="text-left py-2">PIN</th>
                  <th className="text-left py-2">Estado</th>
                  <th className="text-right py-2">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {users.map((member) => (
                  <tr
                    key={member.id}
                    className="border-t border-slate-100 dark:border-slate-800"
                  >
                    <td className="py-2.5 font-medium">{member.name}</td>
                    <td className="py-2.5 text-zinc-500 dark:text-zinc-400">{member.username}</td>
                    <td className="py-2.5">
                      <Badge tone={member.role === "OWNER" ? "warning" : "neutral"}>
                        {USER_ROLE_LABELS[member.role] ?? member.role}
                      </Badge>
                    </td>
                    <td className="py-2.5">
                      {member.hasPin ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          PIN activo
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-400">Sin PIN</span>
                      )}
                    </td>
                    <td className="py-2.5">
                      <Badge tone={member.isActive ? "success" : "danger"}>
                        {member.isActive ? "Activo" : "Inactivo"}
                      </Badge>
                    </td>
                    <td className="py-2.5">
                      <div className="flex justify-end gap-2">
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
      )}

      {tab === "tables" && (
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Mesas y Zonas</h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {tables.length} mesa(s) en {zones.length} zona(s)
                </p>
              </div>
              <Button onClick={openCreateTable}>
                <Plus className="w-4 h-4" />
                Nueva mesa
              </Button>
            </div>

            <div className="flex flex-wrap gap-2">
              {zones.map((zone) => {
                const zoneTables = tables.filter((t) => t.zone === zone);
                const activeCount = zoneTables.filter((t) => t.isActive).length;
                return (
                  <div
                    key={zone}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-zinc-900 px-3 py-1.5 text-xs"
                  >
                    <MapPin className="w-3.5 h-3.5 text-amber-500" />
                    <span className="font-medium">{zone}</span>
                    <span className="text-zinc-500 dark:text-zinc-400">
                      {activeCount}/{zoneTables.length} activas
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>

          {zones.map((zone) => {
            const zoneTables = tables.filter((t) => t.zone === zone);
            return (
              <Card key={zone} className="p-4 space-y-3">
                <h3 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                  {zone}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {zoneTables.map((table) => (
                    <div
                      key={table.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold">
                            {table.name}
                            <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400">
                              #{table.number}
                            </span>
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            Capacidad {table.capacity} · {table.zone}
                          </div>
                        </div>
                        <Badge tone={table.isActive ? "success" : "danger"}>
                          {table.isActive ? "Activa" : "Inactiva"}
                        </Badge>
                      </div>
                      {table.hasOpenOrder && (
                        <div className="text-xs text-amber-600 dark:text-amber-400">
                          Con comanda abierta · {formatCop(table.totalCop - table.paidCop)}
                        </div>
                      )}
                      <div className="flex gap-2 pt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1"
                          onClick={() => openEditTable(table)}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Editar
                        </Button>
                        <Button
                          variant={table.isActive ? "ghost" : "secondary"}
                          size="sm"
                          className="flex-1"
                          onClick={() => toggleTable(table)}
                        >
                          <Power className="w-3.5 h-3.5" />
                          {table.isActive ? "Desactivar" : "Activar"}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {tab === "audit" && (
        <Card className="p-4 space-y-3">
          <div>
            <h2 className="font-semibold">Auditoría</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Últimos {audit.length} eventos del local (hora Colombia)
            </p>
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400">
                  <th className="text-left py-2">Acción</th>
                  <th className="text-left py-2">Responsable</th>
                  <th className="text-left py-2">Fecha y hora</th>
                  <th className="text-left py-2">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {audit.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-zinc-500 dark:text-zinc-400">
                      Sin eventos registrados
                    </td>
                  </tr>
                )}
                {audit.map((entry) => (
                  <tr key={entry.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-2.5">
                      <span className="font-medium">
                        {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                      </span>
                      <div className="text-[11px] text-zinc-400">{entry.entity}</div>
                    </td>
                    <td className="py-2.5">
                      {entry.user ? (
                        <span>
                          {entry.user.name}
                          <span className="text-xs text-zinc-500 dark:text-zinc-400">
                            {" "}
                            · {USER_ROLE_LABELS[entry.user.role] ?? entry.user.role}
                          </span>
                        </span>
                      ) : (
                        <span className="text-zinc-400">Sistema</span>
                      )}
                    </td>
                    <td className="py-2.5 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                      {formatDateTime(entry.createdAt)}
                    </td>
                    <td className="py-2.5 text-xs text-zinc-600 dark:text-zinc-300">
                      {auditDetail(entry)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden space-y-3">
            {audit.length === 0 && (
              <div className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
                Sin eventos registrados
              </div>
            )}
            {audit.map((entry) => (
              <div
                key={entry.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-sm">
                    {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                  </span>
                  <span className="text-[11px] text-zinc-400 tabular-nums">
                    {formatDateTime(entry.createdAt)}
                  </span>
                </div>
                <div className="text-xs text-zinc-600 dark:text-zinc-300">{auditDetail(entry)}</div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  {entry.user ? `${entry.user.name} · ${USER_ROLE_LABELS[entry.user.role] ?? entry.user.role}` : "Sistema"}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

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
              onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
            >
              {Object.entries(USER_ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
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

      <Modal
        open={tableModalOpen}
        onClose={() => setTableModalOpen(false)}
        title={editingTable ? "Editar mesa" : "Nueva mesa"}
        className="max-w-lg"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Nombre</label>
            <input
              className={INPUT_CLASS}
              value={tableForm.name}
              onChange={(e) => setTableForm({ ...tableForm, name: e.target.value })}
              placeholder="Ej. Mesa 11"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Número</label>
              <input
                type="number"
                className={INPUT_CLASS}
                value={tableForm.number}
                onChange={(e) => setTableForm({ ...tableForm, number: e.target.value })}
                placeholder="11"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Capacidad</label>
              <input
                type="number"
                className={INPUT_CLASS}
                value={tableForm.capacity}
                onChange={(e) => setTableForm({ ...tableForm, capacity: e.target.value })}
                placeholder="4"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Zona</label>
            <input
              className={INPUT_CLASS}
              value={tableForm.zone}
              onChange={(e) => setTableForm({ ...tableForm, zone: e.target.value })}
              placeholder="Salón Principal"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {zoneSuggestions.map((zone) => (
                <button
                  key={zone}
                  type="button"
                  onClick={() => setTableForm({ ...tableForm, zone })}
                  className={`px-2.5 py-1 rounded-lg text-xs border transition ${
                    tableForm.zone === zone
                      ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 hover:border-slate-300"
                  }`}
                >
                  {zone}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setTableModalOpen(false)}
              disabled={savingTable}
            >
              Cancelar
            </Button>
            <Button className="flex-1" onClick={saveTable} disabled={savingTable}>
              {savingTable ? "Guardando..." : editingTable ? "Guardar cambios" : "Crear mesa"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
