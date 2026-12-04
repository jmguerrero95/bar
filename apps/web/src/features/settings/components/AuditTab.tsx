import { USER_ROLE_LABELS } from "../../../lib/labels";
import { formatCop } from "../../../lib/utils";
import { Card } from "../../../components/ui/Card";
import type { AuditEntry } from "./types";

const AUDIT_ACTION_LABELS: Record<string, string> = {
  USER_CREATED: "Integrante creado",
  USER_UPDATED: "Integrante actualizado",
  USER_ACTIVATED: "Integrante activado",
  USER_DEACTIVATED: "Integrante desactivado",
  USER_ROLE_CHANGED: "Rol actualizado",
  PIN_CHANGED: "PIN actualizado",
  PASSWORD_CHANGED: "Contraseña actualizada",
  TABLE_CREATED: "Mesa creada",
  TABLE_UPDATED: "Mesa actualizada",
  TABLE_ACTIVATED: "Mesa activada",
  TABLE_DEACTIVATED: "Mesa desactivada",
  PRODUCT_PRICE_CHANGED: "Precio actualizado",
  ORDER_DISCOUNT_APPLIED: "Descuento aplicado",
  BRANCH_CREATED: "Sede creada",
  BRANCH_UPDATED: "Sede actualizada",
  CASH_REGISTER_CREATED: "Caja creada",
  CASH_REGISTER_UPDATED: "Caja actualizada",
  STATION_CREATED: "Estación creada",
  STATION_UPDATED: "Estación actualizada",
  PRINTER_CREATED: "Impresora creada",
  PRINTER_UPDATED: "Impresora actualizada",
  PRINTER_DELETED: "Impresora eliminada",
  PRINT_AGENT_TOKEN_GENERATED: "Token de agente generado",
  BRANCH_PRODUCT_UPDATED: "Producto local actualizado",
  PURCHASE_RECORDED: "Compra a proveedor registrada",
  DIAN_CONFIG_UPDATED: "Configuración DIAN actualizada",
  DIAN_CREDIT_NOTE_ISSUED: "Nota Crédito DIAN emitida",
  COVER_EMITTED: "Cover emitido en taquilla",
  COVER_REDEEMED: "Cover redimido en consumo",
  TELEGRAM_CONFIG_UPDATED: "Configuración de Telegram actualizada",
  VIP_PENALTY_APPLIED: "Penalidad consumo mínimo aplicada",
  VIP_PENALTY_WAIVED: "Penalidad VIP exonerada",
  PROMOTER_CREATED: "Promotor RRPP creado",
  PROMOTER_UPDATED: "Promotor RRPP actualizado",
};

const AUDIT_ENTITY_LABELS: Record<string, string> = {
  User: "Equipo",
  Table: "Mesa",
  Product: "Producto",
  Order: "Comanda",
  Branch: "Sede",
  CashRegister: "Caja",
  Station: "Estación",
  Printer: "Impresora",
  BranchProduct: "Catálogo local",
  PurchaseInvoice: "Compra",
  Tenant: "Local",
  CoverTicket: "Cover Taquilla",
  Promoter: "Promotor RRPP",
};

function metaString(meta: Record<string, unknown> | null, key: string): string | null {
  if (!meta) return null;
  const value = meta[key];
  return typeof value === "string" ? value : null;
}

function metaNumber(meta: Record<string, unknown> | null, key: string): number | null {
  if (!meta) return null;
  const value = meta[key];
  return typeof value === "number" ? value : null;
}

function metaBoolean(meta: Record<string, unknown> | null, key: string): boolean | null {
  if (!meta) return null;
  const value = meta[key];
  return typeof value === "boolean" ? value : null;
}

function auditDetail(entry: AuditEntry): string {
  const meta = entry.metadata;

  if (entry.action === "PRODUCT_PRICE_CHANGED") {
    const name = metaString(meta, "name") ?? "Producto";
    const from = metaNumber(meta, "from");
    const to = metaNumber(meta, "to");
    return `${name}: ${from !== null ? formatCop(from) : "—"} → ${to !== null ? formatCop(to) : "—"}`;
  }

  if (entry.action === "USER_ROLE_CHANGED") {
    const from = metaString(meta, "from");
    const to = metaString(meta, "to");
    return `${from ? (USER_ROLE_LABELS[from] ?? from) : "—"} → ${to ? (USER_ROLE_LABELS[to] ?? to) : "—"}`;
  }

  if (entry.action === "ORDER_DISCOUNT_APPLIED") {
    const orderNumber = metaNumber(meta, "orderNumber");
    const discountCop = metaNumber(meta, "discountCop");
    const reason = metaString(meta, "reason");
    const authorizedByName = metaString(meta, "authorizedByName");
    const parts = [
      orderNumber !== null ? `Comanda #${orderNumber}` : "Comanda",
      discountCop !== null ? formatCop(discountCop) : "—",
      authorizedByName ? `autorizó ${authorizedByName}` : null,
      reason ? `motivo: ${reason}` : null,
    ].filter((part): part is string => Boolean(part));
    return parts.join(" · ");
  }

  if (entry.action === "PIN_CHANGED") {
    return metaBoolean(meta, "cleared") ? "PIN eliminado" : "PIN asignado";
  }

  if (entry.entity === "Table") {
    const name = metaString(meta, "name") ?? "Mesa";
    const zone = metaString(meta, "zone");
    return zone ? `${name} · ${zone}` : name;
  }

  const name = metaString(meta, "name");
  const username = metaString(meta, "username");
  const branchName = metaString(meta, "branchName");
  if (name && username) return `${name} (${username})`;
  if (name) return name;
  if (branchName) return branchName;
  if (username) return username;
  return "—";
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function AuditTab({ audit }: { audit: AuditEntry[] }) {
  return (
    <Card className="p-4 space-y-3">
      <div>
        <h2 className="font-semibold">Auditoría</h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Últimos {audit.length} eventos del local (hora Colombia)
        </p>
      </div>

      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs uppercase text-zinc-500 dark:text-zinc-400">
              <th className="text-left py-2">Acción</th>
              <th className="text-left py-2">Responsable</th>
              <th className="text-left py-2">Fecha y hora</th>
              <th className="text-left py-2">Detalle</th>
            </tr>
          </thead>
          <tbody>
            {audit.length === 0 && (
              <tr>
                <td colSpan={4} className="py-6 text-center text-zinc-500 dark:text-zinc-400">
                  Sin eventos registrados
                </td>
              </tr>
            )}
            {audit.map((entry) => (
              <tr key={entry.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-2.5">
                  <span className="font-medium">
                    {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                  </span>
                  <div className="text-[11px] text-zinc-400">
                    {AUDIT_ENTITY_LABELS[entry.entity] ?? entry.entity}
                  </div>
                </td>
                <td className="py-2.5">
                  {entry.user ? (
                    <span>
                      {entry.user.name}
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        {" "}
                        · {USER_ROLE_LABELS[entry.user.role] ?? entry.user.role}
                      </span>
                    </span>
                  ) : (
                    <span className="text-zinc-400">Sistema</span>
                  )}
                </td>
                <td className="py-2.5 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                  {formatDateTime(entry.createdAt)}
                </td>
                <td className="py-2.5 text-xs text-zinc-600 dark:text-zinc-300">
                  {auditDetail(entry)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="md:hidden space-y-3">
        {audit.length === 0 && (
          <div className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Sin eventos registrados
          </div>
        )}
        {audit.map((entry) => (
          <div
            key={entry.id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="font-medium text-sm">
                {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
              </span>
              <span className="text-[11px] text-zinc-400 tabular-nums">
                {formatDateTime(entry.createdAt)}
              </span>
            </div>
            <div className="text-xs text-zinc-600 dark:text-zinc-300">{auditDetail(entry)}</div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              {entry.user ? `${entry.user.name} · ${USER_ROLE_LABELS[entry.user.role] ?? entry.user.role}` : "Sistema"}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
