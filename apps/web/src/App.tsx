import type { ReactNode } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { useBranch } from "./lib/branch";
import { SocketProvider, useSocketEvent } from "./lib/socket";
import { triggerHaptic } from "./lib/haptics";
import { toast } from "sonner";
import LoginPage from "./features/auth/LoginPage";
import Layout from "./components/Layout";
import { ErrorBoundary } from "./components/ErrorBoundary";
import ShiftGate from "./components/ShiftGate";
import { RequireFeature } from "./components/FeatureGate";
import TableMapPage from "./features/tables/TableMapPage";
import OrderPage from "./features/orders/OrderPage";
import CatalogPage from "./features/catalog/CatalogPage";
import KdsPage from "./features/kds/KdsPage";
import DashboardPage from "./features/dashboard/DashboardPage";
import ShiftsPage from "./features/shifts/ShiftsPage";
import SettingsPage from "./features/settings/SettingsPage";
import ReportsPage from "./features/reports/ReportsPage";
import HqPage from "./features/hq/HqPage";
import PlatformLoginPage from "./features/platform/PlatformLoginPage";
import PlatformDashboardPage from "./features/platform/PlatformDashboardPage";
import BoxOfficePage from "./features/covers/BoxOfficePage";
import PublicMenuPage from "./features/public/PublicMenuPage";
import EventsPage from "./features/events/EventsPage";
import ReservationsPage from "./features/reservations/ReservationsPage";
import BottleKeepPage from "./features/bottle-keep/BottleKeepPage";

function SocketBridge() {
  useSocketEvent("kds:item_ready", (payload) => {
    const p = payload as { tableName?: string; roundNumber?: number } | null;
    toast.success(
      `¡Ronda ${p?.roundNumber ?? ""} lista en barra! · ${p?.tableName ?? "Mesa"}`,
      { duration: 6000 },
    );
    triggerHaptic("kdsReady");
  });
  return null;
}

function RequireRoles({
  roles,
  requireAllBranches = false,
  children,
}: {
  roles: string[];
  requireAllBranches?: boolean;
  children: ReactNode;
}) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <Navigate to="/" replace />;
  if (requireAllBranches && !user.allBranches) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function HomeRedirect({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user?.role === "BARTENDER") return <Navigate to="/kds" replace />;
  return <>{children}</>;
}

function Protected() {
  const { user, token } = useAuth();
  const { activeBranchId } = useBranch();
  if (!user) return <Navigate to="/login" replace />;
  return (
    <SocketProvider token={token} branchId={activeBranchId}>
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
          <Route path="/m/:tenantSlug/:branchCode" element={<PublicMenuPage />} />
          <Route path="/admin/login" element={<PlatformLoginPage />} />
          <Route path="/admin" element={<PlatformDashboardPage />} />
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
                <RequireRoles roles={["OWNER", "CASHIER", "WAITER"]}>
                  <ShiftGate>
                    <OrderPage />
                  </ShiftGate>
                </RequireRoles>
              }
            />
            <Route
              path="/catalog"
              element={
                <RequireRoles roles={["OWNER"]}>
                  <CatalogPage />
                </RequireRoles>
              }
            />
            <Route
              path="/kds"
              element={
                <RequireRoles roles={["OWNER", "BARTENDER"]}>
                  <RequireFeature feature="kds">
                    <KdsPage />
                  </RequireFeature>
                </RequireRoles>
              }
            />
            <Route
              path="/dashboard"
              element={
                <RequireRoles roles={["OWNER"]}>
                  <DashboardPage />
                </RequireRoles>
              }
            />
            <Route
              path="/reports"
              element={
                <RequireRoles roles={["OWNER"]}>
                  <ReportsPage />
                </RequireRoles>
              }
            />
            <Route
              path="/hq"
              element={
                <RequireRoles roles={["OWNER"]} requireAllBranches>
                  <RequireFeature feature="multiBranch">
                    <HqPage />
                  </RequireFeature>
                </RequireRoles>
              }
            />
            <Route
              path="/shift"
              element={
                <RequireRoles roles={["OWNER", "CASHIER"]}>
                  <ShiftsPage />
                </RequireRoles>
              }
            />
            <Route
              path="/box-office"
              element={
                <RequireRoles roles={["OWNER", "CASHIER"]}>
                  <RequireFeature feature="nightclub">
                    <ShiftGate>
                      <BoxOfficePage />
                    </ShiftGate>
                  </RequireFeature>
                </RequireRoles>
              }
            />
            <Route
              path="/events"
              element={
                <RequireRoles roles={["OWNER", "CASHIER"]}>
                  <RequireFeature feature="events">
                    <EventsPage />
                  </RequireFeature>
                </RequireRoles>
              }
            />
            <Route
              path="/reservations"
              element={
                <RequireRoles roles={["OWNER", "CASHIER", "WAITER"]}>
                  <RequireFeature feature="reservations">
                    <ReservationsPage />
                  </RequireFeature>
                </RequireRoles>
              }
            />
            <Route
              path="/bottle-keep"
              element={
                <RequireRoles roles={["OWNER", "CASHIER", "WAITER", "BARTENDER"]}>
                  <RequireFeature feature="bottleKeep">
                    <BottleKeepPage />
                  </RequireFeature>
                </RequireRoles>
              }
            />
            <Route
              path="/settings"
              element={
                <RequireRoles roles={["OWNER"]}>
                  <SettingsPage />
                </RequireRoles>
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
