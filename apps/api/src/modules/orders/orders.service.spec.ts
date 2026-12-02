import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictException } from "@nestjs/common";
import { OrdersService } from "./orders.service";
import type { PrismaService } from "../../core/prisma/prisma.service";
import type { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import type { VoidItemDto } from "./orders.dto";

vi.mock("bcrypt", () => ({
  compare: vi.fn().mockResolvedValue(true),
  hash: vi.fn().mockResolvedValue("hashed"),
}));

interface OrderRow {
  id: string;
  tenantId: string;
  status: string;
  tableId: string | null;
  totalCop: number;
  paidCop: number;
  discountCop: number;
}

interface ItemRow {
  id: string;
  tenantId: string;
  orderId: string;
  productId: string;
  quantity: number;
  unitPriceCop: number;
  totalPriceCop: number;
  status: string;
  product: { name: string; trackInventory: boolean };
}

function createHarness(options: {
  order: OrderRow;
  item: ItemRow;
  remainingItems: { totalPriceCop: number; status: string }[];
}) {
  const tx = {
    order: {
      findFirst: vi.fn().mockResolvedValue(options.order),
      findUnique: vi.fn().mockResolvedValue(options.order),
      update: vi.fn().mockResolvedValue({}),
    },
    orderItem: {
      findFirst: vi.fn().mockResolvedValue(options.item),
      findMany: vi.fn().mockResolvedValue(options.remainingItems),
      update: vi.fn().mockResolvedValue({}),
    },
    voidLog: {
      create: vi.fn().mockResolvedValue({ id: "void-1" }),
    },
    product: {
      update: vi.fn().mockResolvedValue({}),
    },
    table: {
      update: vi.fn().mockResolvedValue({}),
    },
  };

  const prisma = {
    $transaction: vi.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    ),
    user: {
      findMany: vi.fn().mockResolvedValue([
        { id: "owner-1", name: "Dueño", pinHash: "hashed-pin" },
      ]),
      findUnique: vi.fn().mockResolvedValue({ id: "waiter-1", name: "Mesero 1" }),
    },
    table: {
      findUnique: vi.fn().mockResolvedValue({ id: "table-1", name: "Mesa 1" }),
    },
  };

  const realtime = { emitToTenant: vi.fn() };

  const service = new OrdersService(
    prisma as unknown as PrismaService,
    realtime as unknown as RealtimeGateway,
  );

  return { service, tx, prisma, realtime };
}

function baseOrder(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: "order-1",
    tenantId: "tenant-1",
    status: "OPEN",
    tableId: "table-1",
    totalCop: 10000,
    paidCop: 0,
    discountCop: 0,
    ...overrides,
  };
}

function baseItem(overrides: Partial<ItemRow> = {}): ItemRow {
  return {
    id: "item-1",
    tenantId: "tenant-1",
    orderId: "order-1",
    productId: "product-1",
    quantity: 1,
    unitPriceCop: 6000,
    totalPriceCop: 6000,
    status: "PENDING",
    product: { name: "Cerveza", trackInventory: false },
    ...overrides,
  };
}

const voidDto: VoidItemDto = { adminPin: "1234", reason: "Cliente canceló" };

describe("OrdersService.voidItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("bloquea la anulación cuando el nuevo total queda por debajo de lo ya pagado", async () => {
    const { service, tx } = createHarness({
      order: baseOrder({ paidCop: 5000 }),
      item: baseItem(),
      // Tras anular el ítem de 6000 solo quedan 4000 de consumo, menos de los 5000 abonados.
      remainingItems: [{ totalPriceCop: 4000, status: "PENDING" }],
    });

    await expect(
      service.voidItem("tenant-1", "waiter-1", "order-1", "item-1", voidDto),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(tx.orderItem.update).not.toHaveBeenCalled();
    expect(tx.voidLog.create).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();
    expect(tx.table.update).not.toHaveBeenCalled();
  });

  it("cierra la comanda y libera la mesa cuando el saldo anulado queda cubierto por los pagos", async () => {
    const { service, tx, realtime } = createHarness({
      order: baseOrder({ paidCop: 5000 }),
      item: baseItem({ totalPriceCop: 10000 }),
      // Queda exactamente el monto abonado: la comanda debe pasar a PAID.
      remainingItems: [{ totalPriceCop: 5000, status: "PENDING" }],
    });

    const result = await service.voidItem(
      "tenant-1",
      "waiter-1",
      "order-1",
      "item-1",
      voidDto,
    );

    expect(result).toEqual({ success: true });
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({
        subtotalCop: 5000,
        totalCop: 5000,
        status: "PAID",
      }),
    });
    expect(tx.table.update).toHaveBeenCalledWith({
      where: { id: "table-1" },
      data: { status: "FREE" },
    });
    expect(realtime.emitToTenant).toHaveBeenCalledWith(
      "tenant-1",
      "table:updated",
      expect.objectContaining({ tableId: "table-1", status: "FREE" }),
    );
  });
});
