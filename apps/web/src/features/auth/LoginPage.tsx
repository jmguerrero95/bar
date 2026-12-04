import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Store,
  User,
  Lock,
  Eye,
  EyeOff,
  Wine,
  Zap,
  ShieldCheck,
  Smartphone,
  Sun,
  Moon,
} from "lucide-react";
import { useAuth } from "../../lib/auth";
import { useTheme } from "../../lib/theme";
import api from "../../lib/api";
import { LoginSchema } from "@app/shared";
import { Button } from "../../components/ui/Button";

const DEMO_USERS = [
  { label: "Dueño", username: "admin" },
  { label: "Cajero", username: "caja1" },
  { label: "Mesero", username: "mesero1" },
  { label: "Barra / Cocina", username: "barra1" },
];

const RESERVED_SUBDOMAINS = new Set(["www", "app", "admin", "api"]);

function detectTenantSlugFromHost(): string | null {
  if (typeof window === "undefined") return null;
  const host = window.location.hostname.toLowerCase();
  if (!host || host === "localhost") return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  if (host.endsWith(".ts.net")) return null;
  const parts = host.split(".");
  if (parts.length < 3) return null;
  const sub = parts[0];
  if (!sub || RESERVED_SUBDOMAINS.has(sub)) return null;
  return sub;
}

export default function LoginPage() {
  const { login } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const detectedSlug = useMemo(() => detectTenantSlugFromHost(), []);
  const [tenantSlug, setTenantSlug] = useState(detectedSlug ?? "la-33");
  const [editingSlug, setEditingSlug] = useState(!detectedSlug);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = LoginSchema.safeParse({ tenantSlug, username, password });
    if (!parsed.success) {
      setError("Revisa los campos");
      return;
    }
    setLoading(true);
    try {
      const res = await api.post("/auth/login", parsed.data);
      login(res.data.accessToken, res.data.user);
      const role: string | undefined = res.data?.user?.role;
      navigate(role === "BARTENDER" ? "/kds" : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al iniciar sesión");
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(u: string) {
    setUsername(u);
    setPassword("123456");
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-12">
      {/* Left panel */}
      <div className="hidden lg:flex lg:col-span-5 relative bg-slate-950 text-white p-10 flex-col justify-between overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(245,158,11,0.15),transparent_50%)]" />
        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-500/20">
              <Wine className="w-6 h-6" />
            </div>
            <div>
              <div className="font-display font-bold text-xl tracking-tight">NightFlow POS</div>
              <div className="text-xs text-slate-400">Bares, Discotecas VIP y Franquicias</div>
            </div>
          </div>
        </div>
        <div className="relative space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <div className="font-semibold">Comandas en tiempo real</div>
              <div className="text-sm text-slate-400">Mesas, rondas y KDS sincronizados al instante.</div>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <div className="font-semibold">Control antifraude de caja</div>
              <div className="text-sm text-slate-400">Cierre ciego, anulaciones auditadas con PIN.</div>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <div className="font-semibold">Operación 100% móvil</div>
              <div className="text-sm text-slate-400">Diseñado para celulares y tablets en la barra.</div>
            </div>
          </div>
        </div>
        <div className="relative text-xs text-slate-500">Plataforma POS Nocturna · v3.1</div>
      </div>

      {/* Right panel */}
      <div className="relative lg:col-span-7 flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] px-4 py-10 min-h-screen">
        <button
          type="button"
          onClick={toggle}
          className="absolute top-4 right-4 p-2.5 min-h-10 min-w-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition shadow-sm flex items-center justify-center"
          aria-label={theme === "dark" ? "Cambiar a modo día" : "Cambiar a modo noche"}
          title={theme === "dark" ? "Modo día" : "Modo noche"}
        >
          {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
        <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-lg p-8 space-y-5">
          <div className="text-center">
            <div className="lg:hidden inline-flex items-center justify-center w-12 h-12 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 mb-3 shadow-md">
              <Wine className="w-6 h-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight font-display">Ingresar al sistema</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Control de mesas, palcos VIP, taquilla y caja</p>
          </div>
          {error && (
            <div className="text-sm text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
              {error}
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            {detectedSlug && !editingSlug ? (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300 font-medium">
                  <Store className="w-3.5 h-3.5" />
                  Local detectado: <strong>{tenantSlug}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setEditingSlug(true)}
                  className="text-amber-600 dark:text-amber-400 underline hover:no-underline"
                >
                  Cambiar
                </button>
              </div>
            ) : (
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Código del establecimiento</label>
                <div className="relative">
                  <Store className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                  <input
                    className="w-full pl-10 pr-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 focus:ring-2 focus:ring-amber-500/30 outline-none text-sm"
                    value={tenantSlug}
                    onChange={(e) => setTenantSlug(e.target.value)}
                  />
                </div>
              </div>
            )}
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Usuario</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <input
                  className="w-full pl-10 pr-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 focus:ring-2 focus:ring-amber-500/30 outline-none text-sm"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1.5">Contraseña</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <input
                  type={showPass ? "text" : "password"}
                  className="w-full pl-10 pr-10 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 focus:ring-2 focus:ring-amber-500/30 outline-none text-sm"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" disabled={loading} className="w-full" size="lg">
              {loading ? "Ingresando..." : "Ingresar al sistema"}
            </Button>
          </form>
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mb-2">Acceso rápido demo</div>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
              {DEMO_USERS.map((d) => (
                <button
                  key={d.username}
                  onClick={() => fillDemo(d.username)}
                  className="px-3 py-2 sm:py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 transition text-center"
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
