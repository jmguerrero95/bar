import * as React from "react";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useSocketContext } from "../lib/socket";
import { useTheme } from "../lib/theme";
import { USER_ROLE_LABELS } from "../lib/labels";
import { cn } from "../lib/utils";
import {
  LayoutDashboard,
  UtensilsCrossed,
  ChefHat,
  Wallet,
  LogOut,
  Sun,
  Moon,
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
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const items = user ? NAV[user.role] ?? [] : [];

  function handleLogout() {
    logout();
    navigate("/login");
  }

  const initials = (user?.name ?? "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex">
      {/* Sidebar desktop */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-slate-950 text-slate-100 h-screen sticky top-0 border-r border-slate-800">
        <div className="p-5 border-b border-slate-800">
          <div className="font-display font-bold text-lg tracking-tight">Bar Tomadero</div>
          <div className="text-xs text-slate-400 mt-0.5">{user?.tenantName}</div>
          <div className="mt-3 flex items-center gap-1.5 text-xs">
            <span
              className={cn(
                "w-2 h-2 rounded-full",
                connected ? "bg-emerald-400 shadow-[0_0_6px] shadow-emerald-400/60" : "bg-red-500",
              )}
            />
            <span className="text-slate-400">{connected ? "En vivo" : "Reconectando"}</span>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {items.map((it) => (
            <Link
              key={it.to}
              to={it.to}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-slate-300 hover:bg-slate-800/60 hover:text-white transition"
            >
              <it.icon className="w-4 h-4" />
              <span>{it.label}</span>
            </Link>
          ))}
        </nav>
        <div className="p-4 border-t border-slate-800 space-y-3">
          <button
            onClick={toggle}
            className="flex items-center gap-2 text-xs text-slate-400 hover:text-slate-200 w-full"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {theme === "dark" ? "Modo día" : "Modo noche"}
          </button>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs font-bold">
              {initials}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{user?.name}</div>
              <div className="text-xs text-slate-400">{USER_ROLE_LABELS[user?.role ?? ""] ?? user?.role}</div>
            </div>
            <button
              onClick={handleLogout}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile header */}
      <div className="lg:hidden fixed top-0 inset-x-0 z-30 bg-slate-950 text-slate-100 border-b border-slate-800 px-4 py-2.5 flex items-center justify-between">
        <div className="font-display font-bold">Bar Tomadero</div>
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "w-2 h-2 rounded-full",
              connected ? "bg-emerald-400" : "bg-red-500",
            )}
          />
          <button onClick={toggle} className="p-2 text-slate-300">
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button onClick={handleLogout} className="p-2 text-slate-300">
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      <main className="flex-1 min-w-0 p-4 lg:p-6 pt-16 lg:pt-6 pb-20 lg:pb-6">
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 backdrop-blur border-t border-slate-800 flex justify-around py-2">
        {items.map((it) => (
          <Link
            key={it.to}
            to={it.to}
            className="flex flex-col items-center gap-0.5 px-3 py-1 text-slate-400 hover:text-white"
          >
            <it.icon className="w-5 h-5" />
            <span className="text-[10px]">{it.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}