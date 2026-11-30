import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { useSocket } from "./hooks/useSocket";
import { useToast } from "./lib/toast";
import LoginPage from "./features/auth/LoginPage";
import Layout from "./components/Layout";
import TableMapPage from "./features/tables/TableMapPage";
import OrderPage from "./features/orders/OrderPage";
import KdsPage from "./features/kds/KdsPage";
import DashboardPage from "./features/dashboard/DashboardPage";
import ShiftsPage from "./features/shifts/ShiftsPage";

function SocketBridge() {
  const { token } = useAuth();
  const { show } = useToast();
  useSocket(token, (event, payload) => {
    if (event === "kds:item_ready") {
      const p = payload as { tableName?: string } | null;
      show(`Mesa ${p?.tableName ?? ""} lista en barra`);
      if (navigator.vibrate) navigator.vibrate(200);
    }
  });
  return null;
}

function Protected() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return (
    <>
      <SocketBridge />
      <Layout />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<Protected />}>
          <Route path="/" element={<TableMapPage />} />
          <Route path="/orders/:id" element={<OrderPage />} />
          <Route path="/kds" element={<KdsPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/shift" element={<ShiftsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}