import { useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FileCode2,
  PlugZap,
  Sliders,
  Sparkles,
} from "lucide-react";
import {
  FEATURE_META,
  PLAN_CATALOG,
  PlanTypeValues,
  resolveTenantFeatures,
  type BillingCycle,
  type PlanType,
  type TenantFeatures,
} from "@app/shared";
import { formatCop } from "../../../lib/utils";
import platformApi from "../../../lib/platformApi";
import type {
  PlatformTenant,
  UpdateTenantPayload,
} from "../../../lib/platformApi";
import { Button } from "../../../components/ui/Button";
import { Modal } from "../../../components/ui/Modal";
import {
  FeatureSwitch,
  INPUT_CLASS,
  LABEL_CLASS,
} from "./platformHelpers";

type EditTab = "plan" | "features" | "dian";

function extendFromDate(currentDate: string, days: number): string {
  const base = currentDate ? new Date(`${currentDate}T12:00:00Z`).getTime() : Date.now();
  const start = Number.isNaN(base) ? Date.now() : Math.max(base, Date.now());
  return new Date(start + days * 86400000).toISOString().slice(0, 10);
}

export function EditTenantModal({
  tenant,
  onClose,
  onSaved,
}: {
  tenant: PlatformTenant;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dc = tenant.dianConfig;
  const [tab, setTab] = useState<EditTab>("plan");
  const [name, setName] = useState(tenant.name);
  const [status, setStatus] = useState<PlatformTenant["status"]>(tenant.status);
  const [planType, setPlanType] = useState<PlanType>(tenant.planType);
  const [maxDevices, setMaxDevices] = useState(String(tenant.maxDevices));
  const [maxStations, setMaxStations] = useState(String(tenant.maxStations));
  const [maxBranches, setMaxBranches] = useState(String(tenant.maxBranches ?? 1));
  const [subscriptionEndsAt, setSubscriptionEndsAt] = useState(
    tenant.subscriptionEndsAt
      ? new Date(tenant.subscriptionEndsAt).toISOString().slice(0, 10)
      : "",
  );
  const [features, setFeatures] = useState<TenantFeatures>(() =>
    resolveTenantFeatures(
      tenant.planType,
      tenant.features as Record<string, unknown> | null,
      { maxBranches: tenant.maxBranches ?? 1, dianEnabled: Boolean(dc?.dianEnabled) },
    ),
  );
  const [monthlyPriceCop, setMonthlyPriceCop] = useState(
    String(tenant.monthlyPriceCop ?? tenant.effectiveMonthlyCop ?? 0),
  );
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    tenant.billingCycle ?? "MONTHLY",
  );
  const [extraBranchPriceCop, setExtraBranchPriceCop] = useState(
    String(tenant.extraBranchPriceCop ?? 0),
  );
  const [customPlanLabel, setCustomPlanLabel] = useState(
    tenant.customPlanLabel ?? "",
  );
  const [billingContactName, setBillingContactName] = useState(
    tenant.billingContactName ?? "",
  );
  const [billingContactPhone, setBillingContactPhone] = useState(
    tenant.billingContactPhone ?? "",
  );
  const [billingContactEmail, setBillingContactEmail] = useState(
    tenant.billingContactEmail ?? "",
  );
  const [commercialNotes, setCommercialNotes] = useState(
    tenant.commercialNotes ?? "",
  );

  // DIAN MATIAS API configuration
  const [dianEnabled, setDianEnabled] = useState(
    Boolean(dc?.dianEnabled ?? features.dian),
  );
  const [dianEnvironment, setDianEnvironment] = useState<"SANDBOX" | "PRODUCTION">(
    dc?.dianEnvironment ?? "SANDBOX",
  );
  const [dianLegalName, setDianLegalName] = useState(dc?.dianLegalName ?? tenant.name);
  const [dianNit, setDianNit] = useState(dc?.dianNit ?? "");
  const [dianTaxType, setDianTaxType] = useState<"ICO" | "IVA" | "EXEMPT">(
    dc?.dianTaxType ?? "ICO",
  );
  const [dianTaxRate, setDianTaxRate] = useState(String(dc?.dianTaxRate ?? 8));
  const [dianApiKey, setDianApiKey] = useState("");
  const [dianCompanyId, setDianCompanyId] = useState(dc?.dianCompanyId ?? "");
  const [dianPrefix, setDianPrefix] = useState(dc?.dianPrefix ?? "POS");
  const [dianResolution, setDianResolution] = useState(dc?.dianResolution ?? "");
  const [dianRangeFrom, setDianRangeFrom] = useState(
    dc?.dianRangeFrom != null ? String(dc.dianRangeFrom) : "1",
  );
  const [dianRangeTo, setDianRangeTo] = useState(
    dc?.dianRangeTo != null ? String(dc.dianRangeTo) : "5000",
  );
  const [dianNextNumber, setDianNextNumber] = useState(
    String(dc?.dianNextNumber ?? 1),
  );
  const [dianTechnicalKey, setDianTechnicalKey] = useState("");
  const [dianDirty, setDianDirty] = useState(false);
  const [testingDian, setTestingDian] = useState(false);
  const [dianTestFeedback, setDianTestFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function applyPlanDefaults(nextPlan: PlanType) {
    const def = PLAN_CATALOG[nextPlan].defaults;
    setPlanType(nextPlan);
    setMaxBranches(String(def.maxBranches));
    setMaxDevices(String(def.maxDevices));
    setMaxStations(String(def.maxStations));
    if (nextPlan !== "CUSTOM") {
      setMonthlyPriceCop(String(PLAN_CATALOG[nextPlan].monthlyPriceCop));
      setExtraBranchPriceCop(String(PLAN_CATALOG[nextPlan].extraBranchPriceCop));
    }
    setFeatures({ ...def.features, dian: dianEnabled });
    toast.info(`Cupos y módulos ajustados a ${PLAN_CATALOG[nextPlan].name}`);
  }

  function buildDianPayload() {
    return {
      dianEnabled,
      dianEnvironment,
      dianLegalName: dianLegalName.trim() || null,
      dianNit: dianNit.trim() || null,
      dianTaxType,
      dianTaxRate:
        dianTaxType === "EXEMPT"
          ? 0
          : Math.max(0, Math.trunc(Number(dianTaxRate) || (dianTaxType === "IVA" ? 19 : 8))),
      dianApiKey: dianApiKey.trim() || undefined,
      dianCompanyId: dianCompanyId.trim() || null,
      dianPrefix: dianPrefix.trim() || null,
      dianResolution: dianResolution.trim() || null,
      dianRangeFrom: dianRangeFrom.trim() ? Number(dianRangeFrom) : null,
      dianRangeTo: dianRangeTo.trim() ? Number(dianRangeTo) : null,
      dianNextNumber: Math.max(1, Math.trunc(Number(dianNextNumber) || 1)),
      dianTechnicalKey: dianTechnicalKey.trim() || undefined,
    };
  }

  async function testDianConnection() {
    setTestingDian(true);
    setDianTestFeedback(null);
    try {
      const res = await platformApi.post(
        `/tenants/${tenant.id}/dian-test-connection`,
        buildDianPayload(),
      );
      const result = res.data as { ok: boolean; message: string };
      setDianTestFeedback(result);
      if (result.ok) {
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo probar la conexión";
      setDianTestFeedback({ ok: false, message: msg });
      toast.error(msg);
    } finally {
      setTestingDian(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const payload: UpdateTenantPayload = {
      name: name.trim(),
      status,
      planType,
      maxDevices: Number(maxDevices) || tenant.maxDevices,
      maxStations: Number(maxStations) || tenant.maxStations,
      maxBranches: Number(maxBranches) || tenant.maxBranches || 1,
      subscriptionEndsAt: subscriptionEndsAt
        ? new Date(`${subscriptionEndsAt}T23:59:59.000Z`).toISOString()
        : null,
      features: { ...features, dian: dianEnabled },
      billingCycle,
      monthlyPriceCop: Math.max(0, Math.trunc(Number(monthlyPriceCop) || 0)),
      extraBranchPriceCop: Math.max(0, Math.trunc(Number(extraBranchPriceCop) || 0)),
      customPlanLabel: customPlanLabel.trim() || null,
      billingContactName: billingContactName.trim() || null,
      billingContactPhone: billingContactPhone.trim() || null,
      billingContactEmail: billingContactEmail.trim() || null,
      commercialNotes: commercialNotes.trim() || null,
    };
    if (payload.name !== undefined && payload.name.length < 2) {
      setError("El nombre debe tener al menos 2 caracteres");
      return;
    }
    setSaving(true);
    try {
      await platformApi.patch(`/tenants/${tenant.id}`, payload);
      if (
        dianDirty ||
        dianEnabled !== Boolean(dc?.dianEnabled) ||
        Boolean(dianApiKey.trim()) ||
        Boolean(dianTechnicalKey.trim())
      ) {
        await platformApi.patch(
          `/tenants/${tenant.id}/dian-config`,
          buildDianPayload(),
        );
      }
      toast.success("Local y plan actualizados");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al actualizar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={true} onClose={onClose} title={`Gestionar · ${tenant.name}`} className="max-w-2xl">
      <div className="flex gap-1 p-1 bg-slate-100 dark:bg-zinc-900 rounded-xl">
        {[
          { id: "plan" as const, label: "Plan y Cupos", icon: Sliders },
          { id: "features" as const, label: "Módulos y Funciones", icon: Sparkles },
          { id: "dian" as const, label: "Fiscal (DIAN)", icon: FileCode2 },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition ${
              tab === item.id
                ? "bg-white dark:bg-zinc-800 shadow text-slate-900 dark:text-white"
                : "text-zinc-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
            }`}
          >
            <item.icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div className="text-sm text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        {tab === "plan" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={LABEL_CLASS}>Nombre del local</label>
                <input
                  className={INPUT_CLASS}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Estado operativo</label>
                <select
                  className={INPUT_CLASS}
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as PlatformTenant["status"])
                  }
                >
                  <option value="TRIAL">Prueba (Trial)</option>
                  <option value="ACTIVE">Activo</option>
                  <option value="SUSPENDED">Suspendido</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                  Plan comercial
                </span>
                <button
                  type="button"
                  onClick={() => applyPlanDefaults(planType)}
                  className="text-[11px] text-amber-600 dark:text-amber-400 hover:underline font-medium"
                >
                  Aplicar cupos y módulos sugeridos
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {PlanTypeValues.map((key) => {
                  const plan = PLAN_CATALOG[key];
                  const selected = planType === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyPlanDefaults(key)}
                      className={`p-2.5 rounded-xl border text-left transition ${
                        selected
                          ? "border-amber-500 bg-amber-500/10"
                          : "border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70"
                      }`}
                    >
                      <div className="text-xs font-semibold flex items-center justify-between gap-1">
                        <span>{plan.shortLabel}</span>
                        {selected && <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                      </div>
                      <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
                        {plan.monthlyPriceCop > 0
                          ? `${formatCop(plan.monthlyPriceCop)}/m`
                          : "Libre"}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className={LABEL_CLASS}>Tarifa mensual (COP)</label>
                <input
                  type="number"
                  min={0}
                  className={`${INPUT_CLASS} tabular-nums`}
                  value={monthlyPriceCop}
                  onChange={(e) => setMonthlyPriceCop(e.target.value)}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Ciclo de cobro</label>
                <select
                  className={INPUT_CLASS}
                  value={billingCycle}
                  onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                >
                  <option value="MONTHLY">Mensual</option>
                  <option value="QUARTERLY">Trimestral</option>
                  <option value="ANNUAL">Anual</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLASS}>Sede adicional (COP)</label>
                <input
                  type="number"
                  min={0}
                  className={`${INPUT_CLASS} tabular-nums`}
                  value={extraBranchPriceCop}
                  onChange={(e) => setExtraBranchPriceCop(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className={LABEL_CLASS}>Etiqueta plan a medida</label>
                <input
                  className={INPUT_CLASS}
                  value={customPlanLabel}
                  onChange={(e) => setCustomPlanLabel(e.target.value)}
                  placeholder="Ej. VIP Multi-Piso"
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Contacto cobros</label>
                <input
                  className={INPUT_CLASS}
                  value={billingContactName}
                  onChange={(e) => setBillingContactName(e.target.value)}
                  placeholder="Nombre facturación"
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>WhatsApp cobros</label>
                <input
                  className={INPUT_CLASS}
                  value={billingContactPhone}
                  onChange={(e) => setBillingContactPhone(e.target.value)}
                  placeholder="3001234567"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className={LABEL_CLASS}>Email facturación</label>
                <input
                  type="email"
                  className={INPUT_CLASS}
                  value={billingContactEmail}
                  onChange={(e) => setBillingContactEmail(e.target.value)}
                  placeholder="pagos@local.com"
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Notas comerciales</label>
                <input
                  className={INPUT_CLASS}
                  value={commercialNotes}
                  onChange={(e) => setCommercialNotes(e.target.value)}
                  placeholder="Acuerdo comercial / observaciones"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={LABEL_CLASS}>Máx. sedes</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  className={INPUT_CLASS}
                  value={maxBranches}
                  onChange={(e) => setMaxBranches(e.target.value)}
                />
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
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
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "+15 días", days: 15 },
                  { label: "+30 días", days: 30 },
                  { label: "+1 año", days: 365 },
                ].map((opt) => (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() =>
                      setSubscriptionEndsAt((prev) => extendFromDate(prev, opt.days))
                    }
                    className="px-2.5 py-2 rounded-lg text-xs border border-slate-200 dark:border-zinc-700 hover:border-amber-500 transition"
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSubscriptionEndsAt("")}
                  className="px-2.5 py-2 rounded-lg text-xs border border-slate-200 dark:border-zinc-700 hover:border-amber-500 transition"
                >
                  Ilimitado
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "features" && (
          <div className="space-y-3">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              Activa o restringe módulos específicos para este local. Los menús y pantallas del negocio se ajustan automáticamente según estas funciones.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {FEATURE_META.map((feat) => {
                const isDian = feat.key === "dian";
                return (
                  <FeatureSwitch
                    key={feat.key}
                    label={feat.label}
                    description={feat.description}
                    checked={isDian ? dianEnabled : features[feat.key]}
                    onChange={(value) => {
                      setFeatures((current) => ({ ...current, [feat.key]: value }));
                      if (isDian) {
                        setDianEnabled(value);
                        setDianDirty(true);
                      }
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {tab === "dian" && (
          <div className="space-y-3">
            <FeatureSwitch
              label="Facturación Electrónica DIAN (MATIAS API)"
              description="Habilita POS Electrónico y Notas Crédito ante la DIAN para este establecimiento"
              checked={dianEnabled}
              onChange={(value) => {
                setDianEnabled(value);
                setFeatures((current) => ({ ...current, dian: value }));
                setDianDirty(true);
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className={LABEL_CLASS}>Ambiente MATIAS</label>
                <select
                  className={INPUT_CLASS}
                  value={dianEnvironment}
                  onChange={(e) => {
                    setDianEnvironment(
                      e.target.value === "PRODUCTION" ? "PRODUCTION" : "SANDBOX",
                    );
                    setDianDirty(true);
                  }}
                >
                  <option value="SANDBOX">Pruebas (Sandbox)</option>
                  <option value="PRODUCTION">Producción</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLASS}>Impuesto POS</label>
                <select
                  className={INPUT_CLASS}
                  value={dianTaxType}
                  onChange={(e) => {
                    const next = e.target.value as "ICO" | "IVA" | "EXEMPT";
                    setDianTaxType(next);
                    setDianTaxRate(next === "IVA" ? "19" : next === "ICO" ? "8" : "0");
                    setDianDirty(true);
                  }}
                >
                  <option value="ICO">Impoconsumo (ICO 8%)</option>
                  <option value="IVA">IVA General (19%)</option>
                  <option value="EXEMPT">Exento / No responsable (0%)</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLASS}>Razón Social Emisora</label>
                <input
                  className={INPUT_CLASS}
                  value={dianLegalName}
                  onChange={(e) => {
                    setDianLegalName(e.target.value);
                    setDianDirty(true);
                  }}
                  placeholder="Ej. Bar La Rockola S.A.S."
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>NIT Emisor (con o sin DV)</label>
                <input
                  className={INPUT_CLASS}
                  value={dianNit}
                  onChange={(e) => {
                    setDianNit(e.target.value);
                    setDianDirty(true);
                  }}
                  placeholder="Ej. 901234567-1"
                />
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className={LABEL_CLASS}>API Key / Token MATIAS</label>
                  {dc?.hasApiKey && (
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Guardada ({dc.maskedApiKey ?? "••••"})
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  className={INPUT_CLASS}
                  value={dianApiKey}
                  onChange={(e) => {
                    setDianApiKey(e.target.value);
                    setDianDirty(true);
                  }}
                  placeholder={
                    dc?.hasApiKey
                      ? "Dejar vacío para conservar el token actual"
                      : "Pega aquí tu Bearer Token de MATIAS"
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>
                  ID Empresa en MATIAS (Client UUID — opcional multi-cliente)
                </label>
                <input
                  className={INPUT_CLASS}
                  value={dianCompanyId}
                  onChange={(e) => {
                    setDianCompanyId(e.target.value);
                    setDianDirty(true);
                  }}
                  placeholder="UUID de sub-cliente en tu cuenta Casa de Software"
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Prefijo POS</label>
                <input
                  className={INPUT_CLASS}
                  value={dianPrefix}
                  onChange={(e) => {
                    setDianPrefix(e.target.value.toUpperCase());
                    setDianDirty(true);
                  }}
                  placeholder="POS"
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Nº Resolución DIAN</label>
                <input
                  className={INPUT_CLASS}
                  value={dianResolution}
                  onChange={(e) => {
                    setDianResolution(e.target.value);
                    setDianDirty(true);
                  }}
                  placeholder="Ej. 18764000001234"
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Rango Desde</label>
                <input
                  type="number"
                  min={1}
                  className={INPUT_CLASS}
                  value={dianRangeFrom}
                  onChange={(e) => {
                    setDianRangeFrom(e.target.value);
                    setDianDirty(true);
                  }}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Rango Hasta</label>
                <input
                  type="number"
                  min={1}
                  className={INPUT_CLASS}
                  value={dianRangeTo}
                  onChange={(e) => {
                    setDianRangeTo(e.target.value);
                    setDianDirty(true);
                  }}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Siguiente Consecutivo</label>
                <input
                  type="number"
                  min={1}
                  className={INPUT_CLASS}
                  value={dianNextNumber}
                  onChange={(e) => {
                    setDianNextNumber(e.target.value);
                    setDianDirty(true);
                  }}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>
                  Clave Técnica {dc?.hasTechnicalKey ? "(Guardada)" : "(Opcional)"}
                </label>
                <input
                  type="password"
                  className={INPUT_CLASS}
                  value={dianTechnicalKey}
                  onChange={(e) => {
                    setDianTechnicalKey(e.target.value);
                    setDianDirty(true);
                  }}
                  placeholder={dc?.hasTechnicalKey ? "Conservar actual" : "Clave técnica"}
                />
              </div>
            </div>

            {dianTestFeedback && (
              <div
                className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs border ${
                  dianTestFeedback.ok
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                    : "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300"
                }`}
              >
                {dianTestFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{dianTestFeedback.message}</span>
              </div>
            )}

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={testDianConnection}
              disabled={testingDian}
              className="w-full"
            >
              <PlugZap className="w-4 h-4" />
              {testingDian ? "Probando conexión..." : "Probar Conexión con MATIAS API"}
            </Button>
          </div>
        )}

        <div className="flex gap-2 pt-1 border-t border-slate-200 dark:border-zinc-800">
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
