import { useState } from "react";
import { toast } from "sonner";
import {
  Building2,
  Check,
  ChefHat,
  Crown,
  KeyRound,
  RefreshCw,
  Sparkles,
  Store,
  Wine,
} from "lucide-react";
import {
  BUSINESS_MODE_PRESETS,
  FEATURE_META,
  PLAN_CATALOG,
  PlanTypeValues,
  type BillingCycle,
  type BusinessMode,
  type PlanType,
  type TenantFeatures,
} from "@app/shared";
import { formatCop } from "../../../lib/utils";
import platformApi from "../../../lib/platformApi";
import type { CreateTenantPayload } from "../../../lib/platformApi";
import { Button } from "../../../components/ui/Button";
import { Badge } from "../../../components/ui/Badge";
import { Modal } from "../../../components/ui/Modal";
import { FeatureSwitch, INPUT_CLASS, LABEL_CLASS, slugify } from "./platformHelpers";

export interface CreatedTenantInfo {
  tenantName: string;
  slug: string;
  planName: string;
  businessModeName: string;
  branchName: string;
  branchCity: string;
  ownerName: string;
  ownerUsername: string;
  ownerPassword: string;
  ownerPin: string;
}

const MODE_ICONS: Record<BusinessMode, typeof Wine> = {
  BAR_LOCAL: Wine,
  GASTROBAR: ChefHat,
  NIGHTCLUB: Crown,
  FRANCHISE: Building2,
};

const QUICK_CITIES = ["Bogotá", "Medellín", "Cali", "Barranquilla", "Cartagena", "Bucaramanga"];

function addDaysIsoDate(days: number): string {
  const target = new Date(Date.now() + days * 86400000);
  return target.toISOString().slice(0, 10);
}

function generateStrongPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "Nf!";
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function CreateTenantModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (info: CreatedTenantInfo) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Modality, Venue Identity & Primary Branch
  const [businessMode, setBusinessMode] = useState<BusinessMode>("BAR_LOCAL");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [branchName, setBranchName] = useState("Sede Principal");
  const [branchCity, setBranchCity] = useState("Medellín");
  const [branchAddress, setBranchAddress] = useState("");
  const [branchPhone, setBranchPhone] = useState("");

  // Step 2: Plan, Quotas, Subscription & Feature Modules
  const [planType, setPlanType] = useState<PlanType>(
    BUSINESS_MODE_PRESETS.BAR_LOCAL.recommendedPlan,
  );
  const [status, setStatus] = useState<CreateTenantPayload["status"]>("TRIAL");
  const [subscriptionEndsAt, setSubscriptionEndsAt] = useState(() => addDaysIsoDate(15));
  const [maxBranches, setMaxBranches] = useState(
    String(BUSINESS_MODE_PRESETS.BAR_LOCAL.defaultMaxBranches),
  );
  const [maxDevices, setMaxDevices] = useState(
    String(BUSINESS_MODE_PRESETS.BAR_LOCAL.defaultMaxDevices),
  );
  const [maxStations, setMaxStations] = useState(
    String(BUSINESS_MODE_PRESETS.BAR_LOCAL.defaultMaxStations),
  );
  const [features, setFeatures] = useState<TenantFeatures>(() => ({
    ...BUSINESS_MODE_PRESETS.BAR_LOCAL.features,
  }));
  const [monthlyPriceCop, setMonthlyPriceCop] = useState(
    String(PLAN_CATALOG[BUSINESS_MODE_PRESETS.BAR_LOCAL.recommendedPlan].monthlyPriceCop),
  );
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("MONTHLY");
  const [customPlanLabel, setCustomPlanLabel] = useState("");
  const [billingContactName, setBillingContactName] = useState("");
  const [billingContactPhone, setBillingContactPhone] = useState("");

  // Step 3: Owner & Initial Setup
  const [ownerName, setOwnerName] = useState("");
  const [ownerUsername, setOwnerUsername] = useState("");
  const [ownerUsernameTouched, setOwnerUsernameTouched] = useState(false);
  const [ownerPassword, setOwnerPassword] = useState("");
  const [ownerPin, setOwnerPin] = useState("1234");
  const [seedTemplate, setSeedTemplate] = useState(true);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function selectBusinessMode(mode: BusinessMode) {
    const preset = BUSINESS_MODE_PRESETS[mode];
    setBusinessMode(mode);
    setPlanType(preset.recommendedPlan);
    setMaxBranches(String(preset.defaultMaxBranches));
    setMaxDevices(String(preset.defaultMaxDevices));
    setMaxStations(String(preset.defaultMaxStations));
    setMonthlyPriceCop(String(PLAN_CATALOG[preset.recommendedPlan].monthlyPriceCop));
    setFeatures({ ...preset.features });
  }

  function applyPlanPreset(plan: PlanType) {
    const def = PLAN_CATALOG[plan].defaults;
    setPlanType(plan);
    setMaxBranches(String(def.maxBranches));
    setMaxDevices(String(def.maxDevices));
    setMaxStations(String(def.maxStations));
    if (plan !== "CUSTOM") {
      setMonthlyPriceCop(String(PLAN_CATALOG[plan].monthlyPriceCop));
    }
    setFeatures({ ...def.features });
  }

  function handleName(value: string) {
    setName(value);
    if (!slugTouched) setSlug(slugify(value));
  }

  function handleOwnerName(value: string) {
    setOwnerName(value);
    if (!ownerUsernameTouched) {
      const candidate = slugify(value).slice(0, 20);
      setOwnerUsername(candidate || "");
    }
  }

  function validateStep1(): boolean {
    if (name.trim().length < 2) {
      setError("El nombre del local debe tener al menos 2 caracteres");
      return false;
    }
    if (!/^[a-z0-9-]+$/.test(slug.trim()) || slug.trim().length < 2) {
      setError("El código del local debe tener mínimo 2 caracteres (minúsculas, números y guiones)");
      return false;
    }
    if (branchCity.trim().length < 2) {
      setError("Indica la ciudad de la sede principal");
      return false;
    }
    return true;
  }

  function validateStep2(): boolean {
    const b = Number(maxBranches) || 0;
    const d = Number(maxDevices) || 0;
    const s = Number(maxStations) || 0;
    if (b < 1 || d < 1 || s < 1) {
      setError("Los cupos de sedes, dispositivos y estaciones deben ser mayores a 0");
      return false;
    }
    return true;
  }

  function goNext() {
    setError(null);
    if (step === 1 && !validateStep1()) return;
    if (step === 2 && !validateStep2()) return;
    setStep((prev) => (prev === 1 ? 2 : 3));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!validateStep1() || !validateStep2()) return;

    const payload: CreateTenantPayload = {
      name: name.trim(),
      slug: slug.trim(),
      businessMode,
      planType,
      status,
      maxBranches: Math.max(1, Number(maxBranches) || 1),
      maxDevices: Math.max(1, Number(maxDevices) || 1),
      maxStations: Math.max(1, Number(maxStations) || 1),
      branchName: branchName.trim() || "Sede Principal",
      branchCity: branchCity.trim() || "Principal",
      ...(branchAddress.trim() ? { branchAddress: branchAddress.trim() } : {}),
      ...(branchPhone.trim() ? { branchPhone: branchPhone.trim() } : {}),
      subscriptionEndsAt: subscriptionEndsAt
        ? new Date(`${subscriptionEndsAt}T23:59:59.000Z`).toISOString()
        : null,
      features,
      billingCycle,
      monthlyPriceCop: Math.max(0, Math.trunc(Number(monthlyPriceCop) || 0)),
      customPlanLabel: customPlanLabel.trim() || null,
      billingContactName: billingContactName.trim() || null,
      billingContactPhone: billingContactPhone.trim() || null,
      ownerName: ownerName.trim(),
      ownerUsername: ownerUsername.trim(),
      ownerPassword,
      ownerPin: ownerPin.trim(),
      seedTemplate,
    };

    if (payload.ownerName.length < 2) {
      setError("Ingresa el nombre del dueño o administrador");
      return;
    }
    if (payload.ownerUsername.length < 3 || !/^[a-z0-9-]+$/.test(payload.ownerUsername)) {
      setError("El usuario del dueño requiere mínimo 3 caracteres (minúsculas, números y guiones)");
      return;
    }
    if (payload.ownerPassword.length < 6) {
      setError("La contraseña del dueño debe tener al menos 6 caracteres");
      return;
    }
    if (!/^\d{4,6}$/.test(payload.ownerPin)) {
      setError("El PIN administrativo debe tener entre 4 y 6 dígitos");
      return;
    }

    setSaving(true);
    try {
      await platformApi.post("/tenants", payload);
      toast.success("Local activado y listo para operar");
      onCreated({
        tenantName: payload.name,
        slug: payload.slug,
        planName: PLAN_CATALOG[payload.planType].name,
        businessModeName: BUSINESS_MODE_PRESETS[payload.businessMode].name,
        branchName: payload.branchName ?? "Sede Principal",
        branchCity: payload.branchCity ?? "Principal",
        ownerName: payload.ownerName,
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

  const modePreset = BUSINESS_MODE_PRESETS[businessMode];
  const activeFeatureCount = Object.values(features).filter(Boolean).length;

  return (
    <Modal open={true} onClose={onClose} title="Activar Nuevo Local" className="max-w-2xl">
      {/* Stepper indicator */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { num: 1 as const, label: "1. Modalidad y Sede" },
          { num: 2 as const, label: "2. Plan y Módulos" },
          { num: 3 as const, label: "3. Dueño y Lanzamiento" },
        ].map((item) => {
          const isCurrent = step === item.num;
          const isDone = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              onClick={() => {
                setError(null);
                if (item.num < step) setStep(item.num);
              }}
              disabled={item.num > step}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition text-left flex items-center gap-1.5 ${
                isCurrent
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-400"
                  : isDone
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                    : "bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-zinc-400"
              }`}
            >
              {isDone && <Check className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div className="text-sm text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                Modalidad del establecimiento
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(Object.keys(BUSINESS_MODE_PRESETS) as BusinessMode[]).map((key) => {
                  const preset = BUSINESS_MODE_PRESETS[key];
                  const Icon = MODE_ICONS[key];
                  const selected = businessMode === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => selectBusinessMode(key)}
                      className={`p-3 rounded-xl border text-left transition flex items-start gap-2.5 ${
                        selected
                          ? "border-amber-500 bg-amber-500/10 shadow-sm"
                          : "border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70 hover:border-slate-300 dark:hover:border-zinc-700"
                      }`}
                    >
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          selected
                            ? "bg-amber-500 text-slate-950"
                            : "bg-white dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border border-slate-200 dark:border-zinc-700"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold flex items-center gap-1.5 flex-wrap">
                          <span>{preset.name}</span>
                          <Badge tone={selected ? "warning" : "neutral"}>
                            {PLAN_CATALOG[preset.recommendedPlan].shortLabel}
                          </Badge>
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                          {preset.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className={LABEL_CLASS}>Nombre comercial del local *</label>
                <input
                  className={INPUT_CLASS}
                  value={name}
                  onChange={(e) => handleName(e.target.value)}
                  placeholder="Ej: La 93 Club & Bar"
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Código de ingreso (slug) *</label>
                <input
                  className={INPUT_CLASS}
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                  }}
                  placeholder="la-93-club"
                />
                {slug && (
                  <div className="text-[11px] text-zinc-400 mt-1 truncate">
                    Menú QR: /m/{slug}/principal
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-200 dark:border-zinc-800 pt-3">
              <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-amber-500" />
                Sede inicial y ubicación
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLASS}>Nombre sede principal</label>
                  <input
                    className={INPUT_CLASS}
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="Sede Principal"
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Ciudad *</label>
                  <input
                    className={INPUT_CLASS}
                    value={branchCity}
                    onChange={(e) => setBranchCity(e.target.value)}
                    placeholder="Medellín"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_CITIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setBranchCity(c)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] border transition ${
                      branchCity === c
                        ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold"
                        : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLASS}>Dirección (opcional)</label>
                  <input
                    className={INPUT_CLASS}
                    value={branchAddress}
                    onChange={(e) => setBranchAddress(e.target.value)}
                    placeholder="Cra 33 #8-40, Provenza"
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Teléfono / WhatsApp (opcional)</label>
                  <input
                    className={INPUT_CLASS}
                    value={branchPhone}
                    onChange={(e) => setBranchPhone(e.target.value)}
                    placeholder="3001234567"
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={onClose} className="flex-1">
                Cancelar
              </Button>
              <Button type="button" onClick={goNext} className="flex-1">
                Siguiente: Plan y Módulos
              </Button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                Nivel del plan comercial
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                {PlanTypeValues.map((key) => {
                  const plan = PLAN_CATALOG[key];
                  const selected = planType === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyPlanPreset(key)}
                      className={`p-3 rounded-xl border text-left transition ${
                        selected
                          ? "border-amber-500 bg-amber-500/10"
                          : "border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/70"
                      }`}
                    >
                      <div className="font-semibold text-xs sm:text-sm flex items-center justify-between gap-1">
                        <span>{plan.shortLabel}</span>
                        {selected && <Check className="w-4 h-4 text-amber-500 shrink-0" />}
                      </div>
                      <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                        {plan.monthlyPriceCop > 0
                          ? `${formatCop(plan.monthlyPriceCop)}/mes`
                          : "Tarifa libre"}
                      </div>
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2">
                        {plan.tagline}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className={LABEL_CLASS}>Tarifa mensual pactada (COP)</label>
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
                <label className={LABEL_CLASS}>
                  {planType === "CUSTOM" ? "Nombre del plan a medida" : "Etiqueta comercial (opcional)"}
                </label>
                <input
                  className={INPUT_CLASS}
                  value={customPlanLabel}
                  onChange={(e) => setCustomPlanLabel(e.target.value)}
                  placeholder={planType === "CUSTOM" ? "Ej. Paquete VIP Especial" : "Opcional"}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className={LABEL_CLASS}>Contacto facturación (nombre)</label>
                <input
                  className={INPUT_CLASS}
                  value={billingContactName}
                  onChange={(e) => setBillingContactName(e.target.value)}
                  placeholder="Opcional"
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>WhatsApp cobros (opcional)</label>
                <input
                  className={INPUT_CLASS}
                  value={billingContactPhone}
                  onChange={(e) => setBillingContactPhone(e.target.value)}
                  placeholder="3001234567"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className={LABEL_CLASS}>Estado inicial</label>
                <select
                  className={INPUT_CLASS}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as CreateTenantPayload["status"])}
                >
                  <option value="TRIAL">Prueba</option>
                  <option value="ACTIVE">Activo</option>
                </select>
              </div>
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
                <label className={LABEL_CLASS}>Máx. estaciones KDS</label>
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
                <label className={LABEL_CLASS}>Vigencia / Corte de suscripción</label>
                <input
                  type="date"
                  className={INPUT_CLASS}
                  value={subscriptionEndsAt}
                  onChange={(e) => setSubscriptionEndsAt(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "15 días", days: 15 },
                  { label: "30 días", days: 30 },
                  { label: "1 año", days: 365 },
                ].map((opt) => (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() => setSubscriptionEndsAt(addDaysIsoDate(opt.days))}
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
                  Sin vencimiento
                </button>
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-200 dark:border-zinc-800 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                  Módulos habilitados ({activeFeatureCount} de {FEATURE_META.length})
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Personalizable por cliente
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {FEATURE_META.map((feat) => (
                  <FeatureSwitch
                    key={feat.key}
                    label={feat.label}
                    description={feat.description}
                    checked={features[feat.key]}
                    onChange={(val) =>
                      setFeatures((prev) => ({ ...prev, [feat.key]: val }))
                    }
                  />
                ))}
              </div>
            </div>

            <div className="sticky bottom-0 bg-white dark:bg-[#111827] pt-3 pb-1 border-t border-slate-200 dark:border-zinc-800 flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setError(null);
                  setStep(1);
                }}
                className="flex-1"
              >
                Atrás
              </Button>
              <Button type="button" onClick={goNext} className="flex-1">
                Siguiente: Credenciales Dueño
              </Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="space-y-3">
              <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                Cuenta administradora (Dueño)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLASS}>Nombre completo del dueño *</label>
                  <input
                    className={INPUT_CLASS}
                    value={ownerName}
                    onChange={(e) => handleOwnerName(e.target.value)}
                    placeholder="Ej: Carlos Mendoza"
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Usuario de acceso *</label>
                  <input
                    className={INPUT_CLASS}
                    value={ownerUsername}
                    onChange={(e) => {
                      setOwnerUsernameTouched(true);
                      setOwnerUsername(
                        e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                      );
                    }}
                    placeholder="carlos-mendoza"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs text-zinc-500 dark:text-zinc-400">
                      Contraseña inicial *
                    </label>
                    <button
                      type="button"
                      onClick={() => setOwnerPassword(generateStrongPassword())}
                      className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 hover:underline font-medium"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Generar segura
                    </button>
                  </div>
                  <input
                    type="text"
                    className={INPUT_CLASS}
                    value={ownerPassword}
                    onChange={(e) => setOwnerPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Mínimo 6 caracteres"
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>PIN administrativo (4-6 dígitos) *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    className={INPUT_CLASS}
                    value={ownerPin}
                    onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, ""))}
                    placeholder="1234"
                  />
                </div>
              </div>
            </div>

            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60 cursor-pointer">
              <input
                type="checkbox"
                checked={seedTemplate}
                onChange={(e) => setSeedTemplate(e.target.checked)}
                className="w-4 h-4 rounded accent-amber-500 mt-0.5 shrink-0"
              />
              <div className="text-xs">
                <div className="font-semibold text-sm flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  Precargar plantilla operativa ({modePreset.name})
                </div>
                <div className="text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {modePreset.seedSummary}
                </div>
              </div>
            </label>

            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 space-y-2 text-xs">
              <div className="font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide text-[11px]">
                Resumen de activación
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-zinc-600 dark:text-zinc-300">
                <div>
                  Local: <strong>{name || "—"}</strong> (<span className="font-mono">{slug || "—"}</span>)
                </div>
                <div>
                  Sede: <strong>{branchName || "Sede Principal"}</strong> · {branchCity}
                </div>
                <div>
                  Plan: <strong>{PLAN_CATALOG[planType].name}</strong> ({status === "TRIAL" ? "Prueba" : "Activo"})
                </div>
                <div>
                  Cupos: <strong>{maxBranches}</strong> sedes · <strong>{maxDevices}</strong> disp. · <strong>{maxStations}</strong> KDS
                </div>
              </div>
              <div className="flex flex-wrap gap-1 pt-1">
                {FEATURE_META.filter((f) => features[f.key]).map((f) => (
                  <Badge key={f.key} tone="warning">
                    {f.shortLabel}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="sticky bottom-0 bg-white dark:bg-[#111827] pt-3 pb-1 border-t border-slate-200 dark:border-zinc-800 flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setError(null);
                  setStep(2);
                }}
                className="flex-1"
              >
                Atrás
              </Button>
              <Button type="submit" disabled={saving} className="flex-1">
                {saving ? "Creando local..." : "Activar y Crear Local"}
              </Button>
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}
