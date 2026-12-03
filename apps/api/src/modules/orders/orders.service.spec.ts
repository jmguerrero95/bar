import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictException, BadRequestException } from "@nestjs/common";
import { OrdersService } from "./orders.service";
import type { PrismaService } from "../../core/prisma/prisma.service";
import type { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import type { AuditService } from "../../core/audit/audit.service";
import type {
  ApplyDiscountDto,
  SplitOrderDto,
  UpdateTipDto,
  VoidItemDto,
} from "./orders.dto";

vi.mock("bcrypt", () => ({
  compare: vi.fn().mockResolvedValue(true),
  hash: vi.fn().mockResolvedValue("hashed"),
}));

interface OrderRow {
  id: string;
  tenantId: string;
  branchId: string;
  orderNumber: number;
  status: string;
  tableId: string | null;
  subtotalCop: number;
  totalCop: number;
  paidCop: number;
  discountCop: number;
  tipCop: number;
  cashShiftId: string;
  waiterId: string;
}

interface ItemRow {
  id: string;
  tenantId: string;
  branchId: string;
  orderId: string;
  productId: string;
  stationId: string | null;
  addedById: string;
  quantity: number;
  unitPriceCop: number;
  totalPriceCop: number;
  status: string;
  roundNumber: number;
  notes: string | null;
  sentToKdsAt: Date | null;
  readyAt: Date | null;
  product: { name: string; trackInventory: boolean };
}

function buildService<Tx extends object>(
  tx: Tx,
  extras: {
    owners?: { id: string; name: string; pinHash: string | null }[];
    requester?: { id: string; name: string } | null;
  } = {},
) {
  const prisma = {
    $transaction: vi.fn(
      async (callback: (client: Tx) => Promise<unknown>) => callback(tx),
    ),
    user: {
      findMany: vi.fn().mockResolvedValue(
        extras.owners ?? [{ id: "owner-1", name: "Dueño", pinHash: "hashed-pin" }],
      ),
      findUnique: vi
        .fn()
        .mockResolvedValue(
          extras.requester ?? { id: "waiter-1", name: "Mesero 1" },
        ),
    },
    table: {
      findUnique: vi.fn().mockResolvedValue({ id: "table-1", name: "Mesa 1" }),
    },
  };

  const realtime = { emitToBranch: vi.fn(), emitToHq: vi.fn() };
  const audit = { log: vi.fn().mockResolvedValue(undefined) };

  const service = new OrdersService(
    prisma as unknown as PrismaService,
    realtime as unknown as RealtimeGateway,
    audit as unknown as AuditService,
  );

  return { service, tx, prisma, realtime, audit };
}

function baseOrder(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: "order-1",
    tenantId: "tenant-1",
    branchId: "branch-1",
    orderNumber: 1,
    status: "OPEN",
    tableId: "table-1",
    subtotalCop: 10000,
    totalCop: 10000,
    paidCop: 0,
    discountCop: 0,
    tipCop: 0,
    cashShiftId: "shift-1",
    waiterId: "waiter-1",
    ...overrides,
  };
}

function baseItem(overrides: Partial<ItemRow> = {}): ItemRow {
  return {
    id: "item-1",
    tenantId: "tenant-1",
    branchId: "branch-1",
    orderId: "order-1",
    productId: "product-1",
    stationId: "station-bar",
    addedById: "waiter-1",
    quantity: 1,
    unitPriceCop: 6000,
    totalPriceCop: 6000,
    status: "PENDING",
    roundNumber: 1,
    notes: null,
    sentToKdsAt: null,
    readyAt: null,
    product: { name: "Cerveza", trackInventory: false },
    ...overrides,
  };
}

const voidDto: VoidItemDto = { adminPin: "1234", reason: "Cliente canceló" };

function createVoidHarness(options: {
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
    branchProduct: {
      findUnique: vi.fn().mockResolvedValue({ id: "bp-1", stock: 10 }),
      update: vi.fn().mockResolvedValue({}),
    },
    table: {
      update: vi.fn().mockResolvedValue({}),
    },
  };

  return buildService(tx);
}

describe("OrdersService.voidItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("bloquea la anulación cuando el nuevo total queda por debajo de lo ya pagado", async () => {
    const { service, tx } = createVoidHarness({
      order: baseOrder({ paidCop: 5000 }),
      item: baseItem(),
      // Tras anular el ítem de 6000 solo quedan 4000 de consumo, menos de los 5000 abonados.
      remainingItems: [{ totalPriceCop: 4000, status: "PENDING" }],
    });

    await expect(
      service.voidItem(
        "tenant-1",
        "branch-1",
        "waiter-1",
        "order-1",
        "item-1",
        voidDto,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(tx.orderItem.update).not.toHaveBeenCalled();
    expect(tx.voidLog.create).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();
    expect(tx.table.update).not.toHaveBeenCalled();
  });

  it("cierra la comanda y libera la mesa cuando el saldo anulado queda cubierto por los pagos", async () => {
    const { service, tx, realtime } = createVoidHarness({
      order: baseOrder({ paidCop: 5000 }),
      item: baseItem({ totalPriceCop: 10000 }),
      // Queda exactamente el monto abonado: la comanda debe pasar a PAID.
      remainingItems: [{ totalPriceCop: 5000, status: "PENDING" }],
    });

    const result = await service.voidItem(
      "tenant-1",
      "branch-1",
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
    expect(realtime.emitToBranch).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "table:updated",
      expect.objectContaining({ tableId: "table-1", status: "FREE" }),
    );
    expect(realtime.emitToHq).toHaveBeenCalledWith(
      "tenant-1",
      "hq:alert",
      expect.objectContaining({ type: "VOID_CREATED", branchId: "branch-1" }),
    );
  });

  it("auto-cierra la comanda cuando un descuento fijo cubre el saldo restante", async () => {
    const { service, tx, realtime } = createVoidHarness({
      order: baseOrder({ discountCop: 10000, totalCop: 0, paidCop: 0 }),
      item: baseItem({ totalPriceCop: 6000 }),
      // Quedan 4000 de consumo cubiertos por un descuento fijo de 10000.
      remainingItems: [{ totalPriceCop: 4000, status: "PENDING" }],
    });

    const result = await service.voidItem(
      "tenant-1",
      "branch-1",
      "waiter-1",
      "order-1",
      "item-1",
      voidDto,
    );

    expect(result).toEqual({ success: true });
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({
        subtotalCop: 4000,
        discountCop: 4000,
        totalCop: 0,
        status: "PAID",
      }),
    });
    expect(tx.table.update).toHaveBeenCalledWith({
      where: { id: "table-1" },
      data: { status: "FREE" },
    });
    expect(realtime.emitToBranch).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "table:updated",
      expect.objectContaining({ tableId: "table-1", status: "FREE" }),
    );
  });
});

describe("OrdersService.applyDiscount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function createDiscountHarness(options: {
    order: OrderRow;
    updated?: Partial<OrderRow>;
  }) {
    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(options.order),
        update: vi.fn().mockResolvedValue({
          ...options.order,
          ...options.updated,
        }),
      },
      table: {
        update: vi.fn().mockResolvedValue({}),
      },
    };
    return buildService(tx);
  }

  it("aplica un descuento porcentual, recalcula el total y deja auditoría", async () => {
    const order = baseOrder({ orderNumber: 7, subtotalCop: 20000, totalCop: 20000 });
    const { service, tx, audit, realtime } = createDiscountHarness({
      order,
      updated: { discountCop: 2000, totalCop: 18000 },
    });
    const dto: ApplyDiscountDto = {
      type: "PERCENT",
      value: 10,
      reason: "Cliente frecuente",
      adminPin: "1234",
    };

    await service.applyDiscount(
      "tenant-1",
      "branch-1",
      "waiter-1",
      "order-1",
      dto,
    );

    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({
        discountCop: 2000,
        discountReason: "Cliente frecuente",
        tipCop: 0,
        totalCop: 18000,
      }),
    });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        branchId: "branch-1",
        action: "ORDER_DISCOUNT_APPLIED",
        entity: "Order",
        entityId: "order-1",
        metadata: expect.objectContaining({
          orderNumber: 7,
          discountCop: 2000,
          reason: "Cliente frecuente",
        }),
      }),
    );
    expect(realtime.emitToBranch).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "order:updated",
      expect.objectContaining({ orderId: "order-1" }),
    );
  });

  it("una cortesía del 100% cierra la comanda y libera la mesa", async () => {
    const order = baseOrder({ subtotalCop: 10000, totalCop: 10000 });
    const { service, tx } = createDiscountHarness({
      order,
      updated: { status: "PAID", discountCop: 10000, totalCop: 0 },
    });
    const dto: ApplyDiscountDto = {
      type: "PERCENT",
      value: 100,
      reason: "Cortesía del dueño",
      adminPin: "1234",
    };

    await service.applyDiscount(
      "tenant-1",
      "branch-1",
      "waiter-1",
      "order-1",
      dto,
    );

    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({
        discountCop: 10000,
        tipCop: 0,
        totalCop: 0,
        status: "PAID",
      }),
    });
    expect(tx.table.update).toHaveBeenCalledWith({
      where: { id: "table-1" },
      data: { status: "FREE" },
    });
  });
});

describe("OrdersService.updateTip", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("suma la propina voluntaria al total de la comanda", async () => {
    const order = baseOrder({
      subtotalCop: 20000,
      discountCop: 2000,
      totalCop: 18000,
    });
    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(order),
        update: vi.fn().mockResolvedValue({ ...order, tipCop: 1800, totalCop: 19800 }),
      },
    };
    const { service, realtime } = buildService(tx);
    const dto: UpdateTipDto = { tipCop: 1800 };

    const result = await service.updateTip("tenant-1", "branch-1", "order-1", dto);

    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: { tipCop: 1800, totalCop: 19800 },
    });
    expect(result).toEqual(expect.objectContaining({ tipCop: 1800, totalCop: 19800 }));
    expect(realtime.emitToBranch).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "order:updated",
      expect.objectContaining({ orderId: "order-1", totalCop: 19800 }),
    );
  });

  it("rechaza propina cuando la comanda no tiene productos", async () => {
    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(
          baseOrder({ subtotalCop: 0, totalCop: 0 }),
        ),
        update: vi.fn().mockResolvedValue({}),
      },
    };
    const { service } = buildService(tx);

    await expect(
      service.updateTip("tenant-1", "branch-1", "order-1", { tipCop: 5000 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it("auto-cierra la comanda y libera la mesa cuando el total iguala lo pagado", async () => {
    const order = baseOrder({
      subtotalCop: 5000,
      totalCop: 5000,
      paidCop: 5000,
    });
    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(order),
        update: vi.fn().mockResolvedValue({
          ...order,
          status: "PAID",
          tipCop: 0,
          totalCop: 5000,
        }),
      },
      table: {
        update: vi.fn().mockResolvedValue({}),
      },
    };
    const { service, realtime } = buildService(tx);

    await service.updateTip("tenant-1", "branch-1", "order-1", { tipCop: 0 });

    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({
        tipCop: 0,
        totalCop: 5000,
        status: "PAID",
        closedAt: expect.any(Date),
      }),
    });
    expect(tx.table.update).toHaveBeenCalledWith({
      where: { id: "table-1" },
      data: { status: "FREE" },
    });
    expect(realtime.emitToBranch).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "table:updated",
      expect.objectContaining({ tableId: "table-1", status: "FREE" }),
    );
  });
});

describe("OrdersService.split", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("mueve unidades a una sub-cuenta y recalcula ambas comandas", async () => {
    const source = baseOrder({
      subtotalCop: 13000,
      totalCop: 13000,
    });
    const itemA = baseItem({
      id: "item-a",
      quantity: 2,
      unitPriceCop: 5000,
      totalPriceCop: 10000,
    });
    const itemB = baseItem({
      id: "item-b",
      productId: "product-2",
      quantity: 1,
      unitPriceCop: 3000,
      totalPriceCop: 3000,
    });
    const splitCreated = {
      ...source,
      id: "split-1",
      orderNumber: 2,
      type: "QUICK_BAR",
      tableId: null,
      subtotalCop: 0,
      totalCop: 0,
    };

    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(source),
        count: vi.fn().mockResolvedValue(1),
        create: vi.fn().mockResolvedValue(splitCreated),
        update: vi.fn().mockImplementation(
          ({ where, data }: { where: { id: string }; data: Partial<OrderRow> }) =>
            Promise.resolve({
              ...(where.id === "split-1" ? splitCreated : source),
              ...data,
            }),
        ),
        findUnique: vi.fn().mockResolvedValue({
          ...source,
          subtotalCop: 5000,
          totalCop: 5000,
        }),
      },
      orderItem: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([itemA, itemB])
          .mockResolvedValueOnce([{ ...itemA, quantity: 1, totalPriceCop: 5000 }])
          .mockResolvedValueOnce([
            { totalPriceCop: 5000, status: "PENDING" },
            { totalPriceCop: 3000, status: "PENDING" },
          ]),
        update: vi.fn().mockResolvedValue({}),
        create: vi.fn().mockResolvedValue({}),
      },
    };

    const { service, realtime } = buildService(tx);
    const dto: SplitOrderDto = {
      items: [
        { orderItemId: "item-a", quantity: 1 },
        { orderItemId: "item-b", quantity: 1 },
      ],
    };

    const result = await service.split("tenant-1", "branch-1", "order-1", dto);

    expect(tx.order.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "tenant-1",
        branchId: "branch-1",
        orderNumber: 2,
        type: "QUICK_BAR",
        status: "OPEN",
      }),
    });
    // Full item move keeps the row, partial split creates a new row.
    expect(tx.orderItem.update).toHaveBeenCalledWith({
      where: { id: "item-b" },
      data: { orderId: "split-1" },
    });
    expect(tx.orderItem.update).toHaveBeenCalledWith({
      where: { id: "item-a" },
      data: { quantity: 1, totalPriceCop: 5000 },
    });
    expect(tx.orderItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        branchId: "branch-1",
        orderId: "split-1",
        quantity: 1,
        totalPriceCop: 5000,
        productId: "product-1",
      }),
    });
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({ subtotalCop: 5000, totalCop: 5000 }),
    });
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "split-1" },
      data: expect.objectContaining({ subtotalCop: 8000, totalCop: 8000 }),
    });
    expect(result.sourceOrder.id).toBe("order-1");
    expect(result.splitOrder.id).toBe("split-1");
    expect(realtime.emitToBranch).toHaveBeenCalledTimes(3);
  });

  it("rechaza dividir la comanda completa", async () => {
    const source = baseOrder({ subtotalCop: 6000, totalCop: 6000 });
    const item = baseItem({ quantity: 2, totalPriceCop: 12000 });

    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(source),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        findUnique: vi.fn(),
      },
      orderItem: {
        findMany: vi.fn().mockResolvedValue([item]),
        update: vi.fn(),
        create: vi.fn(),
      },
    };
    const { service } = buildService(tx);

    await expect(
      service.split("tenant-1", "branch-1", "order-1", {
        items: [{ orderItemId: "item-1", quantity: 2 }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it("rechaza dividir cuando hay un descuento activo", async () => {
    const source = baseOrder({ discountCop: 1000 });
    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(source),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        findUnique: vi.fn(),
      },
      orderItem: {
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn(),
        create: vi.fn(),
      },
    };
    const { service } = buildService(tx);

    await expect(
      service.split("tenant-1", "branch-1", "order-1", {
        items: [{ orderItemId: "item-1", quantity: 1 }],
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(tx.orderItem.findMany).not.toHaveBeenCalled();
  });

  it("auto-cierra la comanda origen cuando el total restante iguala lo pagado", async () => {
    const source = baseOrder({
      subtotalCop: 13000,
      totalCop: 13000,
      paidCop: 5000,
    });
    const itemA = baseItem({
      id: "item-a",
      quantity: 2,
      unitPriceCop: 5000,
      totalPriceCop: 10000,
    });
    const itemB = baseItem({
      id: "item-b",
      productId: "product-2",
      quantity: 1,
      unitPriceCop: 3000,
      totalPriceCop: 3000,
    });
    const splitCreated = {
      ...source,
      id: "split-1",
      orderNumber: 2,
      type: "QUICK_BAR",
      tableId: null,
      subtotalCop: 0,
      totalCop: 0,
    };

    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(source),
        count: vi.fn().mockResolvedValue(1),
        create: vi.fn().mockResolvedValue(splitCreated),
        update: vi.fn().mockImplementation(
          ({ where, data }: { where: { id: string }; data: Partial<OrderRow> }) =>
            Promise.resolve({
              ...(where.id === "split-1" ? splitCreated : source),
              ...data,
            }),
        ),
        findUnique: vi.fn().mockResolvedValue({
          ...source,
          subtotalCop: 5000,
          totalCop: 5000,
          status: "PAID",
        }),
      },
      orderItem: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([itemA, itemB])
          .mockResolvedValueOnce([{ ...itemA, quantity: 1, totalPriceCop: 5000 }])
          .mockResolvedValueOnce([
            { totalPriceCop: 5000, status: "PENDING" },
            { totalPriceCop: 3000, status: "PENDING" },
          ]),
        update: vi.fn().mockResolvedValue({}),
        create: vi.fn().mockResolvedValue({}),
      },
      table: {
        update: vi.fn().mockResolvedValue({}),
      },
    };

    const { service, realtime } = buildService(tx);

    const result = await service.split("tenant-1", "branch-1", "order-1", {
      items: [
        { orderItemId: "item-a", quantity: 1 },
        { orderItemId: "item-b", quantity: 1 },
      ],
    });

    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({
        subtotalCop: 5000,
        totalCop: 5000,
        status: "PAID",
        closedAt: expect.any(Date),
      }),
    });
    expect(tx.table.update).toHaveBeenCalledWith({
      where: { id: "table-1" },
      data: { status: "FREE" },
    });
    expect(result.sourceOrder.status).toBe("PAID");
    expect(realtime.emitToBranch).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "table:updated",
      expect.objectContaining({
        tableId: "table-1",
        status: "FREE",
        orderId: null,
      }),
    );
  });
});

describe("OrdersService.addItems — Combos & Fraccionamiento de Botellas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("descuenta componentes atómicamente en combos y aplica rollover openPortions en tragos", async () => {
    const branchUpdates: { id: string; stock?: number; openPortions?: number }[] = [];

    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(baseOrder({ subtotalCop: 0, totalCop: 0 })),
        update: vi.fn().mockResolvedValue({}),
      },
      orderItem: {
        aggregate: vi.fn().mockResolvedValue({ _max: { roundNumber: 0 } }),
        create: vi.fn().mockImplementation(async ({ data }: { data: { id?: string; unitCostCop: number } }) => ({
          id: `oi-${Math.random()}`,
          stationId: "st-bar",
          unitCostCop: data.unitCostCop,
        })),
        findMany: vi.fn().mockResolvedValue([
          { totalPriceCop: 30000, status: "PENDING" },
          { totalPriceCop: 75000, status: "PENDING" },
        ]),
      },
      product: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "combo-cubeta",
            name: "Cubeta x6 Poker",
            priceCop: 30000,
            costCop: 0,
            trackInventory: false,
            stock: 0,
            minStock: 0,
            sendToKds: true,
            stationKey: "BAR",
            isActive: true,
            isCombo: true,
            isPortion: false,
            branchProducts: [{ id: "bp-combo", isActive: true, priceCopOverride: null, stationId: "st-bar" }],
            parentProduct: null,
            comboComponents: [
              {
                componentProductId: "prod-poker",
                quantity: 6,
                componentProduct: {
                  id: "prod-poker",
                  costCop: 2500,
                  stock: 48,
                  minStock: 6,
                  isActive: true,
                  trackInventory: true,
                },
              },
            ],
          },
          {
            id: "portion-shot",
            name: "Shot Aguardiente",
            priceCop: 5000,
            costCop: 0,
            trackInventory: false,
            stock: 0,
            minStock: 0,
            sendToKds: false,
            stationKey: "BAR",
            isActive: true,
            isCombo: false,
            isPortion: true,
            parentProductId: "prod-botella",
            portionsPerBottle: 15,
            branchProducts: [{ id: "bp-shot", isActive: true, priceCopOverride: null, stationId: "st-bar" }],
            parentProduct: {
              id: "prod-botella",
              costCop: 45000,
              stock: 5,
              minStock: 2,
              isActive: true,
              trackInventory: true,
            },
            comboComponents: [],
          },
        ]),
      },
      station: {
        findMany: vi.fn().mockResolvedValue([{ id: "st-bar", name: "Barra", key: "BAR" }]),
      },
      branchProduct: {
        findUnique: vi.fn().mockImplementation(async ({ where }: { where: { branchId_productId: { productId: string } } }) => {
          if (where.branchId_productId.productId === "prod-poker") {
            return { id: "bp-poker", stock: 48, openPortions: 0 };
          }
          if (where.branchId_productId.productId === "prod-botella") {
            return { id: "bp-botella", stock: 5, openPortions: 10 };
          }
          return null;
        }),
        update: vi.fn().mockImplementation(
          async ({ where, data }: { where: { id: string }; data: { stock?: number; openPortions?: number } }) => {
            branchUpdates.push({ id: where.id, stock: data.stock, openPortions: data.openPortions });
            return {};
          },
        ),
        create: vi.fn(),
      },
    };

    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      cashShift: { findFirst: vi.fn().mockResolvedValue({ id: "shift-1" }) },
      order: { findUnique: vi.fn().mockResolvedValue(baseOrder({ totalCop: 105000 })) },
      table: { findUnique: vi.fn().mockResolvedValue({ id: "table-1", name: "Mesa 1" }) },
      user: { findUnique: vi.fn().mockResolvedValue({ id: "waiter-1", name: "Mesero" }) },
    };

    const service = new OrdersService(
      prisma as unknown as PrismaService,
      { emitToBranch: vi.fn(), emitToHq: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn() } as unknown as AuditService,
    );

    await service.addItems("tenant-1", "branch-1", "waiter-1", "order-1", {
      items: [
        { productId: "combo-cubeta", quantity: 1 },
        { productId: "portion-shot", quantity: 8 }, // 10 open + 8 = 18 -> 1 botella descontada (stock 5->4), openPortions=3
      ],
    });

    // Combo unitCostCop = 6 * 2500 = 15000
    expect(tx.orderItem.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({ productId: "combo-cubeta", unitCostCop: 15000 }),
      }),
    );
    // Shot unitCostCop = 45000 / 15 = 3000
    expect(tx.orderItem.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({ productId: "portion-shot", unitCostCop: 3000 }),
      }),
    );

    // Poker deducted 6 units (48 -> 42)
    expect(branchUpdates).toContainEqual({ id: "bp-poker", stock: 42, openPortions: undefined });
    // Parent bottle deducted 1 bottle (5 -> 4) with 3 open portions left
    expect(branchUpdates).toContainEqual({ id: "bp-botella", stock: 4, openPortions: 3 });
  });
});
