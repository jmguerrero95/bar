import { useEffect, useState } from "react";
import { Delete, KeyRound } from "lucide-react";
import { toast } from "sonner";
import api from "../lib/api";
import { useAuth, type AuthUser } from "../lib/auth";
import { triggerHaptic } from "../lib/haptics";
import { USER_ROLE_LABELS } from "../lib/labels";
import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";

export function QuickSwitchModal({
  open,
  onClose,
  onSwitched,
}: {
  open: boolean;
  onClose: () => void;
  onSwitched?: (user: AuthUser) => void;
}) {
  const { user, applySession } = useAuth();
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPin("");
      setError(null);
      return;
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key >= "0" && e.key <= "9") {
        setPin((p) => (p.length < 6 ? p + e.key : p));
      } else if (e.key === "Backspace") {
        setPin((p) => p.slice(0, -1));
      } else if (e.key === "Enter" && pin.length >= 4) {
        void submit();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  async function submit() {
    if (pin.length < 4 || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.post<{ accessToken: string; user: AuthUser }>(
        "/auth/quick-switch",
        { pin },
      );
      applySession(res.data.accessToken, res.data.user);
      triggerHaptic("success");
      toast.success(
        `Turno activo: ${res.data.user.name} (${USER_ROLE_LABELS[res.data.user.role] ?? res.data.user.role})`,
      );
      onSwitched?.(res.data.user);
      onClose();
    } catch (err) {
      triggerHaptic("error");
      setError(err instanceof Error ? err.message : "PIN rápido inválido");
      setPin("");
    } finally {
      setLoading(false);
    }
  }

  function pressKey(k: string) {
    triggerHaptic("tap");
    if (k === "del") setPin((p) => p.slice(0, -1));
    else if (pin.length < 6) setPin((p) => p + k);
  }

  return (
    <Modal open={open} onClose={onClose} title="Cambio rápido por PIN">
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
          <span className="text-zinc-500">Sesión actual:</span>
          <span className="font-semibold">
            {user?.name} · {USER_ROLE_LABELS[user?.role ?? ""] ?? user?.role}
          </span>
        </div>

        <div className="flex items-center justify-center gap-2 py-2">
          <KeyRound className="w-5 h-5 text-amber-500 shrink-0" />
          <div className="flex gap-2">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className={`w-4 h-4 rounded-full border transition ${
                  i < pin.length
                    ? "bg-amber-500 border-amber-500 scale-110"
                    : "border-slate-300 dark:border-zinc-700"
                }`}
              />
            ))}
          </div>
        </div>

        {error && (
          <div className="text-sm text-center text-rose-500 font-medium">{error}</div>
        )}

        <div className="grid grid-cols-3 gap-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"].map((k, idx) =>
            k === "" ? (
              <div key={idx} />
            ) : (
              <button
                key={idx}
                type="button"
                onClick={() => pressKey(k)}
                className="min-h-14 rounded-xl bg-slate-100 dark:bg-zinc-900 hover:bg-slate-200 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-800 text-lg font-semibold flex items-center justify-center active:scale-95 transition"
              >
                {k === "del" ? <Delete className="w-5 h-5" /> : k}
              </button>
            ),
          )}
        </div>

        <div className="flex gap-2 pt-1">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            className="flex-1"
            onClick={() => void submit()}
            disabled={pin.length < 4 || loading}
          >
            {loading ? "Cambiando..." : "Cambiar integrante"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
