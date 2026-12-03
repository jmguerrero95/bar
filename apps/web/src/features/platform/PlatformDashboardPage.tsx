import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Sun,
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
import type { PlatformTenant } from "../../lib/platformApi";
import { useTheme } from "../../lib/theme";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { Modal } from "../../components/ui/Modal";
import { Skeleton } from "../../components/ui/Skeleton";
import {
  CredentialRow,
  INPUT_CLASS,
  KpiCard,
  formatDate,
} from "./components/platformHelpers";
import {
  CreateTenantModal,
  type CreatedTenantInfo,
} from "./components/CreateTenantModal";
import { EditTenantModal } from "./components/EditTenantModal";
import { ResetOwnerModal } from "./components/ResetOwnerModal";

type StatusFilter = "ALL" | PlatformTenant["status"];

export default function PlatformDashboardPage() {
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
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
  const [createdInfo, setCreatedInfo] = useState<CreatedTenantInfo | null>(null);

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
      <header className="bg-[#020617] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm sm:text-base leading-tight truncate">
                Consola de Plataforma
              </div>
              <div className="text-[11px] sm:text-xs text-slate-400 truncate">
                Super-Admin · Bar Tomadero
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-400">
              {platformUser?.username ?? "superadmin"}
            </span>
            <button
              type="button"
              onClick={toggle}
              className="p-2 rounded-lg text-slate-300 hover:bg-slate-800 transition min-h-10 min-w-10 flex items-center justify-center"
              aria-label={theme === "dark" ? "Cambiar a modo día" : "Cambiar a modo noche"}
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Button
              variant="ghost"
              size="sm"
              onClick={logout}
              aria-label="Salir"
              className="text-slate-300 hover:bg-slate-800 min-h-10 px-2.5 sm:px-3"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Salir</span>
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

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <KpiCard icon={<Store className="w-5 h-5 text-amber-500" />} label="Locales totales" value={kpis.total} />
          <KpiCard icon={<CheckCircle2 className="w-5 h-5 text-emerald-500" />} label="Activos" value={kpis.active} />
          <KpiCard icon={<Building2 className="w-5 h-5 text-sky-500" />} label="En prueba" value={kpis.trial} />
          <KpiCard icon={<ShieldCheck className="w-5 h-5 text-rose-500" />} label="Suspendidos" value={kpis.suspended} />
          <KpiCard icon={<Users className="w-5 h-5 text-violet-500" />} label="Usuarios" value={kpis.users} />
        </div>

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
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </Card>

        <Card className="overflow-hidden">
          {loading ? (
            <div className="p-4 space-y-3" aria-busy="true" aria-label="Cargando locales">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-14 w-full" />
              ))}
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
                    <tr key={tenant.id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="px-4 py-3">
                        <div className="font-medium">{tenant.name}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">{tenant.slug}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <Badge tone={STATUS_TONES[tenant.status]}>{STATUS_LABELS[tenant.status]}</Badge>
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
                          {tenant.maxBranches ?? 1} sedes · {tenant.maxDevices} disp. · {tenant.maxStations} est.
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-500 dark:text-zinc-400">
                        {tenant.counts.branches ?? 1} sedes · {tenant.counts.users} usuarios · {tenant.counts.tables} mesas
                        <br />
                        {tenant.counts.products} productos · {tenant.counts.orders} comandas
                      </td>
                      <td className="px-4 py-3 text-xs">{formatDate(tenant.subscriptionEndsAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <Button variant="secondary" size="sm" onClick={() => setEditTenant(tenant)}>
                            Editar
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => setResetTenant(tenant)}>
                            <KeyRound className="w-3.5 h-3.5" />
                            Credenciales
                          </Button>
                          <Button
                            variant={tenant.status === "SUSPENDED" ? "primary" : "danger"}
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
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">{tenant.slug}</div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge tone={STATUS_TONES[tenant.status]}>{STATUS_LABELS[tenant.status]}</Badge>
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
                    <div>Límites: {tenant.maxBranches ?? 1} sedes · {tenant.maxDevices} disp. · {tenant.maxStations} est.</div>
                    <div>Uso: {tenant.counts.branches ?? 1} sedes · {tenant.counts.users} usuarios · {tenant.counts.tables} mesas</div>
                    <div>Suscripción: {formatDate(tenant.subscriptionEndsAt)}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditTenant(tenant)}>
                      Editar
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setResetTenant(tenant)}>
                      <KeyRound className="w-3.5 h-3.5" />
                      Credenciales
                    </Button>
                    <Button
                      variant={tenant.status === "SUSPENDED" ? "primary" : "danger"}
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
