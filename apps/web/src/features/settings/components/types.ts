import type { TableShape, UserRole } from "@app/shared";

export interface TeamBranchRef {
  id: string;
  name: string;
  code: string;
  city: string;
}

export interface TeamZoneRef {
  id: string;
  name: string;
  branchId: string;
  floorNumber: number;
}

export interface TeamMember {
  id: string;
  name: string;
  username: string;
  role: string;
  allBranches: boolean;
  allZones?: boolean;
  branches?: TeamBranchRef[];
  zones?: TeamZoneRef[];
  isActive: boolean;
  hasPin: boolean;
  hasQuickPin?: boolean;
  createdAt: string;
}

export interface ManagedZone {
  id: string;
  name: string;
  floorNumber: number;
  color: string;
  sortOrder: number;
  isActive: boolean;
  landmarks?: {
    id: string;
    kind: "BAR" | "DJ" | "STAGE" | "ENTRANCE" | "RESTROOMS";
    label: string;
    posX: number;
    posY: number;
    width: number;
    height: number;
  }[];
}

export interface ManagedTable {
  id: string;
  name: string;
  number: number;
  capacity: number;
  zone: string;
  zoneId?: string | null;
  floorNumber?: number;
  posX?: number | null;
  posY?: number | null;
  width?: number;
  height?: number;
  shape?: TableShape;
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
  quickPin?: string | null;
  allBranches?: boolean;
  branchIds?: string[];
  allZones?: boolean;
  zoneIds?: string[];
}

export interface UpdateUserPayload {
  name?: string;
  role?: UserRole;
  isActive?: boolean;
  password?: string;
  pin?: string | null;
  quickPin?: string | null;
  allBranches?: boolean;
  branchIds?: string[];
  allZones?: boolean;
  zoneIds?: string[];
}

export const DEFAULT_ZONES = ["Salón Principal", "Barra", "Terraza", "VIP"];

export const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 outline-none text-sm focus:border-amber-500";
