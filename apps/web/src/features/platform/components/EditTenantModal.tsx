import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, FileCode2, PlugZap, AlertTriangle } from "lucide-react";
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
  const [name, setName] = useState(tenant.name);
  const [status, setStatus] = useState<PlatformTenant["status"]>(tenant.status);
  const [planType, setPlanType] = useState<PlatformTenant["planType"]>(
    tenant.planType,
  );
  const [maxDevices, setMaxDevices] = useState(String(tenant.maxDevices));
  const [maxStations, setMaxStations] = useState(String(tenant.maxStations));
  const [maxBranches, setMaxBranches] = useState(String(tenant.maxBranches ?? 1));
  const [subscriptionEndsAt, setSubscriptionEndsAt] = useState(
    tenant.subscriptionEndsAt
      ? new Date(tenant.subscriptionEndsAt).toISOString().slice(0, 10)
      : "",
  );
  const [features, setFeatures] = useState<Record<string, boolean>>(() => ({
    ...(tenant.features ?? {}),
    inventory: tenant.features?.inventory ?? true,
    dian: dc?.dianEnabled ?? tenant.features?.dian ?? false,
  }));

  // DIAN MATIAS API configuration
  const [showDianPanel, setShowDianPanel] = useState(Boolean(dc?.dianEnabled));
  const [dianEnabled, setDianEnabled] = useState(Boolean(dc?.dianEnabled));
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
  const [testingDian, setTestingDian] = useState(false);
  const [dianTestFeedback, setDianTestFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    };
    if (payload.name !== undefined && payload.name.length < 2) {
      setError("El nombre debe tener al menos 2 caracteres");
      return;
    }
    setSaving(true);
    try {
      await platformApi.patch(`/tenants/${tenant.id}`, payload);
      if (showDianPanel || dianEnabled !== Boolean(dc?.dianEnabled)) {
        await platformApi.patch(
          `/tenants/${tenant.id}/dian-config`,
          buildDianPayload(),
        );
      }
      toast.success("Local y configuración guardados");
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
          <div className="col-span-2">
            <label className={LABEL_CLASS}>Máx. sedes</label>
            <input
              type="number"
              min={1}
              max={50}
              className={INPUT_CLASS}
              value={maxBranches}
              onChange={(e) => setMaxBranches(e.target.value)}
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
            description="Descuento de stock por unidad vendida, combos y conteo de botellas"
            checked={features.inventory ?? false}
            onChange={(value) =>
              setFeatures((current) => ({ ...current, inventory: value }))
            }
          />
          <FeatureSwitch
            label="Facturación Electrónica DIAN (MATIAS API)"
            description="Habilita POS Electrónico y Notas Crédito ante la DIAN"
            checked={dianEnabled}
            onChange={(value) => {
              setDianEnabled(value);
              setFeatures((current) => ({ ...current, dian: value }));
              if (value) setShowDianPanel(true);
            }}
          />
        </div>

        {/* Collapsible DIAN MATIAS API panel */}
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowDianPanel((v) => !v)}
            className="w-full px-3 py-2.5 flex items-center justify-between text-left text-xs font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400"
          >
            <span className="inline-flex items-center gap-1.5">
              <FileCode2 className="w-4 h-4" />
              Configuración MATIAS API (DIAN Colombia)
            </span>
            <span>{showDianPanel ? "Ocultar" : "Configurar"}</span>
          </button>

          {showDianPanel && (
            <div className="p-3 pt-0 space-y-3 border-t border-slate-200 dark:border-zinc-800">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2.5">
                <div>
                  <label className={LABEL_CLASS}>Ambiente MATIAS</label>
                  <select
                    className={INPUT_CLASS}
                    value={dianEnvironment}
                    onChange={(e) =>
                      setDianEnvironment(
                        e.target.value === "PRODUCTION" ? "PRODUCTION" : "SANDBOX",
                      )
                    }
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
                    onChange={(e) => setDianLegalName(e.target.value)}
                    placeholder="Ej. Bar La Rockola S.A.S."
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>NIT Emisor (con o sin DV)</label>
                  <input
                    className={INPUT_CLASS}
                    value={dianNit}
                    onChange={(e) => setDianNit(e.target.value)}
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
                    onChange={(e) => setDianApiKey(e.target.value)}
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
                    onChange={(e) => setDianCompanyId(e.target.value)}
                    placeholder="UUID de sub-cliente en tu cuenta Casa de Software"
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Prefijo POS</label>
                  <input
                    className={INPUT_CLASS}
                    value={dianPrefix}
                    onChange={(e) => setDianPrefix(e.target.value.toUpperCase())}
                    placeholder="POS"
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Nº Resolución DIAN</label>
                  <input
                    className={INPUT_CLASS}
                    value={dianResolution}
                    onChange={(e) => setDianResolution(e.target.value)}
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
                    onChange={(e) => setDianRangeFrom(e.target.value)}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Rango Hasta</label>
                  <input
                    type="number"
                    min={1}
                    className={INPUT_CLASS}
                    value={dianRangeTo}
                    onChange={(e) => setDianRangeTo(e.target.value)}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Siguiente Consecutivo</label>
                  <input
                    type="number"
                    min={1}
                    className={INPUT_CLASS}
                    value={dianNextNumber}
                    onChange={(e) => setDianNextNumber(e.target.value)}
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
                    onChange={(e) => setDianTechnicalKey(e.target.value)}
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
