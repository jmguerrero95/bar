import type { ReactNode } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { SocketProvider } from "./lib/socket";
import { useSocketEvent } from "./lib/socket";
import { toast } from "sonner";
import LoginPage from "./features/auth/LoginPage";
import Layout from "./components/Layout";
import { ErrorBoundary } from "./components/ErrorBoundary";
import ShiftGate from "./components/ShiftGate";
import TableMapPage from "./features/tables/TableMapPage";
import OrderPage from "./features/orders/OrderPage";
import CatalogPage from "./features/catalog/CatalogPage";
import KdsPage from "./features/kds/KdsPage";
import DashboardPage from "./features/dashboard/DashboardPage";
import ShiftsPage from "./features/shifts/ShiftsPage";
import SettingsPage from "./features/settings/SettingsPage";

function SocketBridge() {
  useSocketEvent("kds:item_ready", (payload) => {
    const p = payload as { tableName?: string } | null;
    toast.info(`Mesa ${p?.tableName ?? ""} lista en barra`);
    if (navigator.vibrate) navigator.vibrate(200);
  });
  return null;
}

function OwnerOnly({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== "OWNER") return <Navigate to="/" replace />;
  return <>{children}</>;
}

function HomeRedirect({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role === "BARTENDER") return <Navigate to="/kds" replace />;
  return <>{children}</>;
}

function Protected() {
  const { user, token } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return (
    <SocketProvider token={token}>
      <SocketBridge />
      <Layout />
    </SocketProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<Protected />}>
          <Route
            path="/"
            element={
              <HomeRedirect>
                <ShiftGate>
                  <TableMapPage />
                </ShiftGate>
              </HomeRedirect>
            }
          />
          <Route
            path="/orders/:id"
            element={
              <ShiftGate>
                <OrderPage />
              </ShiftGate>
            }
          />
          <Route
            path="/catalog"
            element={
              <OwnerOnly>
                <CatalogPage />
              </OwnerOnly>
            }
          />
          <Route path="/kds" element={<KdsPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/shift" element={<ShiftsPage />} />
          <Route
            path="/settings"
            element={
              <OwnerOnly>
                <SettingsPage />
              </OwnerOnly>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </ErrorBoundary>
    </BrowserRouter>
  );
}