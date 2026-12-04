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
