import { useCallback, useEffect, useState } from "react";
import { CalendarDays, DoorOpen, Mic2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import api from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { PageLoader } from "../../components/ui/Skeleton";
import { EventsTab } from "./EventsTab";
import { TalentTab } from "./TalentTab";
import { DoorOccupancyTab } from "./DoorOccupancyTab";
import type {
  OccupancyState,
  TalentBookingRow,
  VenueEventRow,
} from "./types";

type TabKey = "events" | "talent" | "door";

export default function EventsPage() {
  const { user } = useAuth();
  const { activeBranchId } = useBranch();
  const isOwner = user?.role === "OWNER";

  const [tab, setTab] = useState<TabKey>("events");
  const [events, setEvents] = useState<VenueEventRow[]>([]);
  const [talent, setTalent] = useState<TalentBookingRow[]>([]);
  const [occupancy, setOccupancy] = useState<OccupancyState>({
    currentOccupancy: 0,
    maxCapacity: 0,
  });
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [evRes, talRes, occRes] = await Promise.all([
        api.get("/events"),
        api.get("/talent"),
        api.get("/occupancy"),
      ]);
      setEvents((evRes.data ?? []) as VenueEventRow[]);
      setTalent((talRes.data ?? []) as TalentBookingRow[]);
      setOccupancy(
        (occRes.data ?? { currentOccupancy: 0, maxCapacity: 0 }) as OccupancyState,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando eventos");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll, activeBranchId]);

  useSocketEvent("event:updated", () => void loadAll());
  useSocketEvent("occupancy:updated", () => void loadAll());

  if (loading) return <PageLoader variant="list" />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight font-display flex items-center gap-2">
          <CalendarDays className="w-6 h-6 text-amber-500" />
          Eventos, Artistas &amp; Aforo
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Opera fechas especiales sin bloquear tu día normal: boletería QR, agenda DJs/artistas, rentabilidad real y puerta.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("events")}
          className={`min-h-11 px-4 rounded-xl text-sm font-semibold flex items-center gap-2 border transition ${
            tab === "events"
              ? "bg-amber-500 text-slate-950 border-amber-500"
              : "bg-white dark:bg-[#111827] border-slate-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300"
          }`}
        >
          <Sparkles className="w-4 h-4" />
          Eventos y Boletería ({events.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("talent")}
          className={`min-h-11 px-4 rounded-xl text-sm font-semibold flex items-center gap-2 border transition ${
            tab === "talent"
              ? "bg-amber-500 text-slate-950 border-amber-500"
              : "bg-white dark:bg-[#111827] border-slate-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300"
          }`}
        >
          <Mic2 className="w-4 h-4" />
          Agenda Artistas / DJs ({talent.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("door")}
          className={`min-h-11 px-4 rounded-xl text-sm font-semibold flex items-center gap-2 border transition ${
            tab === "door"
              ? "bg-amber-500 text-slate-950 border-amber-500"
              : "bg-white dark:bg-[#111827] border-slate-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300"
          }`}
        >
          <DoorOpen className="w-4 h-4" />
          Puerta y Aforo ({occupancy.currentOccupancy}
          {occupancy.maxCapacity > 0 ? `/${occupancy.maxCapacity}` : ""})
        </button>
      </div>

      {tab === "events" && (
        <EventsTab events={events} isOwner={isOwner} onReload={loadAll} />
      )}
      {tab === "talent" && (
        <TalentTab
          talent={talent}
          events={events}
          isOwner={isOwner}
          onReload={loadAll}
        />
      )}
      {tab === "door" && (
        <DoorOccupancyTab
          occupancy={occupancy}
          isOwner={isOwner}
          onReload={loadAll}
        />
      )}
    </div>
  );
}
