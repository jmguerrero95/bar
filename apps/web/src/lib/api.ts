import axios from "axios";

const api = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

function clearSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  window.dispatchEvent(new Event("auth:expired"));
}

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const message =
      err.response?.data?.message || err.message || "Error de red";
    const status = err.response?.status;
    const url: string = err.config?.url ?? "";
    const isLoginRequest = url.includes("/auth/login");
    const isSuspended =
      status === 403 && /suspendid/i.test(String(message));

    if ((status === 401 && !isLoginRequest) || isSuspended) {
      clearSession();
    }

    return Promise.reject(new Error(message));
  },
);

export default api;
