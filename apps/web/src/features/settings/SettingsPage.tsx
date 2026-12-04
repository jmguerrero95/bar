import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Building2,
  FileCheck2,
  History,
  LayoutGrid,
  MonitorSmartphone,
  Printer,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import api from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { PageLoader } from "../../components/ui/Skeleton";
import { AuditTab } from "./components/AuditTab";
import { TablesTab } from "./components/TablesTab";
import { TeamTab } from "./components/TeamTab";
import { BranchesTab } from "./components/BranchesTab";
import { RegistersStationsTab } from "./components/RegistersStationsTab";
import { PrintersTab } from "./components/PrintersTab";
import { DianInvoicesTab } from "./components/DianInvoicesTab";
import { PromotersTab } from "./components/PromotersTab";
import { TelegramTab } from "./components/TelegramTab";
import type { AuditEntry, ManagedTable, TeamMember } from "./components/types";

type Tab =
  | "team"
  | "tables"
  | "branches"
  | "registers"
  | "printers"
  | "promoters"
  | "dian"
  | "telegram"
  | "audit";

export default function SettingsPage() {
  const { user } = useAuth();
  const { activeBranchId } = useBranch();
  const [tab, setTab] = useState<Tab>("team");
  const [loading, setLoading] = useState(true);

  const [users, setUsers] = useState<TeamMember[]>([]);
  const [tables, setTables] = useState<ManagedTable[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);

  const loadUsers = useCallback(async () => {
    const res = await api.get("/users");
    setUsers(res.data as TeamMember[]);
  }, []);

  const loadTables = useCallback(async () => {
    const res = await api.get("/tables/manage");
    setTables(res.data as ManagedTable[]);
  }, []);

  const loadAudit = useCallback(async () => {
    const res = await api.get("/audit?limit=100");
    setAudit(res.data as AuditEntry[]);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      await Promise.all([loadUsers(), loadTables(), loadAudit()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al cargar los ajustes");
    } finally {
      setLoading(false);
    }
  }, [loadUsers, loadTables, loadAudit]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, activeBranchId]);

  if (loading) {
    return <PageLoader variant="list" />;
  }

  const tabs: { id: Tab; label: string; icon: typeof Users; visible?: boolean }[] = [
    { id: "team", label: "Equipo y Roles", icon: Users, visible: true },
    { id: "tables", label: "Mesas y Zonas", icon: LayoutGrid, visible: true },
    { id: "branches", label: "Sedes", icon: Building2, visible: Boolean(user?.allBranches) },
    { id: "registers", label: "Cajas y Estaciones", icon: MonitorSmartphone, visible: true },
    { id: "printers", label: "Impresoras", icon: Printer, visible: true },
    { id: "promoters", label: "Promotores y RRPP", icon: UserCheck, visible: true },
    { id: "dian", label: "Facturación DIAN", icon: FileCheck2, visible: true },
    { id: "telegram", label: "Notificaciones y Telegram", icon: Bell, visible: true },
    { id: "audit", label: "Auditoría", icon: History, visible: true },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display">Ajustes del Local</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Administra el equipo, sedes, cajas, estaciones, impresoras y trazabilidad.
          </p>
        </div>
      </div>

      <div className="flex md:flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl overflow-x-auto no-scrollbar max-w-full">
        {tabs
          .filter((t) => t.visible)
          .map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition min-h-10 whitespace-nowrap ${
                tab === t.id
                  ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <t.icon className="w-4 h-4 shrink-0" />
              {t.label}
            </button>
          ))}
      </div>

      {tab === "team" && (
        <TeamTab
          users={users}
          onChanged={async () => {
            await Promise.all([loadUsers(), loadAudit()]);
          }}
        />
      )}

      {tab === "tables" && (
        <TablesTab
          tables={tables}
          onChanged={async () => {
            await Promise.all([loadTables(), loadAudit()]);
          }}
        />
      )}

      {tab === "branches" && user?.allBranches && (
        <BranchesTab onAuditRefresh={loadAudit} />
      )}

      {tab === "registers" && <RegistersStationsTab onAuditRefresh={loadAudit} />}

      {tab === "printers" && <PrintersTab onAuditRefresh={loadAudit} />}

      {tab === "promoters" && <PromotersTab onAuditRefresh={loadAudit} />}

      {tab === "dian" && <DianInvoicesTab onAuditRefresh={loadAudit} />}

      {tab === "telegram" && <TelegramTab onAuditRefresh={loadAudit} />}

      {tab === "audit" && <AuditTab audit={audit} />}
    </div>
  );
}
