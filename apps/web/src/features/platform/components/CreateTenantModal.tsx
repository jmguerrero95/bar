import { useState } from "react";
import { toast } from "sonner";
import platformApi from "../../../lib/platformApi";
import type { CreateTenantPayload } from "../../../lib/platformApi";
import { Button } from "../../../components/ui/Button";
import { Modal } from "../../../components/ui/Modal";
import { INPUT_CLASS, LABEL_CLASS, slugify } from "./platformHelpers";

export interface CreatedTenantInfo {
  tenantName: string;
  slug: string;
  ownerUsername: string;
  ownerPassword: string;
  ownerPin: string;
}

export function CreateTenantModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (info: CreatedTenantInfo) => void;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [planType, setPlanType] = useState<CreateTenantPayload["planType"]>("SMALL");
  const [status, setStatus] = useState<CreateTenantPayload["status"]>("TRIAL");
  const [maxDevices, setMaxDevices] = useState("3");
  const [maxStations, setMaxStations] = useState("1");
  const [maxBranches, setMaxBranches] = useState("1");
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
      maxBranches: Number(maxBranches) || 1,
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
    if (payload.maxDevices < 1 || payload.maxStations < 1 || payload.maxBranches < 1) {
      setError("Los límites de dispositivos, estaciones y sedes deben ser mayores a 0");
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
    <Modal open={true} onClose={onClose} title="Nuevo local" className="max-w-xl">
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
