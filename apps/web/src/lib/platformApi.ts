import axios from "axios";
import type {
  BillingCycle,
  BusinessMode,
  PlanType,
  SubscriptionPaymentMethod,
  TenantFeatures,
} from "@app/shared";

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
  billingCycle: BillingCycle;
  monthlyPriceCop: number;
  effectiveMonthlyCop: number;
  extraBranchPriceCop: number;
  setupFeeCop: number;
  customPlanLabel: string | null;
  billingContactName: string | null;
  billingContactPhone: string | null;
  billingContactEmail: string | null;
  commercialNotes: string | null;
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

export interface SubscriptionPaymentRow {
  id: string;
  tenantId: string;
  amountCop: number;
  periodDays: number;
  periodStart: string;
  periodEnd: string;
  method: SubscriptionPaymentMethod;
  reference: string | null;
  notes: string | null;
  recordedBy: string;
  paidAt: string;
  tenant?: { id: string; name: string; slug: string };
}

export interface PlatformMetrics {
  mrrCop: number;
  arrCop: number;
  potentialTrialMrrCop: number;
  collectedThisMonthCop: number;
  expiringSoonCount: number;
  expiredCount: number;
  byPlan: {
    planType: PlanType;
    count: number;
    activeCount: number;
    mrrCop: number;
  }[];
  recentPayments: SubscriptionPaymentRow[];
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
  billingCycle?: BillingCycle;
  monthlyPriceCop?: number;
  extraBranchPriceCop?: number;
  setupFeeCop?: number;
  customPlanLabel?: string | null;
  billingContactName?: string | null;
  billingContactPhone?: string | null;
  billingContactEmail?: string | null;
  commercialNotes?: string | null;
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
  billingCycle?: BillingCycle;
  monthlyPriceCop?: number;
  extraBranchPriceCop?: number;
  setupFeeCop?: number;
  customPlanLabel?: string | null;
  billingContactName?: string | null;
  billingContactPhone?: string | null;
  billingContactEmail?: string | null;
  commercialNotes?: string | null;
}

export interface RecordSubscriptionPaymentPayload {
  amountCop: number;
  periodDays: number;
  method: SubscriptionPaymentMethod;
  reference?: string;
  notes?: string;
  activateTenant?: boolean;
  extendSubscription?: boolean;
}

export interface ResetOwnerPayload {
  password?: string;
  pin?: string;
}

export const PLAN_LABELS: Record<PlanType, string> = {
  SMALL: "Plan Esencial",
  MEDIUM: "Plan Pro",
  NIGHTCLUB: "Plan Discoteca VIP",
  LARGE: "Plan Cadena / Franquicia",
  CUSTOM: "Plan A Medida",
};

export const BILLING_CYCLE_LABELS: Record<BillingCycle, string> = {
  MONTHLY: "Mensual",
  QUARTERLY: "Trimestral",
  ANNUAL: "Anual",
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
