import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  resolveTenantFeatures,
  type PlanType,
  type TenantFeatureKey,
  type TenantFeatures,
  type TenantStatus,
} from "@app/shared";
import api, { setApiBranchId } from "./api";
import { clearAllOfflineData } from "./offline/offlineDb";

export interface UserBranchSummary {
  id: string;
  name: string;
  code: string;
  city: string;
  isActive: boolean;
}

export interface UserZoneSummary {
  id: string;
  name: string;
  branchId: string;
  floorNumber: number;
}

export interface TenantLimits {
  maxBranches: number;
  maxDevices: number;
  maxStations: number;
}

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: string;
  allBranches: boolean;
  allZones?: boolean;
  hasQuickPin?: boolean;
  tenantId: string;
  tenantName: string;
  tenantSlug?: string;
  tenantPlan: PlanType;
  tenantStatus: TenantStatus;
  subscriptionEndsAt: string | null;
  tenantLimits: TenantLimits;
  tenantFeatures: TenantFeatures;
  branches: UserBranchSummary[];
  zones?: UserZoneSummary[];
  defaultBranchId: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  login: (token: string, user: AuthUser) => void;
  applySession: (token: string, user: AuthUser) => void;
  logout: () => void;
  refreshMe: () => Promise<void>;
  hasFeature: (key: TenantFeatureKey) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function normalizeUser(raw: Partial<AuthUser>): AuthUser {
  const plan: PlanType =
    raw.tenantPlan === "MEDIUM" || raw.tenantPlan === "LARGE" ? raw.tenantPlan : "SMALL";
  const status: TenantStatus =
    raw.tenantStatus === "TRIAL" || raw.tenantStatus === "SUSPENDED"
      ? raw.tenantStatus
      : "ACTIVE";
  const branches = Array.isArray(raw.branches) ? raw.branches : [];
  const limits: TenantLimits = {
    maxBranches: raw.tenantLimits?.maxBranches ?? Math.max(1, branches.length),
    maxDevices: raw.tenantLimits?.maxDevices ?? (plan === "LARGE" ? 30 : plan === "MEDIUM" ? 10 : 4),
    maxStations: raw.tenantLimits?.maxStations ?? (plan === "LARGE" ? 8 : plan === "MEDIUM" ? 3 : 1),
  };

  const tenantFeatures = resolveTenantFeatures(
    plan,
    (raw.tenantFeatures as Record<string, unknown> | undefined) ?? null,
    { maxBranches: limits.maxBranches },
  );

  return {
    id: raw.id ?? "",
    name: raw.name ?? "",
    username: raw.username ?? "",
    role: raw.role ?? "WAITER",
    allBranches: Boolean(raw.allBranches),
    allZones: raw.allZones ?? true,
    hasQuickPin: Boolean(raw.hasQuickPin),
    tenantId: raw.tenantId ?? "",
    tenantName: raw.tenantName ?? "",
    tenantSlug: raw.tenantSlug ?? undefined,
    tenantPlan: plan,
    tenantStatus: status,
    subscriptionEndsAt: raw.subscriptionEndsAt ?? null,
    tenantLimits: limits,
    tenantFeatures,
    branches,
    zones: Array.isArray(raw.zones) ? raw.zones : [],
    defaultBranchId: raw.defaultBranchId ?? null,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("token"));
  const [user, setUser] = useState<AuthUser | null>(() => {
    const raw = localStorage.getItem("user");
    if (!raw) return null;
    try {
      return normalizeUser(JSON.parse(raw) as Partial<AuthUser>);
    } catch {
      localStorage.removeItem("user");
      return null;
    }
  });

  useEffect(() => {
    if (token) localStorage.setItem("token", token);
    else localStorage.removeItem("token");
  }, [token]);

  useEffect(() => {
    if (user) localStorage.setItem("user", JSON.stringify(user));
    else localStorage.removeItem("user");
  }, [user]);

  const login = useCallback((t: string, u: AuthUser) => {
    const normalized = normalizeUser(u);
    try {
      const prevRaw = localStorage.getItem("user");
      if (prevRaw) {
        const prev = JSON.parse(prevRaw) as { id?: string; tenantId?: string };
        if (prev.tenantId !== normalized.tenantId || prev.id !== normalized.id) {
          void clearAllOfflineData();
        }
      }
    } catch {
      void clearAllOfflineData();
    }
    const saved = localStorage.getItem(`activeBranchId:${normalized.tenantId}`);
    const validSaved = normalized.branches.some((b) => b.id === saved) ? saved : null;
    const initialBranchId =
      validSaved ?? normalized.defaultBranchId ?? normalized.branches[0]?.id ?? null;
    setApiBranchId(initialBranchId);
    setToken(t);
    setUser(normalized);
  }, []);

  const applySession = useCallback((t: string, u: AuthUser) => {
    const normalized = normalizeUser(u);
    setToken(t);
    setUser(normalized);
  }, []);

  const logout = useCallback(() => {
    void clearAllOfflineData();
    setApiBranchId(null);
    setToken(null);
    setUser(null);
  }, []);

  // Any 401/403 handled by the api client forces a real logout.
  useEffect(() => {
    const handleExpired = () => logout();
    window.addEventListener("auth:expired", handleExpired);
    return () => window.removeEventListener("auth:expired", handleExpired);
  }, [logout]);

  const refreshMe = useCallback(async () => {
    if (!localStorage.getItem("token")) return;
    const res = await api.get("/auth/me");
    setUser(normalizeUser(res.data as Partial<AuthUser>));
  }, []);

  // Re-sync the stored user (role, plan, features, branches) with the server on startup.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .get("/auth/me")
      .then((res) => {
        if (cancelled) return;
        setUser(normalizeUser(res.data as Partial<AuthUser>));
      })
      .catch(() => {
        // The api interceptor already cleared the session on 401/403.
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const hasFeature = useCallback(
    (key: TenantFeatureKey) => {
      if (!user) return false;
      return Boolean(user.tenantFeatures?.[key]);
    },
    [user],
  );

  return (
    <AuthContext.Provider value={{ user, token, login, applySession, logout, refreshMe, hasFeature }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
