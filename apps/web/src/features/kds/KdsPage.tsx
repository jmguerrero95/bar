import { useEffect, useState, useRef, useCallback } from "react";
import { useAuth } from "../../lib/auth";
import { useSocket } from "../../hooks/useSocket";
import api from "../../lib/api";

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
  items: KdsItem[];
  sentAt: string;
}

function elapsedColor(sentAt: string): string {
  const diff = (Date.now() - new Date(sentAt).getTime()) / 60000;
  if (diff < 5) return "border-emerald-500";
  if (diff < 10) return "border-amber-500";
  return "border-red-500";
}

function elapsed(sentAt: string): string {
  const diff = Math.floor((Date.now() - new Date(sentAt).getTime()) / 1000);
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function KdsPage() {
  const { token } = useAuth();
  const [queue, setQueue] = useState<KdsGroup[]>([]);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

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

  useSocket(token, (event) => {
    if (event === "kds:round_created") {
      fetchQueue();
      playBeep();
    } else if (event === "kds:item_ready") {
      fetchQueue();
    } else if (event === "reconnect") {
      fetchQueue();
    }
  });

  // Wake lock
  useEffect(() => {
    async function request() {
      try {
        if ("wakeLock" in navigator) {
          wakeLockRef.current = await navigator.wakeLock.request("screen");
        }
      } catch {
        /* ignore */
      }
    }
    request();
    return () => {
      wakeLockRef.current?.release().catch(() => {});
    };
  }, []);

  function unlockAudio() {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext();
    }
    audioCtxRef.current.resume().then(() => setAudioUnlocked(true));
  }

  function playBeep() {
    if (!audioUnlocked || !audioCtxRef.current) return;
    const ctx = audioCtxRef.current;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.3;
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
  }

  async function markRoundReady(g: KdsGroup) {
    try {
      await api.patch("/kds/rounds/ready", {
        orderId: g.orderId,
        roundNumber: g.roundNumber,
      });
      fetchQueue();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Error");
    }
  }

  async function markItemReady(itemId: string) {
    try {
      await api.patch(`/kds/items/${itemId}/ready`);
      fetchQueue();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Error");
    }
  }

  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-3">
      <div className="flex items-center justify-between mb-3">
        <h1 className="text-xl font-bold">KDS Barra</h1>
        {!audioUnlocked && (
          <button
            onClick={unlockAudio}
            className="px-3 py-1 rounded bg-amber-600 text-sm min-h-8"
          >
            Activar sonido
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {queue.map((g) => (
          <div
            key={`${g.orderId}-${g.roundNumber}`}
            className={`bg-slate-900 border-2 ${elapsedColor(g.sentAt)} rounded-xl p-3`}
          >
            <div className="flex justify-between items-center mb-2">
              <div>
                <div className="font-bold">
                  {g.tableName} · #{g.orderNumber}
                </div>
                <div className="text-xs text-slate-400">
                  {g.waiterName} · R{g.roundNumber}
                </div>
              </div>
              <div className="text-sm font-mono">{elapsed(g.sentAt)}</div>
            </div>
            <ul className="space-y-1 mb-3">
              {g.items.map((it) => (
                <li
                  key={it.id}
                  className={`flex items-center justify-between text-sm ${
                    it.status === "READY" ? "opacity-50 line-through" : ""
                  }`}
                >
                  <span>
                    {it.quantity}× {it.productName}
                    {it.notes ? ` (${it.notes})` : ""}
                  </span>
                  {it.status === "PENDING" && (
                    <button
                      onClick={() => markItemReady(it.id)}
                      className="text-xs px-2 py-1 rounded bg-slate-800 min-h-8"
                    >
                      Listo
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <button
              onClick={() => markRoundReady(g)}
              className="w-full py-2 rounded bg-green-600 hover:bg-green-500 font-semibold min-h-12"
            >
              Listo (ronda)
            </button>
          </div>
        ))}
        {queue.length === 0 && (
          <div className="col-span-full text-center text-slate-500 py-10">
            Sin pedidos pendientes
          </div>
        )}
      </div>
    </div>
  );
}