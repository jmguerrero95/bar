import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Send,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useBranch } from "../../../lib/branch";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Badge } from "../../../components/ui/Badge";

interface TelegramConfigState {
  scope: "TENANT" | "BRANCH";
  isMultiBranch: boolean;
  branchName: string;
  tenantName: string;
  telegramEnabled: boolean;
  effectiveEnabled: boolean;
  hasBotToken: boolean;
  botTokenMasked: string | null;
  telegramChatId: string;
  telegramAlertOnShortage: boolean;
  telegramAlertOnDiscounts: boolean;
  telegramAlertOnVoids: boolean;
  telegramAlertOnVipWaive: boolean;
  telegramDiscountThresholdPct: number;
  telegramVoidThresholdCop: number;
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 border-b border-slate-100 dark:border-zinc-800 last:border-b-0">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-zinc-500 dark:text-zinc-400">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full transition shrink-0 ${
          checked ? "bg-amber-500" : "bg-slate-300 dark:bg-zinc-700"
        }`}
      >
        <span
          className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition ${
            checked ? "left-5" : "left-0.5"
          }`}
        />
      </button>
    </div>
  );
}

export function TelegramTab({ onAuditRefresh }: { onAuditRefresh: () => Promise<void> }) {
  const { activeBranchId } = useBranch();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [scope, setScope] = useState<"TENANT" | "BRANCH">("TENANT");
  const [isMultiBranch, setIsMultiBranch] = useState(false);
  const [branchName, setBranchName] = useState("");
  const [telegramEnabled, setTelegramEnabled] = useState(false);
  const [hasBotToken, setHasBotToken] = useState(false);
  const [botToken, setBotToken] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [alertOnShortage, setAlertOnShortage] = useState(true);
  const [alertOnDiscounts, setAlertOnDiscounts] = useState(true);
  const [alertOnVoids, setAlertOnVoids] = useState(true);
  const [alertOnVipWaive, setAlertOnVipWaive] = useState(true);
  const [discountThresholdPct, setDiscountThresholdPct] = useState(15);
  const [voidThresholdCop, setVoidThresholdCop] = useState(30000);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<TelegramConfigState>("/telegram/config");
      const d = res.data;
      setScope(d.scope);
      setIsMultiBranch(d.isMultiBranch);
      setBranchName(d.branchName);
      setTelegramEnabled(d.telegramEnabled);
      setHasBotToken(d.hasBotToken);
      setBotToken(d.botTokenMasked ?? "");
      setTelegramChatId(d.telegramChatId ?? "");
      setAlertOnShortage(d.telegramAlertOnShortage);
      setAlertOnDiscounts(d.telegramAlertOnDiscounts);
      setAlertOnVoids(d.telegramAlertOnVoids);
      setAlertOnVipWaive(d.telegramAlertOnVipWaive);
      setDiscountThresholdPct(d.telegramDiscountThresholdPct);
      setVoidThresholdCop(d.telegramVoidThresholdCop);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cargar Telegram");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig, activeBranchId]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setTestResult(null);
    try {
      await api.patch("/telegram/config", {
        scope,
        telegramEnabled,
        telegramBotToken: botToken.includes("••••") ? undefined : botToken.trim() || null,
        telegramChatId: telegramChatId.trim() || null,
        telegramAlertOnShortage: alertOnShortage,
        telegramAlertOnDiscounts: alertOnDiscounts,
        telegramAlertOnVoids: alertOnVoids,
        telegramAlertOnVipWaive: alertOnVipWaive,
        telegramDiscountThresholdPct: Math.min(100, Math.max(0, Math.trunc(discountThresholdPct))),
        telegramVoidThresholdCop: Math.max(0, Math.trunc(voidThresholdCop)),
      });
      await Promise.all([loadConfig(), onAuditRefresh()]);
      toast.success("Configuración de Telegram guardada");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error guardando configuración");
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.post<{ ok: boolean; message: string }>("/telegram/test", {
        scope,
        ...(botToken.trim() && !botToken.includes("••••")
          ? { telegramBotToken: botToken.trim() }
          : {}),
        ...(telegramChatId.trim() ? { telegramChatId: telegramChatId.trim() } : {}),
      });
      setTestResult(res.data);
      if (res.data.ok) {
        toast.success(res.data.message);
      } else {
        toast.error(res.data.message);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Fallo al conectar con Telegram";
      setTestResult({ ok: false, message: msg });
      toast.error(msg);
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return (
      <Card className="p-6 text-sm text-zinc-500">
        Cargando configuración de alertas Telegram...
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Guide & Status Card */}
      <Card className="lg:col-span-5 p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold font-display">
                Bot de Alertas en Vivo ($0)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Notificaciones instantáneas al celular de dueños y socios sin costo de SMS.
              </p>
            </div>
          </div>
          <Badge tone={telegramEnabled && (hasBotToken || botToken) && telegramChatId ? "success" : "neutral"}>
            {telegramEnabled && (hasBotToken || botToken) && telegramChatId ? "Activo" : "Inactivo"}
          </Badge>
        </div>

        <div className="rounded-xl bg-slate-50 dark:bg-zinc-900/90 border border-slate-200 dark:border-zinc-800 p-4 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
            Guía de configuración en 3 pasos
          </div>
          <ol className="space-y-2.5 text-xs text-slate-700 dark:text-zinc-300">
            <li className="flex gap-2.5">
              <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <span>
                Crea un bot en Telegram hablando con <strong>@BotFather</strong> (<code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-zinc-800">/newbot</code>) y pega el Token.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <span>
                Abre tu bot o agrégalo al grupo de socios/administradores y escribe{" "}
                <code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-zinc-800">/start</code>.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 font-bold flex items-center justify-center shrink-0">
                3
              </span>
              <span>
                Pega el <strong>Chat ID</strong> de tu grupo o usuario (ej. con @userinfobot) y pulsa probar conexión.
              </span>
            </li>
          </ol>
        </div>

        <div className="rounded-xl p-3.5 bg-amber-500/10 border border-amber-500/20 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <span>
            El Token se almacena cifrado en base de datos con AES-256-GCM y las alertas nunca bloquean las ventas si Telegram tarda en responder.
          </span>
        </div>
      </Card>

      {/* Form Card */}
      <Card className="lg:col-span-7 p-5">
        <form onSubmit={handleSave} className="space-y-4">
          <ToggleRow
            label="Activar alertas automáticas por Telegram"
            description="Envía alertas antifraude en segundo plano ante novedades críticas"
            checked={telegramEnabled}
            onChange={setTelegramEnabled}
          />

          {isMultiBranch && (
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">
                Alcance de esta configuración
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScope("TENANT")}
                  className={`py-2 px-3 rounded-lg text-xs font-medium border transition ${
                    scope === "TENANT"
                      ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "border-slate-200 dark:border-zinc-700 text-zinc-500"
                  }`}
                >
                  Nivel Empresa (Todas las sedes)
                </button>
                <button
                  type="button"
                  onClick={() => setScope("BRANCH")}
                  className={`py-2 px-3 rounded-lg text-xs font-medium border transition ${
                    scope === "BRANCH"
                      ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "border-slate-200 dark:border-zinc-700 text-zinc-500"
                  }`}
                >
                  Solo sede: {branchName}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Token del Bot (@BotFather)
              </label>
              <div className="relative">
                <input
                  type={showToken ? "text" : "password"}
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  placeholder="123456789:ABCdefGHIjklMNOpqrs..."
                  className="w-full pr-9 pl-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                  aria-label="Mostrar u ocultar token"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                Chat ID o Grupo de Dueños
              </label>
              <input
                value={telegramChatId}
                onChange={(e) => setTelegramChatId(e.target.value)}
                placeholder="-1001234567890 o 987654321"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-1">
              Eventos y umbrales antifraude
            </div>

            <ToggleRow
              label="Faltantes de caja ciega y conteo de botellas"
              description="Alerta al cerrar turno con descuadre negativo en dinero o unidades"
              checked={alertOnShortage}
              onChange={setAlertOnShortage}
            />

            <div className="py-2 border-b border-slate-100 dark:border-zinc-800 space-y-2">
              <ToggleRow
                label="Descuentos altos y cortesías"
                description="Notifica descuentos autorizados con PIN que superen el % configurado"
                checked={alertOnDiscounts}
                onChange={setAlertOnDiscounts}
              />
              {alertOnDiscounts && (
                <div className="flex items-center justify-between gap-3 pl-2 text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    Umbral mínimo de descuento para alertar (%)
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={discountThresholdPct}
                    onChange={(e) => setDiscountThresholdPct(Number(e.target.value) || 0)}
                    className="w-24 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-right tabular-nums"
                  />
                </div>
              )}
            </div>

            <div className="py-2 border-b border-slate-100 dark:border-zinc-800 space-y-2">
              <ToggleRow
                label="Anulaciones de alto valor"
                description="Alerta cuando se anula un ítem igual o superior al monto indicado"
                checked={alertOnVoids}
                onChange={setAlertOnVoids}
              />
              {alertOnVoids && (
                <div className="flex items-center justify-between gap-3 pl-2 text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    Umbral de anulación (COP)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={5000}
                    value={voidThresholdCop}
                    onChange={(e) => setVoidThresholdCop(Number(e.target.value) || 0)}
                    className="w-32 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-right tabular-nums"
                  />
                </div>
              )}
            </div>

            <ToggleRow
              label="Exoneración de consumo mínimo en Palcos VIP"
              description="Notifica cada vez que se perdona una meta VIP con PIN de Dueño"
              checked={alertOnVipWaive}
              onChange={setAlertOnVipWaive}
            />
          </div>

          {testResult && (
            <div
              className={`rounded-xl p-3 border text-xs flex items-center gap-2 ${
                testResult.ok
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                  : "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={handleTest}
              disabled={testing || saving}
              className="sm:flex-1"
            >
              {testing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              Enviar mensaje de prueba a Telegram
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={saving || testing}
              className="sm:flex-1"
            >
              {saving ? "Guardando..." : "Guardar configuración"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
