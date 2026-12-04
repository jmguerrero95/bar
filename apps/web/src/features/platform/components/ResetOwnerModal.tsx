import { useState } from "react";
import { toast } from "sonner";
import platformApi from "../../../lib/platformApi";
import type { PlatformTenant } from "../../../lib/platformApi";
import { Button } from "../../../components/ui/Button";
import { Modal } from "../../../components/ui/Modal";
import { INPUT_CLASS, LABEL_CLASS } from "./platformHelpers";

export function ResetOwnerModal({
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
      closeOnBackdrop={false}
      closeOnEscape={false}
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
