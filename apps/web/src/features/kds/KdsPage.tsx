import { useEffect, useState, useRef, useCallback } from "react";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { formatElapsed } from "../../lib/utils";
import { ORDER_ITEM_STATUS_LABELS } from "../../lib/labels";
import { toast } from "sonner";
import {
  Volume2,
  VolumeX,
  Monitor,
  Check,
  CheckCheck,
  ChefHat,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import api from "../../lib/api";

interface StationItem {
  id: string;
  name: string;
  key: string;
  isActive: boolean;
}

interface KdsItem {
  id: string;
  productName: string;
  quantity: number;
  notes: string | null;
  status: string;
  roundNumber: number;
}

interface KdsGroup {
  orderId: string;
  orderNumber: number;
  tableName: string;
  waiterName: string;
  roundNumber: number;
  stationId: string | null;
  stationName: string;
  items: KdsItem[];
  sentAt: string;
}

function urgency(sentAt: string): "green" | "amber" | "rose" {
  const min = (Date.now() - new Date(sentAt).getTime()) / 60000;
  if (min < 5) return "green";
  if (min < 10) return "amber";
  return "rose";
}

const URGENCY_BAR: Record<string, string> = {
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
};

const URGENCY_TEXT: Record<string, string> = {
  green: "text-emerald-600 dark:text-emerald-400",
  amber: "text-amber-600 dark:text-amber-400",
  rose: "text-rose-600 dark:text-rose-400",
};

function stationStorageKey(branchId: string | null) {
  return `kdsStation:${branchId ?? "default"}`;
}

export default function KdsPage() {
  const { activeBranchId } = useBranch();
  const [stations, setStations] = useState<StationItem[]>([]);
  const [selectedStationId, setSelectedStationId] = useState<string>("ALL");
  const [queue, setQueue] = useState<KdsGroup[]>([]);
  const [tab, setTab] = useState<"pending" | "dispatched">("pending");
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      toast.info("Pantalla completa no permitida por este navegador");
    }
  }

  useEffect(() => {
    api
      .get("/stations")
      .then((res) => {
        const list = ((res.data ?? []) as StationItem[]).filter((s) => s.isActive);
        setStations(list);
        const saved = localStorage.getItem(stationStorageKey(activeBranchId));
        if (saved && (saved === "ALL" || list.some((s) => s.id === saved))) {
          setSelectedStationId(saved);
        } else {
          setSelectedStationId("ALL");
        }
      })
      .catch(() => setStations([]));
  }, [activeBranchId]);

  function selectStation(id: string) {
    setSelectedStationId(id);
    localStorage.setItem(stationStorageKey(activeBranchId), id);
  }

  const fetchQueue = useCallback(async () => {
    try {
      const res = await api.get("/kds/queue");
      setQueue(res.data);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  useSocketEvent("kds:round_created", () => {
    fetchQueue();
    playBeep();
  });
  useSocketEvent("kds:item_ready", () => fetchQueue());
  useSocketEvent("void:created", () => fetchQueue());
  useSocketEvent("order:updated", () => fetchQueue());
  useSocketEvent("table:updated", () => fetchQueue());
  useSocketEvent("reconnect", () => fetchQueue());

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    async function requestWakeLock() {
      try {
        if (!("wakeLock" in navigator) || document.visibilityState !== "visible") {
          setWakeLockActive(false);
          return;
        }
        const sentinel = await navigator.wakeLock.request("screen");
        if (!active) {
          await sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener("release", () => {
          if (wakeLockRef.current === sentinel) {
            wakeLockRef.current = null;
          }
          setWakeLockActive(false);
        });
      } catch {
        setWakeLockActive(false);
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && !wakeLockRef.current) {
        void requestWakeLock();
      }
    };

    void requestWakeLock();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, []);

  function unlockAudio() {
    if (!audioCtxRef.current) audioCtxRef.current = new AudioContext();
    void audioCtxRef.current.resume().then(() => setAudioUnlocked(true));
  }

  function beep(freq: number, delay = 0) {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = freq;
    gain.gain.value = 0.3;
    const start = ctx.currentTime + delay;
    osc.start(start);
    osc.stop(start + 0.15);
  }

  function playBeep() {
    if (!audioUnlocked || !audioCtxRef.current) return;
    beep(880, 0);
    beep(1175, 0.2);
  }

  async function testBeep() {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    if (audioCtxRef.current.state === "suspended") {
      await audioCtxRef.current.resume();
    }
    setAudioUnlocked(true);
    beep(880, 0);
    beep(1175, 0.2);
  }

  async function markRoundReady(g: KdsGroup) {
    try {
      const stationParam = g.stationId
        ? `?stationId=${encodeURIComponent(g.stationId)}`
        : "";
      await api.patch(`/kds/rounds/ready${stationParam}`, {
        orderId: g.orderId,
        roundNumber: g.roundNumber,
      });
      toast.success("Ronda despachada");
      fetchQueue();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  async function markItemReady(itemId: string) {
    try {
      await api.patch(`/kds/items/${itemId}/ready`);
      fetchQueue();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    }
  }

  const stationFiltered =
    stations.length >= 2 && selectedStationId !== "ALL"
      ? queue.filter((g) => g.stationId === selectedStationId)
      : queue;

  const pendingGroups = stationFiltered.filter((g) => g.items.some((i) => i.status === "PENDING"));
  const dispatchedGroups = stationFiltered.filter((g) => g.items.every((i) => i.status !== "PENDING"));
  const visible = tab === "pending" ? pendingGroups : dispatchedGroups;
  const pendingItemsCount = stationFiltered.reduce((s, g) => s + g.items.filter((i) => i.status === "PENDING").length, 0);
  const totalPendingAllStations = queue.filter((g) => g.items.some((i) => i.status === "PENDING")).length;
  const pendingElsewhereCount = Math.max(0, totalPendingAllStations - pendingGroups.length);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display">KDS · Barra en Vivo</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 flex items-center gap-2 flex-wrap">
            <span>{pendingGroups.length} rondas pendientes · {pendingItemsCount} productos por preparar</span>
            <span
              className={`inline-flex items-center gap-1 text-xs ${
                wakeLockActive
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              {wakeLockActive ? "Pantalla activa" : "Bloqueo pantalla no activo"}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {!audioUnlocked ? (
            <Button onClick={unlockAudio} size="sm">
              <VolumeX className="w-4 h-4" />
              Activar alerta sonora
            </Button>
          ) : (
            <>
              <Badge tone="success" className="py-1.5 px-3">
                <Volume2 className="w-3.5 h-3.5" />
                Sonido activo
              </Badge>
              <Button variant="secondary" size="sm" onClick={testBeep}>
                Probar sonido
              </Button>
            </>
          )}
          <Button variant="secondary" size="sm" onClick={() => void toggleFullscreen()}>
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            {isFullscreen ? "Salir Kiosko" : "Pantalla completa"}
          </Button>
        </div>
      </div>

      {pendingElsewhereCount > 0 && (
        <div className="rounded-xl p-3 bg-amber-500/15 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-amber-800 dark:text-amber-300 font-medium">
          <span>
            Hay {pendingElsewhereCount} ronda(s) pendiente(s) en otra estación de esta sede.
          </span>
          <Button size="sm" variant="primary" onClick={() => selectStation("ALL")}>
            Ver todas las estaciones
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl w-fit">
          <button
            onClick={() => setTab("pending")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${tab === "pending" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"}`}
          >
            Pendientes ({pendingGroups.length})
          </button>
          <button
            onClick={() => setTab("dispatched")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${tab === "dispatched" ? "bg-white dark:bg-zinc-700 shadow" : "text-zinc-500"}`}
          >
            Despachados ({dispatchedGroups.length})
          </button>
        </div>

        {stations.length >= 2 && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl">
            <button
              type="button"
              onClick={() => selectStation("ALL")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                selectedStationId === "ALL"
                  ? "bg-amber-500 text-slate-950 font-semibold"
                  : "text-zinc-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-700"
              }`}
            >
              Todas ({totalPendingAllStations})
            </button>
            {stations.map((st) => {
              const stPending = queue.filter(
                (g) => g.stationId === st.id && g.items.some((i) => i.status === "PENDING"),
              ).length;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => selectStation(st.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                    selectedStationId === st.id
                      ? "bg-amber-500 text-slate-950 font-semibold"
                      : "text-zinc-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-700"
                  }`}
                >
                  {st.name} ({stPending})
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
        {visible.map((g) => {
          const u = urgency(g.sentAt);
          const delayed = u === "rose";
          return (
            <Card key={`${g.orderId}-${g.roundNumber}-${g.stationId ?? "none"}`} className="overflow-hidden">
              <div className={`h-1.5 ${URGENCY_BAR[u]}`} />
              <div className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="text-xl font-bold font-display">{g.tableName}</div>
                      {stations.length >= 2 && (
                        <Badge tone="neutral">{g.stationName}</Badge>
                      )}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      Comanda #{g.orderNumber} · R{g.roundNumber} · {g.waiterName}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {delayed && <Badge tone="danger">Demorado</Badge>}
                    <span className={`text-sm font-bold tabular-nums ${URGENCY_TEXT[u]}`}>
                      {formatElapsed(g.sentAt)}
                    </span>
                  </div>
                </div>
                <ul className="space-y-2.5">
                  {g.items.map((it) => (
                    <li key={it.id} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-lg font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-400 px-2.5 py-0.5 rounded-lg tabular-nums shrink-0">
                          {it.quantity}×
                        </span>
                        <div className="min-w-0">
                          <div className={`font-bold text-base sm:text-lg leading-tight ${it.status === "READY" ? "line-through opacity-60" : ""}`}>
                            {it.productName}
                          </div>
                          {it.notes && (
                            <div className="text-xs text-amber-600 dark:text-amber-400 font-medium mt-0.5">
                              {it.notes}
                            </div>
                          )}
                          {it.status === "READY" && (
                            <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                              {ORDER_ITEM_STATUS_LABELS[it.status]}
                            </div>
                          )}
                        </div>
                      </div>
                      {it.status === "PENDING" && (
                        <button
                          type="button"
                          onClick={() => markItemReady(it.id)}
                          className="shrink-0 min-h-12 min-w-[84px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 flex items-center justify-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          Listo
                        </button>
                      )}
                      {it.status === "READY" && (
                        <Check className="w-5 h-5 text-emerald-500 shrink-0" />
                      )}
                    </li>
                  ))}
                </ul>
                {tab === "pending" && (
                  <Button
                    onClick={() => markRoundReady(g)}
                    className="w-full bg-emerald-600 hover:bg-emerald-500 text-white"
                    size="lg"
                  >
                    <CheckCheck className="w-4 h-4" />
                    Despachar ronda completa
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
        {visible.length === 0 && (
          <div className="col-span-full flex flex-col items-center justify-center py-16 text-zinc-400 dark:text-zinc-500">
            <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-zinc-800 flex items-center justify-center mb-3">
              <ChefHat className="w-8 h-8" />
            </div>
            <div className="font-medium">Todo despachado</div>
            <div className="text-sm">Esperando nuevas rondas</div>
          </div>
        )}
      </div>
    </div>
  );
}
