import { useCallback, useEffect, useState } from "react";
import {
  Copy,
  KeyRound,
  Pencil,
  Plus,
  Printer,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import api from "../../../lib/api";
import { useBranch } from "../../../lib/branch";
import { useSocketEvent } from "../../../lib/socket";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card } from "../../../components/ui/Card";
import { Modal } from "../../../components/ui/Modal";
import { INPUT_CLASS } from "./types";

interface StationRef {
  id: string;
  name: string;
  key: string;
}

interface PrinterRow {
  id: string;
  name: string;
  type: "NETWORK" | "USB" | "BROWSER";
  host: string | null;
  port: number;
  widthMm: number;
  role: "CASHIER" | "STATION";
  stationId: string | null;
  station: StationRef | null;
  openCashDrawer: boolean;
  isActive: boolean;
}

interface PrintJobRow {
  id: string;
  kind: string;
  status: "PENDING" | "SENT" | "PRINTED" | "FAILED";
  error: string | null;
  createdAt: string;
  printer: { id: string; name: string } | null;
}

const JOB_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendiente",
  SENT: "Enviado",
  PRINTED: "Impreso",
  FAILED: "Fallido",
};

const KIND_LABELS: Record<string, string> = {
  STATION_TICKET: "Comanda",
  PRECHECK: "Pre-cuenta",
  RECEIPT: "Recibo",
  Z_REPORT: "Cierre Z",
  TEST: "Prueba",
  COVER_TICKET: "Cover QR",
};

export function PrintersTab({ onAuditRefresh }: { onAuditRefresh: () => Promise<void> }) {
  const { activeBranchId, activeBranch } = useBranch();
  const [agentOnline, setAgentOnline] = useState(false);
  const [printers, setPrinters] = useState<PrinterRow[]>([]);
  const [recentJobs, setRecentJobs] = useState<PrintJobRow[]>([]);
  const [stations, setStations] = useState<StationRef[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PrinterRow | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<"NETWORK" | "USB" | "BROWSER">("NETWORK");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("9100");
  const [widthMm, setWidthMm] = useState("80");
  const [role, setRole] = useState<"CASHIER" | "STATION">("CASHIER");
  const [stationId, setStationId] = useState("");
  const [openCashDrawer, setOpenCashDrawer] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [generatedToken, setGeneratedToken] = useState<{
    branchId: string;
    branchName: string;
    token: string;
  } | null>(null);
  const [generatingToken, setGeneratingToken] = useState(false);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<PrinterRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadExtendedJobs() {
    setLoadingJobs(true);
    try {
      const res = await api.get("/printers/jobs?limit=30");
      setRecentJobs(res.data ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cargar el historial");
    } finally {
      setLoadingJobs(false);
    }
  }

  const load = useCallback(async () => {
    try {
      const [prRes, stRes] = await Promise.all([
        api.get("/printers"),
        api.get("/stations"),
      ]);
      setAgentOnline(Boolean(prRes.data?.agentOnline));
      setPrinters(prRes.data?.printers ?? []);
      setRecentJobs(prRes.data?.recentJobs ?? []);
      setStations(stRes.data ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron cargar las impresoras");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, activeBranchId]);

  useSocketEvent("printer:status", (payload) => {
    const p = payload as { branchId?: string; online?: boolean } | null;
    if (!p || p.branchId === activeBranchId) {
      setAgentOnline(Boolean(p?.online));
    }
  });

  useSocketEvent("print:ack", () => {
    void load();
  });

  function openCreate() {
    setEditing(null);
    setName("");
    setType("NETWORK");
    setHost("192.168.1.50");
    setPort("9100");
    setWidthMm("80");
    setRole("CASHIER");
    setStationId(stations[0]?.id ?? "");
    setOpenCashDrawer(false);
    setModalOpen(true);
  }

  function openEdit(p: PrinterRow) {
    setEditing(p);
    setName(p.name);
    setType(p.type);
    setHost(p.host ?? "");
    setPort(String(p.port));
    setWidthMm(String(p.widthMm));
    setRole(p.role);
    setStationId(p.stationId ?? stations[0]?.id ?? "");
    setOpenCashDrawer(p.openCashDrawer);
    setModalOpen(true);
  }

  async function savePrinter() {
    if (name.trim().length < 2) {
      toast.error("Ingresa un nombre para la impresora");
      return;
    }
    if (type === "NETWORK" && !host.trim()) {
      toast.error("Ingresa la dirección IP o host de la impresora de red");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        type,
        host: type === "NETWORK" ? host.trim() : null,
        port: Number(port) || 9100,
        widthMm: Number(widthMm) || 80,
        role,
        stationId: role === "STATION" ? stationId || null : null,
        openCashDrawer: role === "CASHIER" ? openCashDrawer : false,
      };
      if (editing) {
        await api.patch(`/printers/${editing.id}`, payload);
        toast.success("Impresora actualizada");
      } else {
        await api.post("/printers", payload);
        toast.success("Impresora creada");
      }
      setModalOpen(false);
      await Promise.all([load(), onAuditRefresh()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la impresora");
    } finally {
      setSaving(false);
    }
  }

  async function removePrinter(p: PrinterRow) {
    setDeleting(true);
    try {
      await api.delete(`/printers/${p.id}`);
      toast.success("Impresora eliminada");
      setConfirmDelete(null);
      await Promise.all([load(), onAuditRefresh()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo eliminar la impresora");
    } finally {
      setDeleting(false);
    }
  }

  async function testPrinter(p: PrinterRow) {
    setTestingId(p.id);
    try {
      await api.post(`/printers/${p.id}/test`);
      toast.success("Prueba enviada al agente de impresión");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo imprimir prueba");
    } finally {
      setTestingId(null);
    }
  }

  async function generateAgentToken() {
    if (!activeBranchId) return;
    setGeneratingToken(true);
    try {
      const res = await api.post(`/branches/${activeBranchId}/print-agent-token`);
      setGeneratedToken(res.data);
      await onAuditRefresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo generar el token");
    } finally {
      setGeneratingToken(false);
    }
  }

  async function copyEnvSnippet() {
    if (!generatedToken) return;
    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8088";
    const snippet = [
      `API_URL=${origin}`,
      `BRANCH_ID=${generatedToken.branchId}`,
      `AGENT_TOKEN=${generatedToken.token}`,
      `DRY_RUN=false`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(snippet);
      toast.success("Configuración .env copiada");
    } catch {
      toast.error("No se pudo copiar");
    }
  }

  return (
    <div className="space-y-5">
      <Card className="p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <Printer className="w-4 h-4 text-amber-500" />
              Impresoras Térmicas ESC/POS
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {activeBranch ? `Sede: ${activeBranch.name}` : "Sede actual"} · Conecta el agente local para imprimir tirillas y abrir cajón monedero.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                agentOnline
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
                  : "bg-slate-100 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 border-slate-200 dark:border-slate-800"
              }`}
            >
              {agentOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {agentOnline ? "Agente en línea" : "Agente desconectado"}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={generateAgentToken}
              disabled={generatingToken}
            >
              <KeyRound className="w-4 h-4" />
              {generatingToken ? "Generando..." : "Generar token de agente"}
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="w-4 h-4" />
              Nueva impresora
            </Button>
          </div>
        </div>

        {printers.length === 0 ? (
          <div className="text-sm text-zinc-500 dark:text-zinc-400 text-center py-6 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            No hay impresoras configuradas en esta sede. La impresión desde navegador sigue disponible en Pre-cuenta.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {printers.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold flex items-center gap-2 flex-wrap">
                      <span>{p.name}</span>
                      <Badge tone="neutral">{p.widthMm}mm</Badge>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {p.role === "CASHIER"
                        ? "Caja (pre-cuenta, recibo, cierre Z)"
                        : `Estación: ${p.station?.name ?? "Sin asignar"}`}
                    </div>
                  </div>
                  <Badge tone={p.isActive ? "success" : "danger"}>
                    {p.isActive ? "Activa" : "Inactiva"}
                  </Badge>
                </div>

                <div className="text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap gap-2">
                  <span>Tipo: {p.type === "NETWORK" ? "Red LAN" : p.type === "USB" ? "USB" : "Navegador"}</span>
                  {p.type === "NETWORK" && p.host && (
                    <span className="font-mono">
                      {p.host}:{p.port}
                    </span>
                  )}
                  {p.openCashDrawer && <Badge tone="info">Abre cajón</Badge>}
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {p.type !== "BROWSER" && p.isActive && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={testingId === p.id}
                      onClick={() => testPrinter(p)}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      {testingId === p.id ? "Enviando..." : "Probar impresión"}
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => openEdit(p)}>
                    <Pencil className="w-3.5 h-3.5" />
                    Editar
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(p)} aria-label={`Eliminar ${p.name}`}>
                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {recentJobs.length > 0 && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-sm">Trabajos de impresión recientes</h3>
            <Button
              variant="outline"
              size="sm"
              onClick={loadExtendedJobs}
              disabled={loadingJobs}
            >
              {loadingJobs ? "Cargando..." : "Ver últimos 30"}
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-zinc-500 dark:text-zinc-400 uppercase border-b border-slate-200 dark:border-slate-800">
                  <th className="text-left py-2 pr-2">Hora</th>
                  <th className="text-left py-2 px-2">Tipo</th>
                  <th className="text-left py-2 px-2">Impresora</th>
                  <th className="text-left py-2 px-2">Estado</th>
                  <th className="text-left py-2 pl-2">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {recentJobs.map((j) => (
                  <tr key={j.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-2 pr-2 tabular-nums whitespace-nowrap">
                      {new Date(j.createdAt).toLocaleTimeString("es-CO", { timeZone: "America/Bogota" })}
                    </td>
                    <td className="py-2 px-2">{KIND_LABELS[j.kind] ?? j.kind}</td>
                    <td className="py-2 px-2">{j.printer?.name ?? "—"}</td>
                    <td className="py-2 px-2">
                      <Badge
                        tone={
                          j.status === "PRINTED"
                            ? "success"
                            : j.status === "FAILED"
                              ? "danger"
                              : "warning"
                        }
                      >
                        {JOB_STATUS_LABELS[j.status] ?? j.status}
                      </Badge>
                    </td>
                    <td className="py-2 pl-2 text-zinc-500 dark:text-zinc-400">
                      {j.error ?? "OK"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Printer modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Editar impresora" : "Nueva impresora"}
        className="max-w-md"
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Nombre</label>
            <input
              className={INPUT_CLASS}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Caja Epson TM-T20"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Conexión</label>
              <select
                className={INPUT_CLASS}
                value={type}
                onChange={(e) => setType(e.target.value as PrinterRow["type"])}
              >
                <option value="NETWORK">Red LAN (TCP 9100)</option>
                <option value="USB" disabled={editing?.type !== "USB"}>
                  USB directo (Próximamente — usar Red LAN o Navegador)
                </option>
                <option value="BROWSER">Navegador (window.print)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Ancho papel</label>
              <select
                className={INPUT_CLASS}
                value={widthMm}
                onChange={(e) => setWidthMm(e.target.value)}
              >
                <option value="80">80mm (48 col)</option>
                <option value="58">58mm (32 col)</option>
              </select>
            </div>
          </div>

          {type === "NETWORK" && (
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">IP / Host</label>
                <input
                  className={INPUT_CLASS}
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="192.168.1.50"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Puerto</label>
                <input
                  type="number"
                  className={INPUT_CLASS}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Función</label>
            <select
              className={INPUT_CLASS}
              value={role}
              onChange={(e) => setRole(e.target.value as PrinterRow["role"])}
            >
              <option value="CASHIER">Caja (Pre-cuentas, recibos y cierres Z)</option>
              <option value="STATION">Estación KDS (Comandas automáticas)</option>
            </select>
          </div>

          {role === "STATION" && (
            <div>
              <label className="block text-xs text-zinc-500 dark:text-zinc-400 mb-1">Estación asociada</label>
              <select
                className={INPUT_CLASS}
                value={stationId}
                onChange={(e) => setStationId(e.target.value)}
              >
                {stations.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name} ({st.key})
                  </option>
                ))}
              </select>
            </div>
          )}

          {role === "CASHIER" && (
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={openCashDrawer}
                onChange={(e) => setOpenCashDrawer(e.target.checked)}
              />
              Abrir cajón monedero (pulso ESC p) al imprimir recibo / cierre Z
            </label>
          )}

          <div className="flex gap-2 pt-2">
            <Button variant="secondary" className="flex-1" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button className="flex-1" onClick={savePrinter} disabled={saving}>
              {saving ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* One-time agent token modal */}
      <Modal
        open={Boolean(generatedToken)}
        onClose={() => setGeneratedToken(null)}
        title="Token de Agente de Impresión"
        className="max-w-lg"
        closeOnBackdrop={false}
        closeOnEscape={false}
      >
        {generatedToken && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-600 dark:text-zinc-300">
              Guarda este token ahora: por seguridad no se volverá a mostrar. Pégalo en el archivo <code className="font-mono">.env</code> de <code className="font-mono">apps/print-agent</code> en el PC de caja de <strong>{generatedToken.branchName}</strong>.
            </p>
            <pre className="p-3 rounded-xl bg-slate-950 text-emerald-400 text-xs overflow-x-auto font-mono">
              {[
                `API_URL=${typeof window !== "undefined" ? window.location.origin : "http://localhost:8088"}`,
                `BRANCH_ID=${generatedToken.branchId}`,
                `AGENT_TOKEN=${generatedToken.token}`,
                `DRY_RUN=false`,
              ].join("\n")}
            </pre>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={copyEnvSnippet}>
                <Copy className="w-4 h-4" />
                Copiar .env
              </Button>
              <Button className="flex-1" onClick={() => setGeneratedToken(null)}>
                Entendido
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(confirmDelete)}
        onClose={() => {
          if (!deleting) setConfirmDelete(null);
        }}
        title="Eliminar impresora"
        className="max-w-sm"
        closeOnBackdrop={false}
        closeOnEscape={false}
      >
        {confirmDelete && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              ¿Seguro que deseas eliminar la impresora{" "}
              <strong className="text-slate-900 dark:text-white">{confirmDelete.name}</strong>? Los tickets futuros ya no se enviarán a este equipo.
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => setConfirmDelete(null)}
                disabled={deleting}
              >
                Cancelar
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                onClick={() => void removePrinter(confirmDelete)}
                disabled={deleting}
              >
                {deleting ? "Eliminando..." : "Eliminar"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
