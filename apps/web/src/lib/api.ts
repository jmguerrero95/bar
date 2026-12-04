import axios from "axios";

let activeBranchIdMemory: string | null = null;

export function setApiBranchId(branchId: string | null) {
  activeBranchIdMemory = branchId;
  if (branchId) {
    localStorage.setItem("activeBranchId", branchId);
  } else {
    localStorage.removeItem("activeBranchId");
  }
}

export function getApiBranchId(): string | null {
  return activeBranchIdMemory ?? localStorage.getItem("activeBranchId");
}

const api = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  const branchId = getApiBranchId();
  if (branchId && !config.headers["X-Branch-Id"]) {
    config.headers["X-Branch-Id"] = branchId;
  }
  if (config.data === undefined && config.headers) {
    delete config.headers["Content-Type"];
  }
  return config;
});

function clearSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  setApiBranchId(null);
  window.dispatchEvent(new Event("auth:expired"));
}

export interface ApiError extends Error {
  status?: number;
}

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const message =
      err.response?.data?.message || err.message || "Error de red";
    const status = err.response?.status as number | undefined;
    const url: string = err.config?.url ?? "";
    const isLoginRequest = url.includes("/auth/login");
    const isSuspended =
      status === 403 && /suspendid|vencid/i.test(String(message));

    if ((status === 401 && !isLoginRequest) || isSuspended) {
      clearSession();
    }

    const apiError: ApiError = Object.assign(new Error(message), { status });
    return Promise.reject(apiError);
  },
);

export default api;
