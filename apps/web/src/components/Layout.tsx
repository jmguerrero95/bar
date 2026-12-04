import * as React from "react";
import { NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useBranch } from "../lib/branch";
import { useSocketContext, useSocketEvent } from "../lib/socket";
import { useTheme } from "../lib/theme";
import api from "../lib/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PLAN_CATALOG, type TenantFeatureKey } from "@app/shared";
import { USER_ROLE_LABELS } from "../lib/labels";
import { cn } from "../lib/utils";
import {
  LayoutDashboard,
  Wine,
  ChefHat,
  Wallet,
  LogOut,
  Package,
  Settings,
  Sun,
  Moon,
  BarChart3,
  Globe2,
  MoreHorizontal,
  MapPin,
  Ticket,
  X,
  Download,
  WifiOff,
  RefreshCw,
  AlertTriangle,
  RotateCcw,
  Trash2,
  KeyRound,
  Contrast,
  CheckCircle2,
  CalendarDays,
  BookmarkCheck,
  Archive,
  BellRing,
} from "lucide-react";
import { toast } from "sonner";
import {
  discardFailedMutation,
  listFailedMutations,
  retryFailedMutation,
  useOfflineStatus,
} from "../lib/offline/offlineSync";
import type { OfflineQueueItem } from "../lib/offline/offlineDb";
import { triggerHaptic } from "../lib/haptics";
import { QuickSwitchModal } from "./QuickSwitchModal";
import { Modal } from "./ui/Modal";
import { Button } from "./ui/Button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  feature?: TenantFeatureKey;
}

const NAV: Record<string, NavItem[]> = {
  OWNER: [
    { label: "Mesas", to: "/", icon: Wine },
    { label: "Reservas", to: "/reservations", icon: BookmarkCheck, feature: "reservations" },
    { label: "Eventos", to: "/events", icon: CalendarDays, feature: "events" },
    { label: "Botellas", to: "/bottle-keep", icon: Archive, feature: "bottleKeep" },
    { label: "Taquilla", to: "/box-office", icon: Ticket, feature: "nightclub" },
    { label: "KDS", to: "/kds", icon: ChefHat, feature: "kds" },
    { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
    { label: "Turno", to: "/shift", icon: Wallet },
    { label: "Reportes", to: "/reports", icon: BarChart3 },
    { label: "Menú", to: "/catalog", icon: Package },
    { label: "Ajustes", to: "/settings", icon: Settings },
  ],
  CASHIER: [
    { label: "Mesas", to: "/", icon: Wine },
    { label: "Reservas", to: "/reservations", icon: BookmarkCheck, feature: "reservations" },
    { label: "Eventos", to: "/events", icon: CalendarDays, feature: "events" },
    { label: "Botellas", to: "/bottle-keep", icon: Archive, feature: "bottleKeep" },
    { label: "Taquilla", to: "/box-office", icon: Ticket, feature: "nightclub" },
    { label: "Turno", to: "/shift", icon: Wallet },
  ],
  WAITER: [
    { label: "Mesas", to: "/", icon: Wine },
    { label: "Reservas", to: "/reservations", icon: BookmarkCheck, feature: "reservations" },
    { label: "Botellas", to: "/bottle-keep", icon: Archive, feature: "bottleKeep" },
  ],
  BARTENDER: [
    { label: "KDS", to: "/kds", icon: ChefHat, feature: "kds" },
    { label: "Botellas", to: "/bottle-keep", icon: Archive, feature: "bottleKeep" },
  ],
};

export default function Layout() {
  const { user, logout, hasFeature } = useAuth();
  const {
    branches,
    activeBranchId,
    setActiveBranchId,
    isMultiBranch,
    canAccessHq,
  } = useBranch();
  const { connected } = useSocketContext();
  const { isOnline, pendingCount, failedCount, syncing, triggerSync } = useOfflineStatus();
  const [failedModalOpen, setFailedModalOpen] = useState(false);
  const [failedItems, setFailedItems] = useState<OfflineQueueItem[]>([]);

  const loadFailedItems = useCallback(async () => {
    setFailedItems(await listFailedMutations());
  }, []);
  const { theme, highContrast, toggle, toggleHighContrast } = useTheme();
  const [quickSwitchOpen, setQuickSwitchOpen] = useState(false);
  const [kdsBanner, setKdsBanner] = useState<{ tableName: string; roundNumber?: number } | null>(null);
  const [tableCalls, setTableCalls] = useState<
    { id: string; tableName: string; kind: string; note?: string | null }[]
  >([]);
  const navigate = useNavigate();
  const location = useLocation();
  const items = useMemo(() => {
    if (!user) return [];
    return (NAV[user.role] ?? []).filter(
      (item) => !item.feature || hasFeature(item.feature),
    );
  }, [user, hasFeature]);
  const kdsEnabled = hasFeature("kds");
  const planShortLabel = user?.tenantPlan
    ? PLAN_CATALOG[user.tenantPlan]?.shortLabel ?? "Esencial"
    : "POS";
  const [occupiedCount, setOccupiedCount] = useState(0);
  const [kdsCount, setKdsCount] = useState(0);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const groupedBranches = useMemo(() => {
    const map = new Map<string, typeof branches>();
    for (const b of branches) {
      const city = b.city || "General";
      if (!map.has(city)) map.set(city, []);
      map.get(city)!.push(b);
    }
    return Array.from(map.entries());
  }, [branches]);

  const fetchCounts = useCallback(async () => {
    const role = user?.role;
    const canTables = role === "OWNER" || role === "CASHIER" || role === "WAITER";
    const canKds = kdsEnabled && (role === "OWNER" || role === "BARTENDER");
    if (canTables) {
      try {
        const t = await api.get("/tables");
        setOccupiedCount(
          t.data.filter((x: { status: string }) => x.status !== "FREE").length,
        );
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
    if (canTables) {
      try {
        const tc = await api.get("/table-calls");
        setTableCalls(
          (tc.data ?? []) as { id: string; tableName: string; kind: string; note?: string | null }[],
        );
      } catch {
        /* ignore */
      }
    }
  }, [user?.role, kdsEnabled]);

  useEffect(() => {
    fetchCounts();
  }, [fetchCounts, activeBranchId]);

  useEffect(() => {
    setMobileMoreOpen(false);
  }, [location.pathname]);

  useSocketEvent("table:updated", () => fetchCounts());
  useSocketEvent("order:updated", () => fetchCounts());
  useSocketEvent("kds:round_created", () => fetchCounts());
  useSocketEvent("kds:item_ready", (payload) => {
    void fetchCounts();
    const p = payload as { tableName?: string; roundNumber?: number; waiterId?: string } | null;
    if (user?.role === "BARTENDER") return;
    if (user?.role === "WAITER" && p?.waiterId && p.waiterId !== user.id) return;
    if (p?.tableName) {
      setKdsBanner({ tableName: p.tableName, roundNumber: p.roundNumber });
    }
  });
  useSocketEvent("reconnect", () => fetchCounts());
  useSocketEvent("table:call_created", (payload) => {
    void fetchCounts();
    if (user?.role === "BARTENDER") return;
    const p = payload as { tableName?: string; label?: string } | null;
    if (p?.tableName) {
      triggerHaptic("kdsReady");
      toast.info(`${p.tableName}: ${p.label ?? "Solicita atención"}`, {
        duration: 6000,
      });
    }
  });
  useSocketEvent("table:call_resolved", () => void fetchCounts());

  async function resolveTableCall(id: string) {
    try {
      await api.patch(`/table-calls/${id}/resolve`, {});
      triggerHaptic("tap");
      setTableCalls((prev) => prev.filter((c) => c.id !== id));
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    if (!kdsBanner) return;
    const t = window.setTimeout(() => setKdsBanner(null), 7000);
    return () => window.clearTimeout(t);
  }, [kdsBanner]);

  function handleLogout() {
    logout();
    navigate("/login");
  }

  function handleBranchChange(branchId: string) {
    if (branchId === "__HQ__") {
      navigate("/hq");
      return;
    }
    setActiveBranchId(branchId);
  }

  const initials = (user?.name ?? "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const useMoreDrawer = items.length > 4 || canAccessHq;
  const mobilePrimaryItems = useMoreDrawer ? items.slice(0, 4) : items;
  const mobileDrawerItems = useMemo(() => {
    const extra = items.slice(4);
    if (canAccessHq) {
      return [...extra, { label: "Vista Nacional (HQ)", to: "/hq", icon: Globe2 }];
    }
    return extra;
  }, [items, canAccessHq]);

  const isDrawerRouteActive = mobileDrawerItems.some(
    (it) => location.pathname === it.to,
  );

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  async function triggerInstall() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex">
      {/* Sidebar desktop */}
      <aside className="no-print hidden lg:flex lg:flex-col w-64 shrink-0 bg-white dark:bg-[#020617] text-slate-900 dark:text-slate-100 h-screen sticky top-0 border-r border-slate-200 dark:border-slate-800">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shadow-sm shrink-0">
              <Wine className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-base tracking-tight truncate">
                {user?.tenantName ?? "Bar POS"}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Plan {planShortLabel} · NightFlow
              </div>
            </div>
          </div>

          {isMultiBranch && (
            <div className="mt-3 space-y-2">
              <label className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <MapPin className="w-3 h-3 text-amber-500" />
                Sede activa
              </label>
              <select
                aria-label="Sede activa"
                value={activeBranchId ?? ""}
                onChange={(e) => handleBranchChange(e.target.value)}
                className="w-full rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 px-2.5 py-2 outline-none focus:border-amber-500"
              >
                {groupedBranches.map(([city, list]) => (
                  <optgroup key={city} label={city}>
                    {list.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}

          <div className="mt-3 flex items-center gap-1.5 text-xs">
            <span
              className={cn(
                "w-2 h-2 rounded-full",
                connected ? "bg-emerald-500 shadow-[0_0_6px] shadow-emerald-500/60" : "bg-red-500",
              )}
            />
            <span className="text-slate-500 dark:text-slate-400">{connected ? "En vivo" : "Reconectando"}</span>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {canAccessHq && (
            <NavLink
              to="/hq"
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition border-l-2 mb-2",
                  isActive
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500 font-semibold"
                    : "text-amber-700 dark:text-amber-300/90 border-transparent bg-amber-500/10 hover:bg-amber-500/15",
                )
              }
            >
              <Globe2 className="w-4 h-4" />
              <span className="flex-1">Vista Nacional (HQ)</span>
            </NavLink>
          )}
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
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500 font-semibold"
                      : "text-slate-600 dark:text-slate-300 border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white",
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
                        : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
                    )}
                  >
                    {badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          {installPrompt && (
            <button
              type="button"
              onClick={triggerInstall}
              className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 hover:opacity-80 font-medium w-full"
            >
              <Download className="w-4 h-4" />
              Instalar aplicación
            </button>
          )}
          <button
            type="button"
            onClick={() => setQuickSwitchOpen(true)}
            className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 hover:opacity-80 font-medium w-full"
          >
            <KeyRound className="w-4 h-4" />
            Cambio rápido PIN
          </button>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={toggle}
              className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              {theme === "dark" ? "Modo día" : "Modo noche"}
            </button>
            <button
              type="button"
              onClick={toggleHighContrast}
              title="Alto contraste discoteca (OLED)"
              className={cn(
                "px-2 py-1 rounded-md text-[11px] font-medium border flex items-center gap-1 transition",
                highContrast && theme === "dark"
                  ? "border-amber-500 bg-amber-500/20 text-amber-400"
                  : "border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-slate-400",
              )}
            >
              <Contrast className="w-3.5 h-3.5" />
              OLED
            </button>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center text-xs font-bold shrink-0">
              {initials}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{user?.name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{USER_ROLE_LABELS[user?.role ?? ""] ?? user?.role}</div>
            </div>
            <button
              onClick={handleLogout}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Cerrar sesión"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile header */}
      <div className="no-print lg:hidden fixed top-0 inset-x-0 z-30 bg-white/95 dark:bg-[#020617]/95 backdrop-blur text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1 flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shrink-0">
            <Wine className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold leading-tight text-sm truncate">
              {user?.tenantName ?? "Bar POS"}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate leading-tight">
              {user?.name} · {USER_ROLE_LABELS[user?.role ?? ""] ?? user?.role}
            </div>
          </div>
        </div>
        {isMultiBranch && (
          <select
            aria-label="Sede activa móvil"
            value={activeBranchId ?? ""}
            onChange={(e) => handleBranchChange(e.target.value)}
            className="max-w-[140px] rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 px-2 py-1.5 outline-none"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        <div className="flex items-center gap-1 shrink-0">
          <span
            className={cn(
              "w-2 h-2 rounded-full mr-1",
              connected ? "bg-emerald-500" : "bg-red-500",
            )}
            title={connected ? "En vivo" : "Reconectando"}
          />
          <button
            type="button"
            onClick={() => setQuickSwitchOpen(true)}
            className="p-2 min-h-12 min-w-12 flex items-center justify-center rounded-lg text-amber-600 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            aria-label="Cambio rápido por PIN"
          >
            <KeyRound className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggleHighContrast}
            className={cn(
              "p-2 min-h-12 min-w-12 flex items-center justify-center rounded-lg transition",
              highContrast && theme === "dark"
                ? "text-amber-400 bg-amber-500/15"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800",
            )}
            aria-label="Alto contraste nocturno OLED"
          >
            <Contrast className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggle}
            className="p-2 min-h-12 min-w-12 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            aria-label={theme === "dark" ? "Cambiar a modo día" : "Cambiar a modo noche"}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="p-2 min-h-12 min-w-12 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            aria-label="Cerrar sesión"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      <main className="flex-1 min-w-0 p-4 lg:p-6 pt-16 lg:pt-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-6">
        {tableCalls.length > 0 && (
          <div className="no-print mb-3 space-y-2">
            {tableCalls.slice(0, 3).map((tc) => {
              const kindText =
                tc.kind === "BILL"
                  ? "Pide la cuenta"
                  : tc.kind === "ICE_GLASSES"
                    ? "Pide hielo / vasos"
                    : "Llama al mesero";
              return (
                <div
                  key={tc.id}
                  role="alert"
                  className="rounded-xl px-4 py-2.5 bg-amber-500 text-slate-950 font-bold flex items-center justify-between gap-3 shadow-md"
                >
                  <div className="flex items-center gap-2 text-xs sm:text-sm">
                    <BellRing className="w-4 h-4 shrink-0 animate-bounce" />
                    <span>
                      {tc.tableName} · {kindText}
                      {tc.note ? ` (${tc.note})` : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void resolveTableCall(tc.id)}
                    className="px-3 py-1.5 rounded-lg bg-slate-950 text-amber-400 text-xs font-semibold shrink-0"
                  >
                    Atendido
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {kdsBanner && (
          <div
            role="alert"
            className="no-print mb-4 rounded-xl px-4 py-3 bg-emerald-500 text-slate-950 font-bold flex items-center justify-between gap-3 shadow-lg animate-pulse"
          >
            <div className="flex items-center gap-2 text-sm sm:text-base">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>
                ¡RONDA {kdsBanner.roundNumber ?? ""} LISTA EN BARRA · {kdsBanner.tableName}!
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic("tap");
                setKdsBanner(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-950 text-emerald-400 text-xs font-semibold shrink-0"
            >
              Recogido
            </button>
          </div>
        )}
        {(!isOnline || pendingCount > 0 || failedCount > 0) && (
          <div
            role="status"
            className={`no-print mb-4 rounded-xl px-4 py-2.5 border flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-medium ${
              failedCount > 0
                ? "bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300"
                : !isOnline
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300"
                  : "bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300"
            }`}
          >
            <div className="flex items-center gap-2">
              {failedCount > 0 ? (
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
              ) : !isOnline ? (
                <WifiOff className="w-4 h-4 shrink-0 text-amber-500" />
              ) : (
                <RefreshCw className={`w-4 h-4 shrink-0 ${syncing ? "animate-spin" : ""}`} />
              )}
              <span>
                {!isOnline
                  ? `⚠️ Modo local sin internet · Comandando en memoria local (${pendingCount} ${
                      pendingCount === 1 ? "pendiente" : "pendientes"
                    })`
                  : pendingCount > 0
                    ? `Sincronizando ${pendingCount} ${
                        pendingCount === 1 ? "operación pendiente" : "operaciones pendientes"
                      }...`
                    : `${failedCount} ${
                        failedCount === 1
                          ? "operación fallida requiere revisión"
                          : "operaciones fallidas requieren revisión"
                      }`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {failedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    void loadFailedItems();
                    setFailedModalOpen(true);
                  }}
                  className="px-3 py-1.5 min-h-9 rounded-lg bg-rose-600 text-white font-semibold text-xs hover:bg-rose-500"
                >
                  Ver fallidas ({failedCount})
                </button>
              )}
              {isOnline && pendingCount > 0 && (
                <button
                  type="button"
                  onClick={() => void triggerSync()}
                  disabled={syncing}
                  className="px-3 py-1.5 min-h-9 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 disabled:opacity-60"
                >
                  {syncing ? "Subiendo..." : "Sincronizar ahora"}
                </button>
              )}
            </div>
          </div>
        )}
        <Outlet key={activeBranchId ?? "default"} />
      </main>

      <Modal
        open={failedModalOpen}
        onClose={() => setFailedModalOpen(false)}
        title="Operaciones offline con error"
        className="max-w-lg"
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Estas operaciones no pudieron sincronizarse automáticamente (por ejemplo, una mesa ya ocupada o turno cerrado). Puedes reintentar o descartar cada elemento.
          </p>
          {failedItems.length === 0 ? (
            <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              No quedan operaciones fallidas en este dispositivo.
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {failedItems.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.action}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(item.timestamp).toLocaleTimeString("es-CO", {
                        timeZone: "America/Bogota",
                      })}
                    </span>
                  </div>
                  {item.lastError && (
                    <div className="text-xs text-rose-600 dark:text-rose-400">
                      {item.lastError}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      onClick={async () => {
                        await retryFailedMutation(item.id);
                        await loadFailedItems();
                        if (isOnline) {
                          void triggerSync();
                        }
                      }}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reintentar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-rose-500"
                      onClick={async () => {
                        await discardFailedMutation(item.id);
                        await loadFailedItems();
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Descartar
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end pt-1">
            <Button variant="secondary" onClick={() => setFailedModalOpen(false)}>
              Cerrar
            </Button>
          </div>
        </div>
      </Modal>

      {/* Mobile More Drawer */}
      {mobileMoreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-white dark:bg-[#020617] border-t border-slate-200 dark:border-slate-800 rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-2 text-slate-900 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <span className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                Más opciones
              </span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Cerrar menú"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              {mobileDrawerItems.map((it) => (
                <NavLink
                  key={it.to}
                  to={it.to}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2.5 px-3 py-3 rounded-xl text-sm border transition min-h-12",
                      isActive
                        ? "bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-400 font-semibold"
                        : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800",
                    )
                  }
                >
                  <it.icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{it.label}</span>
                </NavLink>
              ))}
              {installPrompt && (
                <button
                  type="button"
                  onClick={triggerInstall}
                  className="col-span-2 flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-sm border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 font-semibold min-h-12"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Instalar aplicación en este dispositivo</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile bottom nav */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#020617]/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]">
        <div className="max-w-xl mx-auto w-full flex items-stretch justify-around">
        {mobilePrimaryItems.map((it) => {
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
                  isActive ? "text-amber-600 dark:text-amber-400" : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white",
                )
              }
            >
              <div className="relative">
                <it.icon className="w-5 h-5" />
                {badge !== null && (
                  <span
                    className={cn(
                      "absolute -top-1.5 -right-2 text-[9px] font-bold rounded-full min-w-[15px] h-[15px] px-1 flex items-center justify-center leading-none",
                      kdsHot ? "bg-amber-500 text-slate-950" : "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100",
                    )}
                  >
                    {badge > 99 ? "99+" : badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-medium truncate max-w-full">{it.label}</span>
            </NavLink>
          );
        })}
        {useMoreDrawer && (
          <button
            type="button"
            onClick={() => setMobileMoreOpen((v) => !v)}
            className={cn(
              "flex-1 min-w-0 relative flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg transition",
              mobileMoreOpen || isDrawerRouteActive
                ? "text-amber-600 dark:text-amber-400"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white",
            )}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span className="text-[10px] font-medium">Más</span>
          </button>
        )}
        </div>
      </nav>
      <QuickSwitchModal
        open={quickSwitchOpen}
        onClose={() => setQuickSwitchOpen(false)}
        onSwitched={(nextUser) => {
          if (nextUser.role === "BARTENDER") navigate("/kds");
          else if (location.pathname === "/kds" && nextUser.role === "WAITER") navigate("/");
        }}
      />
    </div>
  );
}
