import { useState } from "react";
import { Crown, MapPin, Pencil, Plus, Power, Printer, QrCode } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useAuth } from "../../../lib/auth";
import { useBranch } from "../../../lib/branch";
import { formatCop } from "../../../lib/utils";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Modal } from "../../../components/ui/Modal";
import { DEFAULT_ZONES, INPUT_CLASS, type ManagedTable } from "./types";

interface TableQrCard {
  id: string;
  name: string;
  number: number;
  zone: string;
  url: string;
  qrDataUrl: string;
}

export function TablesTab({
  tables,
  onChanged,
}: {
  tables: ManagedTable[];
  onChanged: () => Promise<void>;
}) {
  const { user, hasFeature } = useAuth();
  const nightclubEnabled = hasFeature("nightclub");
  const { activeBranch } = useBranch();
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [editingTable, setEditingTable] = useState<ManagedTable | null>(null);
  const [tableForm, setTableForm] = useState({
    name: "",
    number: "",
    capacity: "4",
    zone: "Salón Principal",
    isVip: false,
    minConsumptionCop: "0",
    depositCop: "0",
  });
  const [savingTable, setSavingTable] = useState(false);
  const [qrModalCards, setQrModalCards] = useState<TableQrCard[] | null>(null);
  const [generatingQr, setGeneratingQr] = useState(false);

  const nextTableNumber = tables.reduce((max, t) => Math.max(max, t.number), 0) + 1;
  const zoneSuggestions = Array.from(
    new Set([
      ...tables.map((t) => t.zone),
      ...DEFAULT_ZONES.filter((z) => nightclubEnabled || z.toUpperCase() !== "VIP"),
    ]),
  );
  const zones = Array.from(new Set(tables.map((t) => t.zone))).sort((a, b) => {
    if (a === "Salón Principal") return -1;
    if (b === "Salón Principal") return 1;
    return a.localeCompare(b);
  });

  function openCreateTable() {
    setEditingTable(null);
    setTableForm({
      name: `Mesa ${nextTableNumber}`,
      number: String(nextTableNumber),
      capacity: "4",
      zone: zones[0] ?? "Salón Principal",
      isVip: false,
      minConsumptionCop: "0",
      depositCop: "0",
    });
    setTableModalOpen(true);
  }

  function openEditTable(table: ManagedTable) {
    setEditingTable(table);
    setTableForm({
      name: table.name,
      number: String(table.number),
      capacity: String(table.capacity),
      zone: table.zone,
      isVip: Boolean(table.isVip),
      minConsumptionCop: String(table.minConsumptionCop ?? 0),
      depositCop: String(table.depositCop ?? 0),
    });
    setTableModalOpen(true);
  }

  async function saveTable() {
    const name = tableForm.name.trim();
    const zone = tableForm.zone.trim();
    const number = Number(tableForm.number);
    const capacity = Number(tableForm.capacity);
    const minConsumptionCop = tableForm.isVip
      ? Math.max(0, Math.trunc(Number(tableForm.minConsumptionCop) || 0))
      : 0;
    const depositCop = tableForm.isVip
      ? Math.max(0, Math.trunc(Number(tableForm.depositCop) || 0))
      : 0;

    if (name.length < 1) {
      toast.error("El nombre de la mesa es obligatorio");
      return;
    }
    if (!Number.isInteger(number) || number < 1) {
      toast.error("El número de mesa debe ser mayor o igual a 1");
      return;
    }
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) {
      toast.error("La capacidad debe estar entre 1 y 50 personas");
      return;
    }
    if (zone.length < 1) {
      toast.error("La zona es obligatoria");
      return;
    }

    setSavingTable(true);
    try {
      const payload = {
        name,
        number,
        capacity,
        zone,
        isVip: tableForm.isVip,
        minConsumptionCop,
        depositCop,
      };
      if (editingTable) {
        await api.patch(`/tables/${editingTable.id}`, payload);
        toast.success("Mesa actualizada");
      } else {
        await api.post("/tables", payload);
        toast.success("Mesa creada");
      }
      setTableModalOpen(false);
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la mesa");
    } finally {
      setSavingTable(false);
    }
  }

  async function openQrSheet() {
    const slug = user?.tenantSlug || "la-33";
    const branchCode = activeBranch?.code || "principal";
    const origin = window.location.origin;
    const activeTables = tables.filter((t) => t.isActive);
    if (activeTables.length === 0) {
      toast.error("No hay mesas activas para generar códigos QR");
      return;
    }
    setGeneratingQr(true);
    try {
      const cards = await Promise.all(
        activeTables.map(async (t) => {
          const url = `${origin}/m/${encodeURIComponent(slug)}/${encodeURIComponent(branchCode)}?mesa=${t.number}`;
          const qrDataUrl = await QRCode.toDataURL(url, { width: 220, margin: 1 });
          return {
            id: t.id,
            name: t.name,
            number: t.number,
            zone: t.zone,
            url,
            qrDataUrl,
          };
        }),
      );
      setQrModalCards(cards);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error generando códigos QR");
    } finally {
      setGeneratingQr(false);
    }
  }

  async function toggleTable(table: ManagedTable) {
    try {
      await api.patch(`/tables/${table.id}`, { isActive: !table.isActive });
      toast.success(table.isActive ? "Mesa desactivada" : "Mesa activada");
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar la mesa");
    }
  }

  return (
    <>
      <div className="space-y-4">
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Mesas y Zonas</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {tables.length} mesa(s) en {zones.length} zona(s)
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={openQrSheet} disabled={generatingQr}>
                <QrCode className="w-4 h-4" />
                {generatingQr ? "Generando..." : "Descargar QRs de Mesas"}
              </Button>
              <Button onClick={openCreateTable}>
                <Plus className="w-4 h-4" />
                Nueva mesa
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {zones.map((zone) => {
              const zoneTables = tables.filter((t) => t.zone === zone);
              const activeCount = zoneTables.filter((t) => t.isActive).length;
              return (
                <div
                  key={zone}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-zinc-900 px-3 py-1.5 text-xs"
                >
                  <MapPin className="w-3.5 h-3.5 text-amber-500" />
                  <span className="font-medium">{zone}</span>
                  <span className="text-zinc-500 dark:text-zinc-400">
                    {activeCount}/{zoneTables.length} activas
                  </span>
                </div>
              );
            })}
          </div>
        </Card>

        {zones.map((zone) => {
          const zoneTables = tables.filter((t) => t.zone === zone);
          return (
            <Card key={zone} className="p-4 space-y-3">
              <h3 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                {zone}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {zoneTables.map((table) => (
                  <div
                    key={table.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                          <span>{table.name}</span>
                          {table.isVip && (
                            <Badge tone="warning">
                              <Crown className="w-3 h-3" />
                              VIP
                            </Badge>
                          )}
                          <span className="text-xs text-zinc-500 dark:text-zinc-400">
                            #{table.number}
                          </span>
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">
                          Capacidad {table.capacity} · {table.zone}
                        </div>
                        {table.isVip && (table.minConsumptionCop ?? 0) > 0 && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                            Mínimo: {formatCop(table.minConsumptionCop ?? 0)}
                            {(table.depositCop ?? 0) > 0
                              ? ` · Reserva: ${formatCop(table.depositCop ?? 0)}`
                              : ""}
                          </div>
                        )}
                      </div>
                      <Badge tone={table.isActive ? "success" : "danger"}>
                        {table.isActive ? "Activa" : "Inactiva"}
                      </Badge>
                    </div>
                    {table.hasOpenOrder && (
                      <div className="text-xs text-amber-600 dark:text-amber-400">
                        Con comanda abierta · {formatCop(table.totalCop - table.paidCop)}
                      </div>
                    )}
                    <div className="flex gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => openEditTable(table)}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Editar
                      </Button>
                      <Button
                        variant={table.isActive ? "ghost" : "secondary"}
                        size="sm"
                        className="flex-1"
                        onClick={() => toggleTable(table)}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {table.isActive ? "Desactivar" : "Activar"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>

      <Modal
        open={tableModalOpen}
        onClose={() => setTableModalOpen(false)}
        title={editingTable ? "Editar mesa" : "Nueva mesa"}
        className="max-w-lg"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Nombre</label>
            <input
              className={INPUT_CLASS}
              value={tableForm.name}
              onChange={(e) => setTableForm({ ...tableForm, name: e.target.value })}
              placeholder="Ej. Mesa 11"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Número</label>
              <input
                type="number"
                className={INPUT_CLASS}
                value={tableForm.number}
                onChange={(e) => setTableForm({ ...tableForm, number: e.target.value })}
                placeholder="11"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Capacidad</label>
              <input
                type="number"
                className={INPUT_CLASS}
                value={tableForm.capacity}
                onChange={(e) => setTableForm({ ...tableForm, capacity: e.target.value })}
                placeholder="4"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Zona</label>
            <input
              className={INPUT_CLASS}
              value={tableForm.zone}
              onChange={(e) => setTableForm({ ...tableForm, zone: e.target.value })}
              placeholder="Salón Principal"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {zoneSuggestions.map((zone) => (
                <button
                  key={zone}
                  type="button"
                  onClick={() => setTableForm({ ...tableForm, zone })}
                  className={`px-2.5 py-1 rounded-lg text-xs border transition ${
                    tableForm.zone === zone
                      ? "border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "border-slate-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 hover:border-slate-300"
                  }`}
                >
                  {zone}
                </button>
              ))}
            </div>
          </div>

          {nightclubEnabled && (
            <div className="rounded-xl p-3 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-medium flex items-center gap-1.5">
                    <Crown className="w-4 h-4 text-amber-500" />
                    Es Palco VIP (Consumo mínimo)
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Exige consumo mínimo pactado antes de cerrar o emitir pre-cuenta.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setTableForm((prev) => ({ ...prev, isVip: !prev.isVip }))
                  }
                  aria-label="Activar palco VIP"
                  className={`relative w-10 h-5 rounded-full transition shrink-0 ${
                    tableForm.isVip ? "bg-amber-500" : "bg-slate-300 dark:bg-zinc-700"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${
                      tableForm.isVip ? "left-5" : "left-0.5"
                    }`}
                  />
                </button>
              </div>

              {tableForm.isVip && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-200 dark:border-zinc-800">
                  <div>
                    <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                      Consumo mínimo (COP)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      className={INPUT_CLASS}
                      value={tableForm.minConsumptionCop}
                      onChange={(e) =>
                        setTableForm({ ...tableForm, minConsumptionCop: e.target.value })
                      }
                      placeholder="1500000"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">
                      Abono / Reserva previa (COP)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      className={INPUT_CLASS}
                      value={tableForm.depositCop}
                      onChange={(e) =>
                        setTableForm({ ...tableForm, depositCop: e.target.value })
                      }
                      placeholder="300000"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setTableModalOpen(false)}
              disabled={savingTable}
            >
              Cancelar
            </Button>
            <Button className="flex-1" onClick={saveTable} disabled={savingTable}>
              {savingTable ? "Guardando..." : editingTable ? "Guardar cambios" : "Crear mesa"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!qrModalCards}
        onClose={() => setQrModalCards(null)}
        title="Códigos QR · Menú Digital por Mesa"
        className="max-w-3xl"
      >
        {qrModalCards && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">
                Imprime o guarda en PDF estas tarjetas para acrílicos o stickers en cada mesa.
              </div>
              <Button
                size="sm"
                onClick={() => {
                  delete document.body.dataset.printMode;
                  window.print();
                }}
              >
                <Printer className="w-4 h-4" />
                Imprimir / Guardar PDF
              </Button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[65vh] overflow-y-auto print:max-h-none print:overflow-visible">
              {qrModalCards.map((card) => (
                <div
                  key={card.id}
                  className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 text-center space-y-1.5 print-card"
                >
                  <div className="text-[11px] uppercase tracking-wider text-amber-600 dark:text-amber-400 font-bold">
                    {user?.tenantName ?? "Bar"} · {card.zone}
                  </div>
                  <div className="font-bold text-sm">{card.name}</div>
                  <img
                    src={card.qrDataUrl}
                    alt={`QR ${card.name}`}
                    className="w-32 h-32 mx-auto rounded bg-white p-1"
                  />
                  <div className="text-[10px] text-zinc-500">
                    Escanea para ver la carta
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
