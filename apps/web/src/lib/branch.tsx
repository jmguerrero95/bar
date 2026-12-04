import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import api, { setApiBranchId } from "./api";
import { useAuth, type UserBranchSummary } from "./auth";

interface BranchContextValue {
  branches: UserBranchSummary[];
  activeBranchId: string | null;
  activeBranch: UserBranchSummary | null;
  setActiveBranchId: (branchId: string) => void;
  isMultiBranch: boolean;
  canAccessHq: boolean;
  refreshBranches: () => Promise<void>;
}

const BranchContext = createContext<BranchContextValue | undefined>(undefined);

function storageKey(tenantId: string) {
  return `activeBranchId:${tenantId}`;
}

export function BranchProvider({ children }: { children: ReactNode }) {
  const { user, token, refreshMe, hasFeature } = useAuth();
  const [branchesOverride, setBranchesOverride] = useState<UserBranchSummary[] | null>(
    null,
  );
  const [activeBranchId, setActiveBranchState] = useState<string | null>(null);

  const branches = useMemo(() => {
    if (!user) return [];
    return branchesOverride ?? user.branches ?? [];
  }, [user, branchesOverride]);

  // Reset override whenever tenant or user changes
  useEffect(() => {
    setBranchesOverride(null);
  }, [user?.id, user?.tenantId]);

  // Resolve and synchronize activeBranchId with storage + axios
  useEffect(() => {
    if (!user || !token) {
      setActiveBranchState(null);
      setApiBranchId(null);
      return;
    }

    const activeList = branches.filter((b) => b.isActive);
    const pool = activeList.length > 0 ? activeList : branches;

    if (pool.length === 0) {
      setActiveBranchState(null);
      setApiBranchId(null);
      return;
    }

    const stored = localStorage.getItem(storageKey(user.tenantId));
    const currentValid = activeBranchId && pool.some((b) => b.id === activeBranchId);
    const storedValid = stored && pool.some((b) => b.id === stored);
    const next = currentValid
      ? activeBranchId
      : storedValid
        ? stored
        : pool.some((b) => b.id === user.defaultBranchId)
          ? user.defaultBranchId
          : pool[0].id;

    if (next && next !== activeBranchId) {
      setActiveBranchState(next);
    }
    if (next) {
      localStorage.setItem(storageKey(user.tenantId), next);
      setApiBranchId(next);
    }
  }, [user, token, branches, activeBranchId]);

  const setActiveBranchId = useCallback(
    (branchId: string) => {
      if (!user) return;
      localStorage.setItem(storageKey(user.tenantId), branchId);
      setApiBranchId(branchId);
      setActiveBranchState(branchId);
    },
    [user],
  );

  const refreshBranches = useCallback(async () => {
    if (!localStorage.getItem("token")) return;
    try {
      const res = await api.get("/branches");
      setBranchesOverride(res.data as UserBranchSummary[]);
      await refreshMe();
    } catch {
      /* ignore */
    }
  }, [refreshMe]);

  const activeBranch = useMemo(
    () => branches.find((b) => b.id === activeBranchId) ?? branches[0] ?? null,
    [branches, activeBranchId],
  );

  const isMultiBranch = branches.length >= 2;
  const canAccessHq = Boolean(
    user?.role === "OWNER" &&
      user?.allBranches &&
      hasFeature("multiBranch") &&
      branches.length >= 2,
  );

  return (
    <BranchContext.Provider
      value={{
        branches,
        activeBranchId,
        activeBranch,
        setActiveBranchId,
        isMultiBranch,
        canAccessHq,
        refreshBranches,
      }}
    >
      {children}
    </BranchContext.Provider>
  );
}

export function useBranch() {
  const ctx = useContext(BranchContext);
  if (!ctx) throw new Error("useBranch must be used within BranchProvider");
  return ctx;
}
