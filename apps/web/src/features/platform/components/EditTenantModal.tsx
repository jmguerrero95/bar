import { useState } from "react";
import { toast } from "sonner";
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
      maxBranches: Number(maxBranches) || tenant.maxBranches || 1,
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
