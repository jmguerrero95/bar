import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { lockOrderRow } from "../../core/prisma/tx-lock.util";

export function computeOrderTotals(
  subtotalCop: number,
  discountCop: number,
  tipCop: number,
): { effectiveDiscount: number; effectiveTip: number; totalCop: number } {
  const effectiveDiscount = Math.min(discountCop, subtotalCop);
  const effectiveTip = subtotalCop === 0 ? 0 : tipCop;
  const totalCop = Math.max(0, subtotalCop - effectiveDiscount) + effectiveTip;
  return { effectiveDiscount, effectiveTip, totalCop };
}

export function sumActiveOrderItemsCop(
  items: { status: string; totalPriceCop: number }[],
): number {
  return items
    .filter((i) => i.status !== "VOIDED")
    .reduce((sum, i) => sum + i.totalPriceCop, 0);
}

export async function freeTableIfAutoClosed(
  tx: Prisma.TransactionClient,
  tableId: string | null | undefined,
  autoClose: boolean,
): Promise<void> {
  if (!autoClose || !tableId) return;
  await tx.table.update({
    where: { id: tableId },
    data: { status: "FREE" },
  });
}

/**
 * EN: Releases a table or an entire physical TableGroup ONLY when zero other OPEN orders (personal
 *     sub-tabs or sibling group tabs) remain linked to it, avoiding premature FREE transitions.
 * ES: Libera una mesa o un grupo físico (TableGroup) SOLO cuando no quedan otras cuentas OPEN
 *     (sub-cuentas personales o del grupo) asociadas, evitando liberar mesas aún ocupadas.
 */
export async function releaseTableOrGroupIfIdle(
  tx: Prisma.TransactionClient,
  tenantId: string,
  order: { id: string; tableId?: string | null; tableGroupId?: string | null },
  shouldRelease = true,
): Promise<string[]> {
  if (!shouldRelease) return [];

  if (order.tableGroupId && typeof tx.order?.findMany === "function") {
    const siblingsInGroup = await tx.order.findMany({
      where: {
        tenantId,
        tableGroupId: order.tableGroupId,
        status: "OPEN",
        id: { not: order.id },
      },
      select: { id: true },
    });
    if (siblingsInGroup.some((s) => s.id !== order.id)) return [];

    const groupTables =
      typeof tx.table?.findMany === "function"
        ? await tx.table.findMany({
            where: { tenantId, tableGroupId: order.tableGroupId },
            select: { id: true },
          })
        : [];
    const tableIds = groupTables.map((t) => t.id);

    if (typeof tx.table?.updateMany === "function") {
      await tx.table.updateMany({
        where: { tenantId, tableGroupId: order.tableGroupId },
        data: { status: "FREE", tableGroupId: null },
      });
    }
    if (typeof tx.tableGroup?.update === "function") {
      await tx.tableGroup.update({
        where: { id: order.tableGroupId },
        data: { status: "CLOSED", closedAt: new Date() },
      });
    }
    if (tableIds.length > 0) return tableIds;
    return order.tableId ? [order.tableId] : [];
  }

  if (!order.tableId) return [];

  if (typeof tx.order?.findMany === "function") {
    const siblingsOnTable = await tx.order.findMany({
      where: {
        tenantId,
        tableId: order.tableId,
        status: "OPEN",
        id: { not: order.id },
      },
      select: { id: true },
    });
    if (siblingsOnTable.some((s) => s.id !== order.id)) return [];
  }

  await tx.table.update({
    where: { id: order.tableId },
    data: { status: "FREE" },
  });
  return [order.tableId];
}

export async function lockAndLoadOpenOrder(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
  orderId: string,
  closedMessage = "La comanda no está abierta",
) {
  await lockOrderRow(tx, orderId);
  const order = await tx.order.findFirst({
    where: { id: orderId, tenantId, branchId },
  });
  if (!order) throw new NotFoundException("Comanda no encontrada");
  if (order.status !== "OPEN") {
    throw new BadRequestException(closedMessage);
  }
  return order;
}
