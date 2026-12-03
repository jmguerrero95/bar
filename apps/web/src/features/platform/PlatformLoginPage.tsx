import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, EyeOff, Lock, ShieldCheck, User } from "lucide-react";
import platformApi, {
  PLATFORM_TOKEN_KEY,
  setPlatformSession,
} from "../../lib/platformApi";
import type { PlatformUser } from "../../lib/platformApi";
import { Button } from "../../components/ui/Button";

export default function PlatformLoginPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(PLATFORM_TOKEN_KEY)) {
      navigate("/admin", { replace: true });
    }
  }, [navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError("Ingresa tu usuario y contraseña");
      return;
    }
    setLoading(true);
    try {
      const res = await platformApi.post("/login", {
        username: username.trim(),
        password,
      });
      const data = res.data as { accessToken: string; user: PlatformUser };
      setPlatformSession(data.accessToken, data.user);
      navigate("/admin", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al iniciar sesión");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight font-display">
              Consola de Plataforma
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Acceso exclusivo para Super-Administradores
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-[#0B1120] border border-slate-800 rounded-2xl shadow-xl p-6 space-y-4"
        >
          {error && (
            <div className="text-sm text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
              {error}
            </div>
          )}
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Usuario de plataforma
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <input
                className="w-full pl-10 pr-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 focus:ring-2 focus:ring-amber-500/30 outline-none text-sm"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <input
                type={showPass ? "text" : "password"}
                className="w-full pl-10 pr-10 py-2.5 rounded-lg bg-slate-900 border border-slate-700 focus:ring-2 focus:ring-amber-500/30 outline-none text-sm"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                aria-label={showPass ? "Ocultar contraseña" : "Mostrar contraseña"}
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <Button type="submit" disabled={loading} className="w-full" size="lg">
            {loading ? "Verificando..." : "Ingresar a la consola"}
          </Button>
        </form>

        <div className="text-center text-xs text-slate-500">
          Si no tienes acceso, contacta al administrador técnico del sistema.
        </div>
      </div>
    </div>
  );
}
