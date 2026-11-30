import { Link, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useSocket } from "../hooks/useSocket";

const NAV: Record<string, { label: string; to: string }[]> = {
  OWNER: [
    { label: "Mesas", to: "/" },
    { label: "KDS", to: "/kds" },
    { label: "Dashboard", to: "/dashboard" },
    { label: "Turno", to: "/shift" },
  ],
  CASHIER: [
    { label: "Mesas", to: "/" },
    { label: "Turno", to: "/shift" },
  ],
  WAITER: [{ label: "Mesas", to: "/" }],
  BARTENDER: [{ label: "KDS", to: "/kds" }],
};

export default function Layout() {
  const { user, token, logout } = useAuth();
  const navigate = useNavigate();
  const items = user ? NAV[user.role] ?? [] : [];
  useSocket(token, () => {
    // state re-fetch on reconnect handled by pages
  });

  function handleLogout() {
    logout();
    navigate("/login");
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <div className="flex items-center gap-4">
          <span className="font-bold">Bar Tomadero</span>
          <nav className="flex gap-2">
            {items.map((it) => (
              <Link
                key={it.to}
                to={it.to}
                className="px-3 py-1 rounded hover:bg-slate-800 text-sm"
              >
                {it.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span>
            {user?.name} ({user?.role})
          </span>
          <button
            onClick={handleLogout}
            className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700"
          >
            Salir
          </button>
        </div>
      </header>
      <main className="p-4">
        <Outlet />
      </main>
    </div>
  );
}