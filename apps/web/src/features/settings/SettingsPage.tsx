import { useEffect, useState } from "react";
import { History, LayoutGrid, Users } from "lucide-react";
import { toast } from "sonner";
import api from "../../lib/api";
import { PageLoader } from "../../components/ui/Skeleton";
import { AuditTab } from "./components/AuditTab";
import { TablesTab } from "./components/TablesTab";
import { TeamTab } from "./components/TeamTab";
import type { AuditEntry, ManagedTable, TeamMember } from "./components/types";

type Tab = "team" | "tables" | "audit";

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("team");
  const [loading, setLoading] = useState(true);

  const [users, setUsers] = useState<TeamMember[]>([]);
  const [tables, setTables] = useState<ManagedTable[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);

  async function loadUsers() {
    const res = await api.get("/users");
    setUsers(res.data as TeamMember[]);
  }

  async function loadTables() {
    const res = await api.get("/tables/manage");
    setTables(res.data as ManagedTable[]);
  }

  async function loadAudit() {
    const res = await api.get("/audit?limit=100");
    setAudit(res.data as AuditEntry[]);
  }

  async function loadAll() {
    try {
      await Promise.all([loadUsers(), loadTables(), loadAudit()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al cargar los ajustes");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  if (loading) {
    return <PageLoader variant="list" />;
  }

  const tabs: { id: Tab; label: string; icon: typeof Users }[] = [
    { id: "team", label: "Equipo y Roles", icon: Users },
    { id: "tables", label: "Mesas y Zonas", icon: LayoutGrid },
    { id: "audit", label: "Auditoría", icon: History },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display">Ajustes del Local</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Administra el equipo, las mesas y revisa la trazabilidad del negocio.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl w-fit">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition min-h-10 ${
              tab === t.id
                ? "bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow"
                : "text-zinc-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <t.icon className="w-4 h-4" />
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

      {tab === "audit" && <AuditTab audit={audit} />}
    </div>
  );
}
