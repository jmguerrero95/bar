import axios from "axios";
import type { BusinessMode, PlanType, TenantFeatures } from "@app/shared";

export const PLATFORM_TOKEN_KEY = "platform_token";
export const PLATFORM_USER_KEY = "platform_user";

const platformApi = axios.create({
  baseURL: "/api/platform",
  headers: { "Content-Type": "application/json" },
});

platformApi.interceptors.request.use((config) => {
  const token = localStorage.getItem(PLATFORM_TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

function clearPlatformSession() {
  localStorage.removeItem(PLATFORM_TOKEN_KEY);
  localStorage.removeItem(PLATFORM_USER_KEY);
  window.dispatchEvent(new Event("platform:expired"));
}

platformApi.interceptors.response.use(
  (res) => res,
  (err) => {
    const message =
      err.response?.data?.message || err.message || "Error de red";
    const status = err.response?.status;
    const url: string = err.config?.url ?? "";
    const isLoginRequest = url.includes("/login");

    if (status === 401 && !isLoginRequest) {
      clearPlatformSession();
    }

    return Promise.reject(new Error(message));
  },
);

export interface PlatformUser {
  username: string;
  role: "SUPER_ADMIN";
}

export interface PlatformDianConfig {
  dianEnabled: boolean;
  dianEnvironment: "SANDBOX" | "PRODUCTION";
  hasApiKey: boolean;
  maskedApiKey: string | null;
  dianCompanyId: string | null;
  dianLegalName: string | null;
  dianNit: string | null;
  dianTaxType: "ICO" | "IVA" | "EXEMPT";
  dianTaxRate: number;
  dianPrefix: string | null;
  dianResolution: string | null;
  dianResolutionDate: string | null;
  dianRangeFrom: number | null;
  dianRangeTo: number | null;
  hasTechnicalKey: boolean;
  dianNextNumber: number;
}

export interface PlatformTenant {
  id: string;
  name: string;
  slug: string;
  status: "TRIAL" | "ACTIVE" | "SUSPENDED";
  planType: PlanType;
  maxDevices: number;
  maxStations: number;
  maxBranches: number;
  features: TenantFeatures | Record<string, boolean> | null;
  subscriptionEndsAt: string | null;
  createdAt: string;
  counts: {
    branches: number;
    users: number;
    tables: number;
    products: number;
    orders: number;
  };
  hasOpenShift: boolean;
  dianConfig?: PlatformDianConfig;
}

export interface CreateTenantPayload {
  name: string;
  slug: string;
  businessMode: BusinessMode;
  planType: PlanType;
  status: "TRIAL" | "ACTIVE";
  maxDevices: number;
  maxStations: number;
  maxBranches: number;
  branchName?: string;
  branchCity?: string;
  branchAddress?: string;
  branchPhone?: string;
  subscriptionEndsAt?: string | null;
  features?: Record<string, boolean>;
  ownerName: string;
  ownerUsername: string;
  ownerPassword: string;
  ownerPin: string;
  seedTemplate: boolean;
}

export interface UpdateTenantPayload {
  name?: string;
  status?: "TRIAL" | "ACTIVE" | "SUSPENDED";
  planType?: PlanType;
  maxDevices?: number;
  maxStations?: number;
  maxBranches?: number;
  subscriptionEndsAt?: string | null;
  features?: Record<string, boolean>;
}

export interface ResetOwnerPayload {
  password?: string;
  pin?: string;
}

export const PLAN_LABELS: Record<PlatformTenant["planType"], string> = {
  SMALL: "Plan Esencial",
  MEDIUM: "Plan Pro",
  LARGE: "Plan Enterprise",
};

export const STATUS_LABELS: Record<PlatformTenant["status"], string> = {
  TRIAL: "Prueba",
  ACTIVE: "Activo",
  SUSPENDED: "Suspendido",
};

export const STATUS_TONES: Record<
  PlatformTenant["status"],
  "warning" | "success" | "danger"
> = {
  TRIAL: "warning",
  ACTIVE: "success",
  SUSPENDED: "danger",
};

export function getPlatformUser(): PlatformUser | null {
  const raw = localStorage.getItem(PLATFORM_USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PlatformUser;
  } catch {
    localStorage.removeItem(PLATFORM_USER_KEY);
    return null;
  }
}

export function setPlatformSession(token: string, user: PlatformUser) {
  localStorage.setItem(PLATFORM_TOKEN_KEY, token);
  localStorage.setItem(PLATFORM_USER_KEY, JSON.stringify(user));
}

export function clearPlatformSessionSafe() {
  localStorage.removeItem(PLATFORM_TOKEN_KEY);
  localStorage.removeItem(PLATFORM_USER_KEY);
}

export default platformApi;
