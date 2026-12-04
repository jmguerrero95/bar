import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  CheckCircle2,
  MessageCircle,
  Plus,
  Search,
  Wine,
} from "lucide-react";
import { toast } from "sonner";
import type { BottleKeepStatus } from "@app/shared";
import api from "../../lib/api";
import { useBranch } from "../../lib/branch";
import { useSocketEvent } from "../../lib/socket";
import { triggerHaptic } from "../../lib/haptics";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Modal } from "../../components/ui/Modal";
import { PageLoader } from "../../components/ui/Skeleton";

interface ProductOption {
  id: string;
  name: string;
  trackBottleCount?: boolean;
}

interface BottleKeepRow {
  id: string;
  code: string;
  customerName: string;
  customerPhone: string;
  remainingPct: number;
  remainingDesc: string | null;
  status: BottleKeepStatus;
  isExpired: boolean;
  expiresAt: string;
  storedAt: string;
  retrievedAt: string | null;
  notes: string | null;
  product: { id: string; name: string };
  storedBy: { id: string; name: string };
  retrievedBy?: { id: string; name: string } | null;
}

const STATUS_META: Record<
  BottleKeepStatus,
  { label: string; tone: "info" | "success" | "warning" | "danger" }
> = {
  STORED: { label: "En Custodia", tone: "info" },
  RETRIEVED: { label: "Entregada", tone: "success" },
  EXPIRED: { label: "Vencida", tone: "warning" },
  DISCARDED: { label: "Descartada", tone: "danger" },
};

export default function BottleKeepPage() {
  const { activeBranchId } = useBranch();
  const [rows, setRows] = useState<BottleKeepRow[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("STORED");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [productId, setProductId] = useState("");
  const [remainingPct, setRemainingPct] = useState(50);
  const [expiryDays, setExpiryDays] = useState("30");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());

      const [bkRes, catRes] = await Promise.all([
        api.get(`/bottle-keeps?${params.toString()}`),
        api.get("/catalog"),
      ]);
      setRows((bkRes.data ?? []) as BottleKeepRow[]);
      const cats = (catRes.data ?? []) as { products: ProductOption[] }[];
      const allProds = cats.flatMap((c) => c.products);
      const bottles = allProds.filter((p) => p.trackBottleCount);
      const list = bottles.length > 0 ? bottles : allProds;
      setProducts(list);
      if (!productId && list[0]) setProductId(list[0].id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error cargando botellas guardadas");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, productId]);

  useEffect(() => {
    void loadData();
  }, [loadData, activeBranchId]);

  useSocketEvent("bottle_keep:updated", () => void loadData());

  async function submitBottle() {
    if (!customerName.trim() || !customerPhone.trim() || !productId) {
      toast.error("Completa cliente, celular y botella");
      return;
    }
    setSaving(true);
    try {
      const res = await api.post("/bottle-keeps", {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        productId,
        remainingPct,
        expiryDays: Math.min(180, Math.max(1, Math.trunc(Number(expiryDays) || 30))),
        notes: notes.trim() || undefined,
      });
      const created = res.data as { code: string };
      triggerHaptic("success");
      toast.success(`Botella guardada bajo código ${created.code}`);
      setModalOpen(false);
      setCustomerName("");
      setCustomerPhone("");
      setNotes("");
      await loadData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la botella");
    } finally {
      setSaving(false);
    }
  }

  async function retrieveBottle(row: BottleKeepRow) {
    try {
      await api.post(`/bottle-keeps/${row.id}/retrieve`, {});
      triggerHaptic("success");
      toast.success(`Botella ${row.code} entregada a ${row.customerName}`);
      await loadData();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo entregar la botella");
    }
  }

  function buildWhatsAppReceipt(row: BottleKeepRow): string {
    const digits = row.customerPhone.replace(/\D/g, "");
    const normalized = digits.startsWith("57") ? digits : `57${digits}`;
    const expStr = new Date(row.expiresAt).toLocaleDateString("es-CO", {
      timeZone: "America/Bogota",
    });
    const msg = encodeURIComponent(
      `Hola ${row.customerName}, tu botella ${row.product.name} (${row.remainingPct}% restante) quedó guardada con el código ${row.code}. Válida hasta ${expStr}. ¡Presenta este mensaje al regresar!`,
    );
    return `https://wa.me/${normalized}?text=${msg}`;
  }

  if (loading) return <PageLoader variant="list" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight font-display flex items-center gap-2">
            <Archive className="w-6 h-6 text-amber-500" />
            Guarda de Botellas (Bottle Keep)
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Custodia segura de botellas de clientes VIP con código único, nivel restante y comprobante por WhatsApp.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="w-4 h-4" />
          Guardar Botella
        </Button>
      </div>

      <Card className="p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar código BK-XXXX, cliente o celular..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
        >
          <option value="STORED">En Custodia</option>
          <option value="RETRIEVED">Entregadas</option>
          <option value="EXPIRED">Vencidas</option>
          <option value="">Todas</option>
        </select>
      </Card>

      {rows.length === 0 ? (
        <Card className="p-10 text-center space-y-2">
          <Wine className="w-8 h-8 text-amber-500 mx-auto" />
          <div className="font-semibold">Sin botellas en este filtro</div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Guarda botellas sin terminar de clientes VIP para que regresen al local y sigan consumiendo.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {rows.map((r) => {
            const st = STATUS_META[r.status];
            return (
              <Card key={r.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-base text-amber-500">
                        {r.code}
                      </span>
                      <Badge tone={r.isExpired ? "warning" : st.tone}>
                        {r.isExpired ? "Vencida" : st.label}
                      </Badge>
                    </div>
                    <div className="font-bold text-base mt-1">{r.product.name}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      Cliente: <strong>{r.customerName}</strong> · {r.customerPhone}
                    </div>
                  </div>
                  <div className="text-right text-xs tabular-nums">
                    <div className="text-zinc-500">Restante</div>
                    <div className="text-lg font-bold text-emerald-500">
                      {r.remainingPct}%
                    </div>
                  </div>
                </div>

                <div className="h-2 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-500"
                    style={{ width: `${r.remainingPct}%` }}
                  />
                </div>

                <div className="text-[11px] text-zinc-500 flex flex-wrap gap-3">
                  <span>Guardó: {r.storedBy.name}</span>
                  <span>
                    Vence:{" "}
                    {new Date(r.expiresAt).toLocaleDateString("es-CO", {
                      timeZone: "America/Bogota",
                    })}
                  </span>
                  {r.retrievedBy && (
                    <span>Entregó: {r.retrievedBy.name}</span>
                  )}
                </div>

                {r.notes && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">{r.notes}</p>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href={buildWhatsAppReceipt(r)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Enviar Ticket WhatsApp
                  </a>
                  {r.status === "STORED" && !r.isExpired && (
                    <Button size="sm" onClick={() => retrieveBottle(r)}>
                      <CheckCircle2 className="w-4 h-4" />
                      Entregar al Cliente
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Guardar Botella en Custodia"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Nombre cliente *</label>
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Ej. Andrés Restrepo"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">WhatsApp / Celular *</label>
              <input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="3001234567"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-zinc-500 mb-1">Botella *</label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-zinc-500 mb-1">
              Contenido restante estimado ({remainingPct}%)
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[25, 50, 75, 90].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setRemainingPct(pct)}
                  className={`min-h-10 rounded-lg font-bold text-xs border transition ${
                    remainingPct === pct
                      ? "bg-amber-500 text-slate-950 border-amber-500"
                      : "bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-700"
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-zinc-500 mb-1">Vigencia en custodia (días)</label>
            <input
              type="number"
              min={1}
              max={180}
              value={expiryDays}
              onChange={(e) => setExpiryDays(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-500 mb-1">Observaciones (opcional)</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Sellada con precinto #42"
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={submitBottle} disabled={saving}>
              {saving ? "Guardando..." : "Generar Código BK"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
