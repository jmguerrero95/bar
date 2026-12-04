import type { Prisma } from "@prisma/client";

type RawCapableTx = Prisma.TransactionClient & {
  $executeRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<number>;
};

function canExecuteRaw(tx: Prisma.TransactionClient): tx is RawCapableTx {
  return typeof (tx as unknown as { $executeRaw?: unknown }).$executeRaw === "function";
}

/**
 * Locks rows with PostgreSQL SELECT ... FOR UPDATE inside an open Prisma transaction.
 * Falls back to a no-op when running against mocked unit-test transaction clients.
 */
export async function lockOrderRow(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<void> {
  if (!orderId || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "orders" WHERE id = ${orderId} FOR UPDATE`;
}

export async function lockOrdersOrdered(
  tx: Prisma.TransactionClient,
  orderIds: string[],
): Promise<void> {
  if (!canExecuteRaw(tx)) return;
  const uniqueSorted = Array.from(new Set(orderIds.filter(Boolean))).sort();
  for (const id of uniqueSorted) {
    await tx.$executeRaw`SELECT id FROM "orders" WHERE id = ${id} FOR UPDATE`;
  }
}

export async function lockTableRow(
  tx: Prisma.TransactionClient,
  tableId: string,
): Promise<void> {
  if (!tableId || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "tables" WHERE id = ${tableId} FOR UPDATE`;
}

export async function lockTablesOrdered(
  tx: Prisma.TransactionClient,
  tableIds: string[],
): Promise<void> {
  if (!canExecuteRaw(tx)) return;
  const uniqueSorted = Array.from(new Set(tableIds.filter(Boolean))).sort();
  for (const id of uniqueSorted) {
    await tx.$executeRaw`SELECT id FROM "tables" WHERE id = ${id} FOR UPDATE`;
  }
}

export async function lockCashRegisterRow(
  tx: Prisma.TransactionClient,
  cashRegisterId: string,
): Promise<void> {
  if (!cashRegisterId || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "cash_registers" WHERE id = ${cashRegisterId} FOR UPDATE`;
}

export async function lockCashShiftRow(
  tx: Prisma.TransactionClient,
  cashShiftId: string,
): Promise<void> {
  if (!cashShiftId || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "cash_shifts" WHERE id = ${cashShiftId} FOR UPDATE`;
}

export async function lockBranchProductRow(
  tx: Prisma.TransactionClient,
  branchId: string,
  productId: string,
): Promise<void> {
  if (!branchId || !productId || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "branch_products" WHERE "branchId" = ${branchId} AND "productId" = ${productId} FOR UPDATE`;
}

export async function lockProductsOrdered(
  tx: Prisma.TransactionClient,
  productIds: string[],
): Promise<void> {
  if (!canExecuteRaw(tx)) return;
  const uniqueSorted = Array.from(new Set(productIds.filter(Boolean))).sort();
  for (const id of uniqueSorted) {
    await tx.$executeRaw`SELECT id FROM "products" WHERE id = ${id} FOR UPDATE`;
  }
}

export async function lockCoverTicketRow(
  tx: Prisma.TransactionClient,
  branchId: string,
  code: string,
): Promise<void> {
  if (!branchId || !code || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "cover_tickets" WHERE "branchId" = ${branchId} AND "code" = ${code} FOR UPDATE`;
}

export async function lockBranchRow(
  tx: Prisma.TransactionClient,
  branchId: string,
): Promise<void> {
  if (!branchId || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "branches" WHERE id = ${branchId} FOR UPDATE`;
}

export async function lockTicketTierRow(
  tx: Prisma.TransactionClient,
  tierId: string,
): Promise<void> {
  if (!tierId || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "event_ticket_tiers" WHERE id = ${tierId} FOR UPDATE`;
}

export async function lockReservationRow(
  tx: Prisma.TransactionClient,
  reservationId: string,
): Promise<void> {
  if (!reservationId || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "table_reservations" WHERE id = ${reservationId} FOR UPDATE`;
}

export async function lockStationStockRow(
  tx: Prisma.TransactionClient,
  stationId: string,
  productId: string,
): Promise<void> {
  if (!stationId || !productId || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "station_stocks" WHERE "stationId" = ${stationId} AND "productId" = ${productId} FOR UPDATE`;
}

export async function lockBottleKeepRow(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<void> {
  if (!id || !canExecuteRaw(tx)) return;
  await tx.$executeRaw`SELECT id FROM "bottle_keeps" WHERE id = ${id} FOR UPDATE`;
}
