import type { UserRole } from "@app/shared";

export interface TeamBranchRef {
  id: string;
  name: string;
  code: string;
  city: string;
}

export interface TeamMember {
  id: string;
  name: string;
  username: string;
  role: string;
  allBranches: boolean;
  branches?: TeamBranchRef[];
  isActive: boolean;
  hasPin: boolean;
  createdAt: string;
}

export interface ManagedTable {
  id: string;
  name: string;
  number: number;
  capacity: number;
  zone: string;
  isVip?: boolean;
  minConsumptionCop?: number;
  depositCop?: number;
  isActive: boolean;
  status: string;
  hasOpenOrder: boolean;
  orderId: string | null;
  totalCop: number;
  paidCop: number;
}

export interface AuditEntry {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  user: { name: string; role: string } | null;
}

export interface CreateUserPayload {
  name: string;
  username: string;
  password: string;
  role: UserRole;
  pin?: string;
  allBranches?: boolean;
  branchIds?: string[];
}

export interface UpdateUserPayload {
  name?: string;
  role?: UserRole;
  isActive?: boolean;
  password?: string;
  pin?: string | null;
  allBranches?: boolean;
  branchIds?: string[];
}

export const DEFAULT_ZONES = ["Salón Principal", "Barra", "Terraza", "VIP"];

export const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm focus:border-amber-500";
