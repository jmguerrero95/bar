import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import api, { setApiBranchId } from "./api";

export interface UserBranchSummary {
  id: string;
  name: string;
  code: string;
  city: string;
  isActive: boolean;
}

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: string;
  allBranches: boolean;
  tenantId: string;
  tenantName: string;
  tenantSlug?: string;
  branches: UserBranchSummary[];
  defaultBranchId: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  login: (token: string, user: AuthUser) => void;
  logout: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function normalizeUser(raw: Partial<AuthUser>): AuthUser {
  return {
    id: raw.id ?? "",
    name: raw.name ?? "",
    username: raw.username ?? "",
    role: raw.role ?? "WAITER",
    allBranches: Boolean(raw.allBranches),
    tenantId: raw.tenantId ?? "",
    tenantName: raw.tenantName ?? "",
    tenantSlug: raw.tenantSlug ?? undefined,
    branches: Array.isArray(raw.branches) ? raw.branches : [],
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
    const saved = localStorage.getItem(`activeBranchId:${normalized.tenantId}`);
    const validSaved = normalized.branches.some((b) => b.id === saved) ? saved : null;
    const initialBranchId =
      validSaved ?? normalized.defaultBranchId ?? normalized.branches[0]?.id ?? null;
    setApiBranchId(initialBranchId);
    setToken(t);
    setUser(normalized);
  }, []);

  const logout = useCallback(() => {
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

  // Re-sync the stored user (role, name, tenant, branches) with the server on startup.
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

  return (
    <AuthContext.Provider value={{ user, token, login, logout, refreshMe }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
