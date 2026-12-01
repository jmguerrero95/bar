import * as React from "react";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useSocketContext } from "../lib/socket";
import { USER_ROLE_LABELS } from "../lib/labels";
import { cn } from "../lib/utils";
import {
  LayoutDashboard,
  UtensilsCrossed,
  ChefHat,
  Wallet,
  LogOut,
} from "lucide-react";

const NAV: Record<string, { label: string; to: string; icon: React.ComponentType<{ className?: string }> }[]> = {
  OWNER: [
    { label: "Mesas", to: "/", icon: UtensilsCrossed },
    { label: "KDS", to: "/kds", icon: ChefHat },
    { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
    { label: "Turno", to: "/shift", icon: Wallet },
  ],
  CASHIER: [
    { label: "Mesas", to: "/", icon: UtensilsCrossed },
    { label: "Turno", to: "/shift", icon: Wallet },
  ],
  WAITER: [{ label: "Mesas", to: "/", icon: UtensilsCrossed }],
  BARTENDER: [{ label: "KDS", to: "/kds", icon: ChefHat }],
};

export default function Layout() {
  const { user, logout } = useAuth();
  const { connected } = useSocketContext();
  const navigate = useNavigate();
  const items = user ? NAV[user.role] ?? [] : [];

  function handleLogout() {
    logout();
    navigate("/login");
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="hidden md:flex items-center justify-between px-6 py-3 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur sticky top-0 z-30">
        <div className="flex items-center gap-6">
          <span className="font-bold tracking-tight">Bar Tomadero</span>
          <nav className="flex gap-1">
            {items.map((it) => (
              <Link
                key={it.to}
                to={it.to}
                className="px-3 py-1.5 rounded-lg text-sm text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 transition"
              >
                {it.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <div className="flex items-center gap-1.5 text-xs">
            <span
              className={cn(
                "w-2 h-2 rounded-full",
                connected ? "bg-emerald-400 shadow-[0_0_6px] shadow-emerald-400/60" : "bg-red-500",
              )}
            />
            <span className="text-zinc-400">{connected ? "En vivo" : "Sin conexión"}</span>
          </div>
          <span className="px-2 py-1 rounded-md bg-zinc-800 border border-zinc-700 text-xs">
            {user?.name} · {USER_ROLE_LABELS[user?.role ?? ""] ?? user?.role}
          </span>
          <button
            onClick={handleLogout}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="pb-20 md:pb-6 px-4 md:px-6 py-4 max-w-7xl mx-auto">
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-zinc-950/95 backdrop-blur border-t border-zinc-800/80 flex justify-around py-2">
        {items.map((it) => (
          <Link
            key={it.to}
            to={it.to}
            className="flex flex-col items-center gap-0.5 px-3 py-1 text-zinc-400 hover:text-zinc-100"
          >
            <it.icon className="w-5 h-5" />
            <span className="text-[10px]">{it.label}</span>
          </Link>
        ))}
        <button
          onClick={handleLogout}
          className="flex flex-col items-center gap-0.5 px-3 py-1 text-zinc-400 hover:text-zinc-100"
        >
          <LogOut className="w-5 h-5" />
          <span className="text-[10px]">Salir</span>
        </button>
      </nav>
    </div>
  );
}