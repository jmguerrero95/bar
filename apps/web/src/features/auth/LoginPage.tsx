import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import api from "../../lib/api";
import { LoginSchema } from "@app/shared";

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [tenantSlug, setTenantSlug] = useState("la-33");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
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
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al iniciar sesión");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 bg-slate-900 p-6 rounded-xl shadow"
      >
        <h1 className="text-2xl font-bold text-center">Bar Tomadero</h1>
        <p className="text-center text-slate-400 text-sm">Iniciar sesión</p>
        {error && <div className="text-red-400 text-sm">{error}</div>}
        <div>
          <label className="block text-sm mb-1">Tenant</label>
          <input
            className="w-full px-3 py-2 rounded bg-slate-800 border border-slate-700"
            value={tenantSlug}
            onChange={(e) => setTenantSlug(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-sm mb-1">Usuario</label>
          <input
            className="w-full px-3 py-2 rounded bg-slate-800 border border-slate-700"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
          />
        </div>
        <div>
          <label className="block text-sm mb-1">Contraseña</label>
          <input
            type="password"
            className="w-full px-3 py-2 rounded bg-slate-800 border border-slate-700"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-semibold"
        >
          {loading ? "Ingresando..." : "Ingresar"}
        </button>
      </form>
    </div>
  );
}