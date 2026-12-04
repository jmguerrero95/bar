import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  DollarSign,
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
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import {
  FEATURE_META,
  PLAN_CATALOG,
  PlanTypeValues,
  resolveTenantFeatures,
  type PlanType,
} from "@app/shared";
import platformApi, {
  clearPlatformSessionSafe,
  getPlatformUser,
  PLAN_LABELS,
  PLATFORM_TOKEN_KEY,
  STATUS_LABELS,
  STATUS_TONES,
} from "../../lib/platformApi";
import type { PlatformMetrics, PlatformTenant } from "../../lib/platformApi";
import { formatCop } from "../../lib/utils";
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
import { TenantBillingModal } from "./components/TenantBillingModal";

type StatusFilter = "ALL" | PlatformTenant["status"];
type PlanFilter = "ALL" | PlanType;

function subscriptionState(value: string | null): "none" | "ok" | "soon" | "expired" {
  if (!value) return "none";
  const diffDays = (new Date(value).getTime() - Date.now()) / 86400000;
  if (diffDays < 0) return "expired";
  if (diffDays <= 7) return "soon";
  return "ok";
}

export default function PlatformDashboardPage() {
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const [tenants, setTenants] = useState<PlatformTenant[]>([]);
  const [metrics, setMetrics] = useState<PlatformMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [planFilter, setPlanFilter] = useState<PlanFilter>("ALL");
  const [showCreate, setShowCreate] = useState(false);
  const [editTenant, setEditTenant] = useState<PlatformTenant | null>(null);
  const [billingTenant, setBillingTenant] = useState<PlatformTenant | null>(null);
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
        const [tenantsRes, metricsRes] = await Promise.all([
          platformApi.get("/tenants"),
          platformApi.get("/metrics").catch(() => ({ data: null })),
        ]);
        setTenants(tenantsRes.data as PlatformTenant[]);
        if (metricsRes?.data) {
          setMetrics(metricsRes.data as PlatformMetrics);
        }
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
      if (planFilter !== "ALL" && tenant.planType !== planFilter) return false;
      if (!term) return true;
      return (
        tenant.name.toLowerCase().includes(term) ||
        tenant.slug.toLowerCase().includes(term)
      );
    });
  }, [tenants, search, statusFilter, planFilter]);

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

  async function copyWelcomeMessage(info: CreatedTenantInfo) {
    const origin = window.location.origin;
    const msg = [
      `🎉 *Bienvenido a NightFlow POS*`,
      `Tu local *${info.tenantName}* (${info.businessModeName} · ${info.planName}) ya está activo.`,
      ``,
      `🌐 *Ingreso POS:* ${origin}/login`,
      `🏢 *Código de local:* ${info.slug}`,
      `📍 *Sede inicial:* ${info.branchName} (${info.branchCity})`,
      `👤 *Usuario Dueño:* ${info.ownerUsername}`,
      `🔑 *Contraseña:* ${info.ownerPassword}`,
      `🛡️ *PIN Administrativo:* ${info.ownerPin}`,
      ``,
      `📱 *Menú Digital QR:* ${origin}/m/${info.slug}/principal`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(msg);
      toast.success("Mensaje de bienvenida copiado para WhatsApp");
    } catch {
      toast.error("No se pudo copiar al portapapeles");
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      <header className="bg-white dark:bg-[#020617] text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm sm:text-base leading-tight truncate">
                NightFlow POS · Plataforma
              </div>
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Consola Super-Admin · Planes y Franquicias
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400">
              {platformUser?.username ?? "superadmin"}
            </span>
            <button
              type="button"
              onClick={toggle}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition min-h-10 min-w-10 flex items-center justify-center"
              aria-label={theme === "dark" ? "Cambiar a modo día" : "Cambiar a modo noche"}
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Button
              variant="ghost"
              size="sm"
              onClick={logout}
              aria-label="Salir"
              className="text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-10 px-2.5 sm:px-3"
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
              Locales y Franquicias
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Gestiona bares, gastrobares, discotecas VIP y cadenas multi-sede en todo el país.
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
          <KpiCard
            icon={<DollarSign className="w-5 h-5 text-emerald-500" />}
            label="MRR Activo"
            value={formatCop(metrics?.mrrCop ?? 0)}
          />
          <KpiCard
            icon={<TrendingUp className="w-5 h-5 text-amber-500" />}
            label="Recaudo del Mes"
            value={formatCop(metrics?.collectedThisMonthCop ?? 0)}
          />
          <KpiCard
            icon={<Building2 className="w-5 h-5 text-sky-500" />}
            label="Potencial Trial"
            value={formatCop(metrics?.potentialTrialMrrCop ?? 0)}
          />
          <KpiCard
            icon={<AlertTriangle className="w-5 h-5 text-rose-500" />}
            label="Por Vencer / Vencidos"
            value={`${metrics?.expiringSoonCount ?? 0} / ${metrics?.expiredCount ?? 0}`}
          />
          <KpiCard
            icon={<CheckCircle2 className="w-5 h-5 text-emerald-500" />}
            label="Locales Activos"
            value={`${kpis.active} / ${kpis.total}`}
          />
        </div>

        {metrics && (
          <div className="flex flex-wrap gap-2">
            {metrics.byPlan.map((bp) => (
              <div
                key={bp.planType}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs flex items-center gap-2 tabular-nums"
              >
                <span className="font-semibold">
                  {PLAN_CATALOG[bp.planType]?.shortLabel ?? bp.planType}:
                </span>
                <span className="text-zinc-500">
                  {bp.activeCount} act. ({bp.count})
                </span>
                <span className="font-bold text-amber-600 dark:text-amber-400">
                  {formatCop(bp.mrrCop)}/m
                </span>
              </div>
            ))}
          </div>
        )}

        <Card className="p-3 flex flex-col lg:flex-row lg:items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre o código"
              className={`${INPUT_CLASS} pl-10`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
            <select
              aria-label="Filtrar por plan"
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value as PlanFilter)}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-zinc-800 text-xs font-medium outline-none min-h-10"
            >
              <option value="ALL">Todos los planes</option>
              {PlanTypeValues.map((key) => (
                <option key={key} value={key}>
                  {PLAN_LABELS[key]}
                </option>
              ))}
            </select>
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
                Ajusta los filtros o activa un nuevo establecimiento.
              </div>
            </div>
          ) : (
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-zinc-900/60">
                  <tr className="text-zinc-500 dark:text-zinc-400 text-xs uppercase tracking-wide">
                    <th className="text-left px-4 py-3">Local</th>
                    <th className="text-left px-4 py-3">Estado</th>
                    <th className="text-left px-4 py-3">Plan y Módulos</th>
                    <th className="text-left px-4 py-3">Uso</th>
                    <th className="text-left px-4 py-3">Suscripción</th>
                    <th className="text-right px-4 py-3">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((tenant) => {
                    const resolved = resolveTenantFeatures(
                      tenant.planType,
                      tenant.features as Record<string, unknown> | null,
                      {
                        maxBranches: tenant.maxBranches ?? 1,
                        dianEnabled: Boolean(tenant.dianConfig?.dianEnabled),
                      },
                    );
                    const activeModules = FEATURE_META.filter((f) => resolved[f.key]);
                    const subState = subscriptionState(tenant.subscriptionEndsAt);
                    return (
                      <tr key={tenant.id} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="px-4 py-3">
                          <div className="font-medium">{tenant.name}</div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                            {tenant.slug}
                          </div>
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
                          <div className="font-medium flex items-center gap-1.5 flex-wrap">
                            <span>{tenant.customPlanLabel || PLAN_LABELS[tenant.planType]}</span>
                            <span className="text-xs font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                              · {formatCop(tenant.effectiveMonthlyCop ?? 0)}/m
                            </span>
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            {tenant.maxBranches ?? 1} sedes · {tenant.maxDevices} disp. · {tenant.maxStations} est.
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1.5 max-w-xs">
                            {activeModules.map((m) => (
                              <span
                                key={m.key}
                                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] font-medium text-zinc-700 dark:text-zinc-300"
                              >
                                {m.shortLabel}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                          {tenant.counts.branches ?? 1} sedes · {tenant.counts.users} usuarios · {tenant.counts.tables} mesas
                          <br />
                          {tenant.counts.products} productos · {tenant.counts.orders} comandas
                        </td>
                        <td className="px-4 py-3 text-xs whitespace-nowrap">
                          <span
                            className={
                              subState === "expired"
                                ? "text-rose-600 dark:text-rose-400 font-semibold"
                                : subState === "soon"
                                  ? "text-amber-600 dark:text-amber-400 font-semibold"
                                  : ""
                            }
                          >
                            {formatDate(tenant.subscriptionEndsAt)}
                          </span>
                          {subState === "expired" && (
                            <div className="text-[10px] text-rose-500">Vencida</div>
                          )}
                          {subState === "soon" && (
                            <div className="text-[10px] text-amber-500">Vence pronto</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <Button variant="primary" size="sm" onClick={() => setBillingTenant(tenant)}>
                              <CreditCard className="w-3.5 h-3.5" />
                              Pagos
                            </Button>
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!loading && filtered.length > 0 && (
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((tenant) => {
                const resolved = resolveTenantFeatures(
                  tenant.planType,
                  tenant.features as Record<string, unknown> | null,
                  {
                    maxBranches: tenant.maxBranches ?? 1,
                    dianEnabled: Boolean(tenant.dianConfig?.dianEnabled),
                  },
                );
                const activeModules = FEATURE_META.filter((f) => resolved[f.key]);
                return (
                  <div key={tenant.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{tenant.name}</div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                          {tenant.slug}
                        </div>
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
                          {tenant.customPlanLabel || PLAN_LABELS[tenant.planType]} ·{" "}
                          {formatCop(tenant.effectiveMonthlyCop ?? 0)}/m
                        </span>
                      </div>
                      <div>Límites: {tenant.maxBranches ?? 1} sedes · {tenant.maxDevices} disp. · {tenant.maxStations} est.</div>
                      <div>Uso: {tenant.counts.branches ?? 1} sedes · {tenant.counts.users} usuarios · {tenant.counts.tables} mesas</div>
                      <div>Suscripción: {formatDate(tenant.subscriptionEndsAt)}</div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {activeModules.map((m) => (
                        <span
                          key={m.key}
                          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] font-medium text-zinc-700 dark:text-zinc-300"
                        >
                          {m.shortLabel}
                        </span>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button variant="primary" size="sm" onClick={() => setBillingTenant(tenant)} className="col-span-2">
                        <CreditCard className="w-3.5 h-3.5" />
                        Cobrar / Pagos
                      </Button>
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
                );
              })}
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

      {billingTenant && (
        <TenantBillingModal
          tenant={billingTenant}
          onClose={() => setBillingTenant(null)}
          onPaid={() => fetchTenants(true)}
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
          title="Local creado y activo"
          closeOnBackdrop={false}
          closeOnEscape={false}
        >
          <div className="space-y-3">
            <div className="text-sm text-zinc-600 dark:text-zinc-300">
              Entrega estas credenciales al dueño de{" "}
              <span className="font-semibold">{createdInfo.tenantName}</span>{" "}
              ({createdInfo.businessModeName} · {createdInfo.planName}).
            </div>
            <div className="bg-slate-50 dark:bg-zinc-900 rounded-xl p-3 space-y-2 text-sm border border-slate-200 dark:border-slate-800">
              <CredentialRow label="Sede inicial" value={`${createdInfo.branchName} (${createdInfo.branchCity})`} />
              <CredentialRow label="Código del local" value={createdInfo.slug} />
              <CredentialRow label="Usuario dueño" value={createdInfo.ownerUsername} />
              <CredentialRow label="Contraseña" value={createdInfo.ownerPassword} />
              <CredentialRow label="PIN administrativo" value={createdInfo.ownerPin} />
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => copyWelcomeMessage(createdInfo)}
              >
                <Copy className="w-4 h-4" />
                Copiar bienvenida WhatsApp
              </Button>
              <Button className="flex-1" onClick={() => setCreatedInfo(null)}>
                Entendido
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
