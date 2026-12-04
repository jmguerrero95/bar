import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Building2,
  Crown,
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
import { Card } from "../../components/ui/Card";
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
import { PlanTab } from "./components/PlanTab";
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
  | "plan"
  | "audit";

interface SettingsNavGroup {
  group: string;
  items: { id: Tab; label: string; icon: typeof Users; visible: boolean }[];
}

export default function SettingsPage() {
  const { user, hasFeature } = useAuth();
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

  const showPromoters = hasFeature("nightclub");
  const showPrinters = hasFeature("printers");
  const showTelegram = hasFeature("telegram");
  const showDian = hasFeature("dian");
  const showBranches = Boolean(user?.allBranches) && (hasFeature("multiBranch") || (user?.branches.length ?? 0) > 1);

  const navGroups: SettingsNavGroup[] = [
    {
      group: "Operación del Local",
      items: [
        { id: "team", label: "Equipo y Roles", icon: Users, visible: true },
        { id: "tables", label: "Mesas y Zonas", icon: LayoutGrid, visible: true },
        { id: "registers", label: "Cajas y Estaciones", icon: MonitorSmartphone, visible: true },
      ],
    },
    {
      group: "Canales y Hardware",
      items: [
        { id: "promoters", label: "Promotores y RRPP", icon: UserCheck, visible: showPromoters },
        { id: "printers", label: "Impresoras Térmicas", icon: Printer, visible: showPrinters },
        { id: "telegram", label: "Notificaciones y Telegram", icon: Bell, visible: showTelegram },
      ],
    },
    {
      group: "Empresa, Plan y Control",
      items: [
        { id: "plan", label: "Mi Plan y Módulos", icon: Crown, visible: true },
        { id: "branches", label: "Sedes y Franquicias", icon: Building2, visible: showBranches },
        { id: "dian", label: "Facturación DIAN", icon: FileCheck2, visible: showDian },
        { id: "audit", label: "Auditoría Antifraude", icon: History, visible: true },
      ],
    },
  ];

  const visibleGroups = navGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.visible) }))
    .filter((g) => g.items.length > 0);
  const visibleTabIds = visibleGroups.flatMap((g) => g.items.map((i) => i.id));
  const activeTab: Tab = visibleTabIds.includes(tab) ? tab : "team";

  if (loading) {
    return <PageLoader variant="list" />;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight font-display">Ajustes del Local</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Configura tu operación, canales, plan de servicio y auditoría del negocio.
        </p>
      </div>

      {/* Mobile selector */}
      <div className="lg:hidden space-y-2">
        <label className="block text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
          Sección de configuración
        </label>
        <select
          aria-label="Sección de configuración"
          value={activeTab}
          onChange={(e) => setTab(e.target.value as Tab)}
          className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-sm font-semibold outline-none focus:ring-2 focus:ring-amber-500/40"
        >
          {visibleGroups.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {/* Desktop categorized vertical menu */}
        <aside className="hidden lg:block w-64 shrink-0 sticky top-6">
          <Card className="p-3 space-y-4">
            {visibleGroups.map((group) => (
              <div key={group.group} className="space-y-1">
                <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                  {group.group}
                </div>
                {group.items.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition text-left ${
                      activeTab === t.id
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 font-semibold border border-amber-500/30"
                        : "text-zinc-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 border border-transparent"
                    }`}
                  >
                    <t.icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </Card>
        </aside>

        {/* Active settings panel */}
        <div className="flex-1 min-w-0 w-full">
          {activeTab === "team" && (
            <TeamTab
              users={users}
              onChanged={async () => {
                await Promise.all([loadUsers(), loadAudit()]);
              }}
            />
          )}

          {activeTab === "tables" && (
            <TablesTab
              tables={tables}
              onChanged={async () => {
                await Promise.all([loadTables(), loadAudit()]);
              }}
            />
          )}

          {activeTab === "plan" && <PlanTab />}

          {activeTab === "branches" && showBranches && (
            <BranchesTab onAuditRefresh={loadAudit} />
          )}

          {activeTab === "registers" && <RegistersStationsTab onAuditRefresh={loadAudit} />}

          {activeTab === "printers" && showPrinters && (
            <PrintersTab onAuditRefresh={loadAudit} />
          )}

          {activeTab === "promoters" && showPromoters && (
            <PromotersTab onAuditRefresh={loadAudit} />
          )}

          {activeTab === "dian" && showDian && (
            <DianInvoicesTab onAuditRefresh={loadAudit} />
          )}

          {activeTab === "telegram" && showTelegram && (
            <TelegramTab onAuditRefresh={loadAudit} />
          )}

          {activeTab === "audit" && <AuditTab audit={audit} />}
        </div>
      </div>
    </div>
  );
}
