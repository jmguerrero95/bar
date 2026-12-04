import { CheckCircle2, Crown, Lock, MonitorSmartphone, Building2, ChefHat } from "lucide-react";
import { FEATURE_META, PLAN_CATALOG } from "@app/shared";
import { useAuth } from "../../../lib/auth";
import { useBranch } from "../../../lib/branch";
import { Badge } from "../../../components/ui/Badge";
import { Card } from "../../../components/ui/Card";

export function PlanTab() {
  const { user, hasFeature } = useAuth();
  const { branches } = useBranch();

  if (!user) return null;

  const plan = PLAN_CATALOG[user.tenantPlan];
  const statusLabel =
    user.tenantStatus === "TRIAL"
      ? "En Prueba"
      : user.tenantStatus === "SUSPENDED"
        ? "Suspendido"
        : "Activo";

  const endDate = user.subscriptionEndsAt
    ? new Date(user.subscriptionEndsAt).toLocaleDateString("es-CO", {
        timeZone: "America/Bogota",
        dateStyle: "long",
      })
    : "Sin fecha de vencimiento";

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold font-display">{plan.name}</h2>
                <Badge tone={user.tenantStatus === "ACTIVE" ? "success" : "warning"}>
                  {statusLabel}
                </Badge>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {plan.tagline} · Vigencia: <strong>{endDate}</strong>
              </p>
            </div>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Código del local: <strong className="font-mono">{user.tenantSlug}</strong>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl p-3 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              <Building2 className="w-3.5 h-3.5 text-amber-500" />
              Sedes permitidas
            </div>
            <div className="text-xl font-bold tabular-nums">
              {branches.length} / {user.tenantLimits.maxBranches}
            </div>
          </div>
          <div className="rounded-xl p-3 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              <MonitorSmartphone className="w-3.5 h-3.5 text-sky-500" />
              Dispositivos simultáneos
            </div>
            <div className="text-xl font-bold tabular-nums">
              Hasta {user.tenantLimits.maxDevices}
            </div>
          </div>
          <div className="rounded-xl p-3 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mb-1">
              <ChefHat className="w-3.5 h-3.5 text-emerald-500" />
              Estaciones KDS
            </div>
            <div className="text-xl font-bold tabular-nums">
              Hasta {user.tenantLimits.maxStations}
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-5 space-y-3">
        <div>
          <h3 className="font-semibold">Módulos y Capacidades del Sistema</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Las funciones activas adaptan automáticamente tus menús y pantallas operativas. Para ampliar cupos o activar módulos adicionales, contacta al administrador de plataforma.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {FEATURE_META.map((feat) => {
            const active = hasFeature(feat.key);
            return (
              <div
                key={feat.key}
                className={`rounded-xl p-3.5 border flex items-start gap-3 ${
                  active
                    ? "border-emerald-500/30 bg-emerald-500/5"
                    : "border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 opacity-80"
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    active
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : "bg-slate-200 dark:bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {active ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{feat.label}</span>
                    <Badge tone={active ? "success" : "neutral"}>
                      {active ? "Activo" : `Desde ${PLAN_CATALOG[feat.minPlan].shortLabel}`}
                    </Badge>
                  </div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                    {feat.description}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
