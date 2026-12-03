import * as React from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useSocketContext, useSocketEvent } from "../lib/socket";
import { useTheme } from "../lib/theme";
import api from "../lib/api";
import { useEffect, useState } from "react";
import { USER_ROLE_LABELS } from "../lib/labels";
import { cn } from "../lib/utils";
import {
  LayoutDashboard,
  UtensilsCrossed,
  ChefHat,
  Wallet,
  LogOut,
  Package,
  Settings,
  Sun,
  Moon,
} from "lucide-react";

const NAV: Record<string, { label: string; to: string; icon: React.ComponentType<{ className?: string }> }[]> = {
  OWNER: [
    { label: "Mesas", to: "/", icon: UtensilsCrossed },
    { label: "KDS", to: "/kds", icon: ChefHat },
    { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
    { label: "Menú", to: "/catalog", icon: Package },
    { label: "Turno", to: "/shift", icon: Wallet },
    { label: "Ajustes", to: "/settings", icon: Settings },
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
  const [occupiedCount, setOccupiedCount] = useState(0);
  const [kdsCount, setKdsCount] = useState(0);

  async function fetchCounts() {
    const role = user?.role;
    const canTables = role === "OWNER" || role === "CASHIER" || role === "WAITER";
    const canKds = role === "OWNER" || role === "BARTENDER";
    if (canTables) {
      try {
        const t = await api.get("/tables");
        setOccupiedCount(t.data.filter((x: { status: string }) => x.status !== "FREE").length);
      } catch {
        /* ignore */
      }
    }
    if (canKds) {
      try {
        const k = await api.get("/kds/queue");
        const pending = (k.data as { items: { status: string }[] }[]).reduce(
          (s, g) => s + g.items.filter((i) => i.status === "PENDING").length,
          0,
        );
        setKdsCount(pending);
      } catch {
        /* ignore */
      }
    }
  }

  useEffect(() => {
    fetchCounts();
  }, []);

  useSocketEvent("table:updated", () => fetchCounts());
  useSocketEvent("order:updated", () => fetchCounts());
  useSocketEvent("kds:round_created", () => fetchCounts());
  useSocketEvent("kds:item_ready", () => fetchCounts());
  useSocketEvent("reconnect", () => fetchCounts());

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
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center">
              <UtensilsCrossed className="w-5 h-5" />
            </div>
            <div className="font-display font-bold text-lg tracking-tight">Bar Tomadero</div>
          </div>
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
          {items.map((it) => {
            const badge =
              it.label === "Mesas" && occupiedCount > 0
                ? occupiedCount
                : it.label === "KDS" && kdsCount > 0
                  ? kdsCount
                  : null;
            const kdsHot = it.label === "KDS";
            return (
              <NavLink
                key={it.to}
                to={it.to}
                end={it.to === "/"}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition border-l-2",
                    isActive
                      ? "bg-amber-500/15 text-amber-400 border-amber-400 font-semibold"
                      : "text-slate-300 border-transparent hover:bg-slate-800/60 hover:text-white",
                  )
                }
              >
                <it.icon className="w-4 h-4" />
                <span className="flex-1">{it.label}</span>
                {badge !== null && (
                  <span
                    className={cn(
                      "text-[10px] font-bold rounded-full px-1.5 py-0.5 min-w-[18px] text-center",
                      kdsHot
                        ? "bg-amber-500 text-slate-950"
                        : "bg-slate-700 text-slate-200",
                    )}
                  >
                    {badge}
                  </span>
                )}
              </NavLink>
            );
          })}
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
      <div className="lg:hidden fixed top-0 inset-x-0 z-30 bg-slate-950 text-slate-100 border-b border-slate-800 px-4 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-display font-bold leading-tight text-sm">Bar Tomadero</div>
          {user?.tenantName && (
            <div className="text-[11px] text-slate-400 truncate leading-tight">
              {user.tenantName}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span
            className={cn(
              "w-2 h-2 rounded-full mr-1",
              connected ? "bg-emerald-400" : "bg-red-500",
            )}
            title={connected ? "En vivo" : "Reconectando"}
          />
          <button
            type="button"
            onClick={toggle}
            className="p-2 min-h-10 min-w-10 flex items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 transition"
            aria-label={theme === "dark" ? "Cambiar a modo día" : "Cambiar a modo noche"}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="p-2 min-h-10 min-w-10 flex items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 transition"
            aria-label="Cerrar sesión"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      <main className="flex-1 min-w-0 p-4 lg:p-6 pt-16 lg:pt-6 pb-24 lg:pb-6">
        <Outlet />
      </main>

      {/* Mobile bottom nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 backdrop-blur border-t border-slate-800 flex items-stretch justify-around px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]">
        {items.map((it) => {
          const badge =
            it.label === "Mesas" && occupiedCount > 0
              ? occupiedCount
              : it.label === "KDS" && kdsCount > 0
                ? kdsCount
                : null;
          const kdsHot = it.label === "KDS";
          return (
            <NavLink
              key={it.to}
              to={it.to}
              end={it.to === "/"}
              className={({ isActive }) =>
                cn(
                  "flex-1 min-w-0 relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg transition",
                  isActive ? "text-amber-400" : "text-slate-400 hover:text-white",
                )
              }
            >
              <div className="relative">
                <it.icon className="w-5 h-5" />
                {badge !== null && (
                  <span
                    className={cn(
                      "absolute -top-1.5 -right-2.5 text-[9px] font-bold rounded-full px-1 min-w-[16px] h-4 flex items-center justify-center leading-none tabular-nums",
                      kdsHot
                        ? "bg-amber-500 text-slate-950"
                        : "bg-slate-700 text-slate-100",
                    )}
                  >
                    {badge > 99 ? "99+" : badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] truncate max-w-full leading-tight">
                {it.label}
              </span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}