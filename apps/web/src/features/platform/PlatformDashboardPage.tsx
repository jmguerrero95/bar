import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import platformApi, {
  clearPlatformSessionSafe,
  getPlatformUser,
  PLAN_LABELS,
  PLATFORM_TOKEN_KEY,
  STATUS_LABELS,
  STATUS_TONES,
} from "../../lib/platformApi";
import type {
  CreateTenantPayload,
  PlatformTenant,
  UpdateTenantPayload,
} from "../../lib/platformApi";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { Modal } from "../../components/ui/Modal";

type StatusFilter = "ALL" | PlatformTenant["status"];

const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm focus:border-amber-500";
const LABEL_CLASS = "block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5";

function formatDate(value: string | null): string {
  if (!value) return "Sin vencimiento";
  return new Date(value).toLocaleDateString("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "medium",
  });
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export default function PlatformDashboardPage() {
  const navigate = useNavigate();
  const [tenants, setTenants] = useState<PlatformTenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [showCreate, setShowCreate] = useState(false);
  const [editTenant, setEditTenant] = useState<PlatformTenant | null>(null);
  const [resetTenant, setResetTenant] = useState<PlatformTenant | null>(null);
  const [statusTenant, setStatusTenant] = useState<PlatformTenant | null>(null);
  const [statusChanging, setStatusChanging] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [createdInfo, setCreatedInfo] = useState<{
    tenantName: string;
    slug: string;
    ownerUsername: string;
    ownerPassword: string;
    ownerPin: string;
  } | null>(null);

  const platformUser = getPlatformUser();

  const fetchTenants = useCallback(
    async (silent = false) => {
      if (!localStorage.getItem(PLATFORM_TOKEN_KEY)) {
        navigate("/admin/login", { replace: true });
        return;
      }
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await platformApi.get("/tenants");
        setTenants(res.data as PlatformTenant[]);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Error al cargar locales");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [navigate],
  );

  useEffect(() => {
    fetchTenants();
  }, [fetchTenants]);

  useEffect(() => {
    const handleExpired = () =>
      navigate("/admin/login", { replace: true });
    window.addEventListener("platform:expired", handleExpired);
    return () => window.removeEventListener("platform:expired", handleExpired);
  }, [navigate]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return tenants.filter((tenant) => {
      if (statusFilter !== "ALL" && tenant.status !== statusFilter) return false;
      if (!term) return true;
      return (
        tenant.name.toLowerCase().includes(term) ||
        tenant.slug.toLowerCase().includes(term)
      );
    });
  }, [tenants, search, statusFilter]);

  const kpis = useMemo(
    () => ({
      total: tenants.length,
      active: tenants.filter((t) => t.status === "ACTIVE").length,
      trial: tenants.filter((t) => t.status === "TRIAL").length,
      suspended: tenants.filter((t) => t.status === "SUSPENDED").length,
      users: tenants.reduce((sum, t) => sum + t.counts.users, 0),
      openShifts: tenants.filter((t) => t.hasOpenShift).length,
    }),
    [tenants],
  );

  function logout() {
    clearPlatformSessionSafe();
    navigate("/admin/login", { replace: true });
  }

  async function applyStatus(
    tenant: PlatformTenant,
    status: "ACTIVE" | "SUSPENDED",
  ) {
    setStatusChanging(true);
    setStatusError(null);
    try {
      await platformApi.patch(`/tenants/${tenant.id}`, { status });
      toast.success(
        status === "SUSPENDED" ? "Local suspendido" : "Local activado",
      );
      setStatusTenant(null);
      await fetchTenants(true);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : "Error al cambiar el estado",
      );
    } finally {
      setStatusChanging(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Top bar */}
      <header className="bg-[#020617] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="font-display font-bold leading-tight">
                Consola de Plataforma
              </div>
              <div className="text-xs text-slate-400">Super-Admin · Bar Tomadero</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-xs text-slate-400">
              {platformUser?.username ?? "superadmin"}
            </span>
            <Button variant="ghost" size="sm" onClick={logout} className="text-slate-300 hover:bg-slate-800">
              <LogOut className="w-4 h-4" />
              Salir
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight font-display">
              Locales
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Administra los bares y tomaderos del sistema
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => fetchTenants(true)}
              disabled={refreshing}
            >
              {refreshing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              Actualizar
            </Button>
            <Button onClick={() => setShowCreate(true)}>
              <Plus className="w-4 h-4" />
              Nuevo local
            </Button>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <KpiCard
            icon={<Store className="w-5 h-5 text-amber-500" />}
            label="Locales totales"
            value={kpis.total}
          />
          <KpiCard
            icon={<CheckCircle2 className="w-5 h-5 text-emerald-500" />}
            label="Activos"
            value={kpis.active}
          />
          <KpiCard
            icon={<Building2 className="w-5 h-5 text-sky-500" />}
            label="En prueba"
            value={kpis.trial}
          />
          <KpiCard
            icon={<ShieldCheck className="w-5 h-5 text-rose-500" />}
            label="Suspendidos"
            value={kpis.suspended}
          />
          <KpiCard
            icon={<Users className="w-5 h-5 text-violet-500" />}
            label="Usuarios"
            value={kpis.users}
          />
        </div>

        {/* Filters */}
        <Card className="p-3 flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre o código"
              className={`${INPUT_CLASS} pl-10`}
            />
          </div>
          <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl">
            {(
              [
                ["ALL", "Todos"],
                ["ACTIVE", "Activos"],
                ["TRIAL", "Prueba"],
                ["SUSPENDED", "Suspendidos"],
              ] as [StatusFilter, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setStatusFilter(value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  statusFilter === value
                    ? "bg-white dark:bg-zinc-700 shadow"
                    : "text-zinc-500"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </Card>

        {/* Table */}
        <Card className="overflow-hidden">
          {loading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-zinc-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Cargando locales...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Store className="w-8 h-8 mx-auto text-zinc-400" />
              <div className="font-semibold">Sin locales para mostrar</div>
              <div className="text-sm text-zinc-500 dark:text-zinc-400">
                Ajusta los filtros o crea un nuevo local.
              </div>
            </div>
          ) : (
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-zinc-900/60">
                  <tr className="text-zinc-500 dark:text-zinc-400 text-xs uppercase tracking-wide">
                    <th className="text-left px-4 py-3">Local</th>
                    <th className="text-left px-4 py-3">Estado</th>
                    <th className="text-left px-4 py-3">Plan</th>
                    <th className="text-left px-4 py-3">Uso</th>
                    <th className="text-left px-4 py-3">Suscripción</th>
                    <th className="text-right px-4 py-3">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((tenant) => (
                    <tr
                      key={tenant.id}
                      className="border-t border-slate-100 dark:border-slate-800"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium">{tenant.name}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {tenant.slug}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <Badge tone={STATUS_TONES[tenant.status]}>
                            {STATUS_LABELS[tenant.status]}
                          </Badge>
                          {tenant.hasOpenShift && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              Turno abierto
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div>{PLAN_LABELS[tenant.planType]}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          {tenant.maxDevices} disp. · {tenant.maxStations} est.
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-500 dark:text-zinc-400">
                        {tenant.counts.users} usuarios · {tenant.counts.tables} mesas
                        <br />
                        {tenant.counts.products} productos · {tenant.counts.orders} comandas
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {formatDate(tenant.subscriptionEndsAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setEditTenant(tenant)}
                          >
                            Editar
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setResetTenant(tenant)}
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Credenciales
                          </Button>
                          <Button
                            variant={
                              tenant.status === "SUSPENDED" ? "primary" : "danger"
                            }
                            size="sm"
                            disabled={statusChanging}
                            onClick={() => {
                              if (tenant.status === "SUSPENDED") {
                                applyStatus(tenant, "ACTIVE");
                              } else {
                                setStatusError(null);
                                setStatusTenant(tenant);
                              }
                            }}
                          >
                            <Power className="w-3.5 h-3.5" />
                            {tenant.status === "SUSPENDED" ? "Activar" : "Suspender"}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!loading && filtered.length > 0 && (
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((tenant) => (
                <div key={tenant.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{tenant.name}</div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {tenant.slug}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge tone={STATUS_TONES[tenant.status]}>
                        {STATUS_LABELS[tenant.status]}
                      </Badge>
                      {tenant.hasOpenShift && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Turno abierto
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    <div>
                      Plan:{" "}
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {PLAN_LABELS[tenant.planType]}
                      </span>
                    </div>
                    <div>
                      Límites: {tenant.maxDevices} disp. · {tenant.maxStations} est.
                    </div>
                    <div>
                      Uso: {tenant.counts.users} usuarios · {tenant.counts.tables} mesas
                    </div>
                    <div>Suscripción: {formatDate(tenant.subscriptionEndsAt)}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setEditTenant(tenant)}
                    >
                      Editar
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setResetTenant(tenant)}
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Credenciales
                    </Button>
                    <Button
                      variant={
                        tenant.status === "SUSPENDED" ? "primary" : "danger"
                      }
                      size="sm"
                      disabled={statusChanging}
                      onClick={() => {
                        if (tenant.status === "SUSPENDED") {
                          applyStatus(tenant, "ACTIVE");
                        } else {
                          setStatusError(null);
                          setStatusTenant(tenant);
                        }
                      }}
                      className="col-span-2"
                    >
                      <Power className="w-3.5 h-3.5" />
                      {tenant.status === "SUSPENDED" ? "Activar" : "Suspender"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="text-xs text-zinc-500 dark:text-zinc-400">
          {kpis.openShifts} local(es) con turno de caja abierto ahora mismo.
        </div>
      </main>

      {showCreate && (
        <CreateTenantModal
          onClose={() => setShowCreate(false)}
          onCreated={(info) => {
            setShowCreate(false);
            setCreatedInfo(info);
            fetchTenants(true);
          }}
        />
      )}

      {editTenant && (
        <EditTenantModal
          tenant={editTenant}
          onClose={() => setEditTenant(null)}
          onSaved={() => {
            setEditTenant(null);
            fetchTenants(true);
          }}
        />
      )}

      {resetTenant && (
        <ResetOwnerModal
          tenant={resetTenant}
          onClose={() => setResetTenant(null)}
          onSaved={() => fetchTenants(true)}
        />
      )}

      {statusTenant && (
        <Modal
          open={true}
          onClose={() => {
            if (!statusChanging) setStatusTenant(null);
          }}
          title={`Suspender ${statusTenant.name}`}
        >
          <div className="space-y-3">
            <div className="text-sm text-zinc-600 dark:text-zinc-300">
              Los usuarios conectados serán expulsados inmediatamente y el
              local no podrá iniciar sesión hasta que lo actives de nuevo.
            </div>
            {statusError && (
              <div className="text-sm text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
                {statusError}
              </div>
            )}
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => setStatusTenant(null)}
                disabled={statusChanging}
                className="flex-1"
              >
                Cancelar
              </Button>
              <Button
                variant="danger"
                onClick={() => applyStatus(statusTenant, "SUSPENDED")}
                disabled={statusChanging}
                className="flex-1"
              >
                {statusChanging ? "Suspendiendo..." : "Suspender local"}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {createdInfo && (
        <Modal
          open={true}
          onClose={() => setCreatedInfo(null)}
          title="Local creado correctamente"
        >
          <div className="space-y-3">
            <div className="text-sm text-zinc-600 dark:text-zinc-300">
              Entrega estas credenciales al dueño de{" "}
              <span className="font-semibold">{createdInfo.tenantName}</span>.
              No se volverán a mostrar.
            </div>
            <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 space-y-2 text-sm border border-slate-200 dark:border-slate-800">
              <CredentialRow label="Código del local" value={createdInfo.slug} />
              <CredentialRow label="Usuario dueño" value={createdInfo.ownerUsername} />
              <CredentialRow label="Contraseña" value={createdInfo.ownerPassword} />
              <CredentialRow label="PIN administrativo" value={createdInfo.ownerPin} />
            </div>
            <Button className="w-full" onClick={() => setCreatedInfo(null)}>
              Entendido
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
}) {
  return (
    <Card className="p-3">
      <div className="flex items-center gap-2 mb-1">
        {icon}
        <span className="text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          {label}
        </span>
      </div>
      <div className="text-2xl font-bold tabular-nums">{value}</div>
    </Card>
  );
}

function CredentialRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-zinc-500 dark:text-zinc-400">{label}</span>
      <span className="font-mono text-xs font-semibold break-all text-right">
        {value}
      </span>
    </div>
  );
}

function CreateTenantModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (info: {
    tenantName: string;
    slug: string;
    ownerUsername: string;
    ownerPassword: string;
    ownerPin: string;
  }) => void;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [planType, setPlanType] = useState<CreateTenantPayload["planType"]>("SMALL");
  const [status, setStatus] = useState<CreateTenantPayload["status"]>("TRIAL");
  const [maxDevices, setMaxDevices] = useState("3");
  const [maxStations, setMaxStations] = useState("1");
  const [ownerName, setOwnerName] = useState("");
  const [ownerUsername, setOwnerUsername] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [ownerPin, setOwnerPin] = useState("");
  const [seedTemplate, setSeedTemplate] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleName(value: string) {
    setName(value);
    if (!slugTouched) setSlug(slugify(value));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const payload: CreateTenantPayload = {
      name: name.trim(),
      slug: slug.trim(),
      planType,
      status,
      maxDevices: Number(maxDevices) || 0,
      maxStations: Number(maxStations) || 0,
      ownerName: ownerName.trim(),
      ownerUsername: ownerUsername.trim(),
      ownerPassword,
      ownerPin: ownerPin.trim(),
      seedTemplate,
    };
    if (payload.name.length < 2) {
      setError("El nombre del local debe tener al menos 2 caracteres");
      return;
    }
    if (!/^[a-z0-9-]+$/.test(payload.slug)) {
      setError("El código solo admite minúsculas, números y guiones");
      return;
    }
    if (payload.ownerName.length < 2) {
      setError("Ingresa el nombre del dueño");
      return;
    }
    if (!/^[a-z0-9-]+$/.test(payload.ownerUsername)) {
      setError("El usuario del dueño solo admite minúsculas, números y guiones");
      return;
    }
    if (payload.ownerPassword.length < 6) {
      setError("La contraseña del dueño debe tener al menos 6 caracteres");
      return;
    }
    if (!/^\d{4,6}$/.test(payload.ownerPin)) {
      setError("El PIN debe tener entre 4 y 6 dígitos");
      return;
    }
    if (payload.maxDevices < 1 || payload.maxStations < 1) {
      setError("Los límites de dispositivos y estaciones deben ser mayores a 0");
      return;
    }

    setSaving(true);
    try {
      await platformApi.post("/tenants", payload);
      toast.success("Local creado");
      onCreated({
        tenantName: payload.name,
        slug: payload.slug,
        ownerUsername: payload.ownerUsername,
        ownerPassword: payload.ownerPassword,
        ownerPin: payload.ownerPin,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al crear el local");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={true}
      onClose={onClose}
      title="Nuevo local"
      className="max-w-xl max-h-[90vh] overflow-y-auto"
    >
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div className="text-sm text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
            Identidad del local
          </div>
          <div>
            <label className={LABEL_CLASS}>Nombre del local</label>
            <input
              className={INPUT_CLASS}
              value={name}
              onChange={(e) => handleName(e.target.value)}
              placeholder="Ej: La 33 Bar"
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>Código del local</label>
            <input
              className={INPUT_CLASS}
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
              placeholder="la-33"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>Plan</label>
              <select
                className={INPUT_CLASS}
                value={planType}
                onChange={(e) =>
                  setPlanType(e.target.value as CreateTenantPayload["planType"])
                }
              >
                <option value="SMALL">Pequeño</option>
                <option value="MEDIUM">Mediano</option>
                <option value="LARGE">Grande</option>
              </select>
            </div>
            <div>
              <label className={LABEL_CLASS}>Estado inicial</label>
              <select
                className={INPUT_CLASS}
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as CreateTenantPayload["status"])
                }
              >
                <option value="TRIAL">Prueba</option>
                <option value="ACTIVE">Activo</option>
              </select>
            </div>
            <div>
              <label className={LABEL_CLASS}>Máx. dispositivos</label>
              <input
                type="number"
                min={1}
                max={100}
                className={INPUT_CLASS}
                value={maxDevices}
                onChange={(e) => setMaxDevices(e.target.value)}
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>Máx. estaciones</label>
              <input
                type="number"
                min={1}
                max={20}
                className={INPUT_CLASS}
                value={maxStations}
                onChange={(e) => setMaxStations(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
            Dueño / administrador
          </div>
          <div>
            <label className={LABEL_CLASS}>Nombre completo</label>
            <input
              className={INPUT_CLASS}
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="Ej: Juan Pérez"
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>Usuario</label>
            <input
              className={INPUT_CLASS}
              value={ownerUsername}
              onChange={(e) => setOwnerUsername(e.target.value.toLowerCase())}
              placeholder="admin-local"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>Contraseña</label>
              <input
                type="text"
                className={INPUT_CLASS}
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                autoComplete="new-password"
              />
            </div>
            <div>
              <label className={LABEL_CLASS}>PIN administrativo</label>
              <input
                type="text"
                inputMode="numeric"
                className={INPUT_CLASS}
                value={ownerPin}
                onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, ""))}
                placeholder="1234"
              />
            </div>
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={seedTemplate}
            onChange={(e) => setSeedTemplate(e.target.checked)}
            className="w-4 h-4 rounded accent-amber-500"
          />
          Crear mesas y catálogo de ejemplo
        </label>

        <div className="flex gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            className="flex-1"
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={saving} className="flex-1">
            {saving ? "Creando..." : "Crear local"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function EditTenantModal({
  tenant,
  onClose,
  onSaved,
}: {
  tenant: PlatformTenant;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(tenant.name);
  const [status, setStatus] = useState<PlatformTenant["status"]>(tenant.status);
  const [planType, setPlanType] = useState<PlatformTenant["planType"]>(
    tenant.planType,
  );
  const [maxDevices, setMaxDevices] = useState(String(tenant.maxDevices));
  const [maxStations, setMaxStations] = useState(String(tenant.maxStations));
  const [subscriptionEndsAt, setSubscriptionEndsAt] = useState(
    tenant.subscriptionEndsAt
      ? new Date(tenant.subscriptionEndsAt).toISOString().slice(0, 10)
      : "",
  );
  const [features, setFeatures] = useState<Record<string, boolean>>(() => ({
    ...(tenant.features ?? {}),
    inventory: tenant.features?.inventory ?? true,
    dian: tenant.features?.dian ?? false,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const payload: UpdateTenantPayload = {
      name: name.trim(),
      status,
      planType,
      maxDevices: Number(maxDevices) || tenant.maxDevices,
      maxStations: Number(maxStations) || tenant.maxStations,
      subscriptionEndsAt: subscriptionEndsAt
        ? new Date(`${subscriptionEndsAt}T23:59:59.000Z`).toISOString()
        : null,
      features,
    };
    if (payload.name !== undefined && payload.name.length < 2) {
      setError("El nombre debe tener al menos 2 caracteres");
      return;
    }
    setSaving(true);
    try {
      await platformApi.patch(`/tenants/${tenant.id}`, payload);
      toast.success("Local actualizado");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al actualizar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={true} onClose={onClose} title={`Editar ${tenant.name}`}>
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div className="text-sm text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
            {error}
          </div>
        )}
        <div>
          <label className={LABEL_CLASS}>Nombre del local</label>
          <input
            className={INPUT_CLASS}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL_CLASS}>Estado</label>
            <select
              className={INPUT_CLASS}
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as PlatformTenant["status"])
              }
            >
              <option value="TRIAL">Prueba</option>
              <option value="ACTIVE">Activo</option>
              <option value="SUSPENDED">Suspendido</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS}>Plan</label>
            <select
              className={INPUT_CLASS}
              value={planType}
              onChange={(e) =>
                setPlanType(e.target.value as PlatformTenant["planType"])
              }
            >
              <option value="SMALL">Pequeño</option>
              <option value="MEDIUM">Mediano</option>
              <option value="LARGE">Grande</option>
            </select>
          </div>
          <div>
            <label className={LABEL_CLASS}>Máx. dispositivos</label>
            <input
              type="number"
              min={1}
              max={100}
              className={INPUT_CLASS}
              value={maxDevices}
              onChange={(e) => setMaxDevices(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL_CLASS}>Máx. estaciones</label>
            <input
              type="number"
              min={1}
              max={20}
              className={INPUT_CLASS}
              value={maxStations}
              onChange={(e) => setMaxStations(e.target.value)}
            />
          </div>
        </div>
        <div>
          <label className={LABEL_CLASS}>
            Fin de suscripción (vacío = sin vencimiento)
          </label>
          <input
            type="date"
            className={INPUT_CLASS}
            value={subscriptionEndsAt}
            onChange={(e) => setSubscriptionEndsAt(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
            Funciones del local
          </div>
          <FeatureSwitch
            label="Inventario avanzado"
            description="Descuento de stock por unidad vendida"
            checked={features.inventory ?? false}
            onChange={(value) =>
              setFeatures((current) => ({ ...current, inventory: value }))
            }
          />
          <FeatureSwitch
            label="Facturación DIAN"
            description="Facturación electrónica (no incluida en el MVP)"
            checked={features.dian ?? false}
            onChange={(value) =>
              setFeatures((current) => ({ ...current, dian: value }))
            }
          />
        </div>
        <div className="flex gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            className="flex-1"
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={saving} className="flex-1">
            {saving ? "Guardando..." : "Guardar cambios"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ResetOwnerModal({
  tenant,
  onClose,
  onSaved,
}: {
  tenant: PlatformTenant;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!password && !pin) {
      setError("Ingresa una nueva contraseña o un nuevo PIN");
      return;
    }
    if (password && password.length < 6) {
      setError("La contraseña debe tener al menos 6 caracteres");
      return;
    }
    if (pin && !/^\d{4,6}$/.test(pin)) {
      setError("El PIN debe tener entre 4 y 6 dígitos");
      return;
    }
    setSaving(true);
    try {
      await platformApi.post(`/tenants/${tenant.id}/reset-owner-credentials`, {
        ...(password ? { password } : {}),
        ...(pin ? { pin } : {}),
      });
      toast.success("Credenciales del dueño actualizadas");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al actualizar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={true}
      onClose={onClose}
      title={`Credenciales de ${tenant.name}`}
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="text-sm text-zinc-600 dark:text-zinc-300">
          Actualiza el acceso del dueño activo. Los campos vacíos no se
          modifican.
        </div>
        {error && (
          <div className="text-sm text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
            {error}
          </div>
        )}
        <div>
          <label className={LABEL_CLASS}>Nueva contraseña</label>
          <input
            type="text"
            className={INPUT_CLASS}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        </div>
        <div>
          <label className={LABEL_CLASS}>Nuevo PIN administrativo</label>
          <input
            type="text"
            inputMode="numeric"
            className={INPUT_CLASS}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            placeholder="1234"
          />
        </div>
        <div className="flex gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            className="flex-1"
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={saving} className="flex-1">
            {saving ? "Guardando..." : "Actualizar acceso"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function FeatureSwitch({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-zinc-900 px-3 py-2.5 cursor-pointer">
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-zinc-500 dark:text-zinc-400">
          {description}
        </span>
      </span>
      <span
        className={`relative w-11 h-6 shrink-0 rounded-full transition ${
          checked ? "bg-amber-500" : "bg-slate-300 dark:bg-zinc-700"
        }`}
      >
        <input
          type="checkbox"
          className="sr-only"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </span>
    </label>
  );
}
