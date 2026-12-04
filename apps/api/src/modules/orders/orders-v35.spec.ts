import { describe, expect, it, vi, beforeEach } from "vitest";
import { OrdersService } from "./orders.service";
import type { PrismaService } from "../../core/prisma/prisma.service";
import type { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import type { AuditService } from "../../core/audit/audit.service";

describe("OrdersService V3.5 — Sub-cuentas, Fracción Exacta y Repetir Ronda", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("mantiene la mesa OCCUPIED cuando se cierra una sub-cuenta pero queda la cuenta principal abierta", async () => {
    const subOrder = {
      id: "order-sub-1",
      tenantId: "tenant-1",
      branchId: "branch-1",
      orderNumber: 2,
      tableId: "table-1",
      tableGroupId: null,
      isSubTab: true,
      tabName: "Andrés",
      status: "OPEN",
      subtotalCop: 10000,
      discountCop: 0,
      tipCop: 0,
      totalCop: 10000,
      paidCop: 10000,
      cashShiftId: "shift-1",
    };

    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(subOrder),
        // Otra sub-cuenta / cuenta principal sigue abierta en la misma mesa
        findMany: vi.fn().mockResolvedValue([{ id: "order-main-1" }]),
        update: vi.fn().mockResolvedValue({ ...subOrder, status: "PAID" }),
      },
      table: {
        update: vi.fn(),
      },
    };
    const prisma = {
      $transaction: vi.fn(
        async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      ),
    };
    const realtime = { emitToBranch: vi.fn(), emitToHq: vi.fn() };
    const service = new OrdersService(
      prisma as unknown as PrismaService,
      realtime as unknown as RealtimeGateway,
      { log: vi.fn() } as unknown as AuditService,
    );

    await service.updateTip("tenant-1", "branch-1", "order-sub-1", { tipCop: 0 });

    expect(tx.table.update).not.toHaveBeenCalled();
    expect(realtime.emitToBranch).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "table:updated",
      expect.objectContaining({ tableId: "table-1", status: "OCCUPIED" }),
    );
  });

  it("divide fraccionadamente un ítem compartido conservando suma exacta en COP", async () => {
    const sourceOrder = {
      id: "order-1",
      tenantId: "tenant-1",
      branchId: "branch-1",
      orderNumber: 5,
      tableId: "table-1",
      tableGroupId: null,
      status: "OPEN",
      subtotalCop: 100000,
      discountCop: 0,
      tipCop: 0,
      totalCop: 100000,
      paidCop: 0,
      cashShiftId: "shift-1",
      waiterId: "waiter-1",
      table: { name: "Palco 1" },
    };
    const bottleItem = {
      id: "item-bottle",
      tenantId: "tenant-1",
      branchId: "branch-1",
      orderId: "order-1",
      productId: "prod-guar0",
      stationId: "st-bar",
      addedById: "waiter-1",
      roundNumber: 1,
      quantity: 1,
      unitPriceCop: 100000,
      unitCostCop: 45000,
      totalPriceCop: 100000,
      notes: null,
      status: "DELIVERED",
      sentToKdsAt: new Date(),
      readyAt: new Date(),
    };

    let remainTotalSaved = 0;
    let splitTotalSaved = 0;

    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue(sourceOrder),
        findMany: vi.fn().mockResolvedValue([{ id: "order-split-1" }]),
        count: vi.fn().mockResolvedValue(5),
        create: vi.fn().mockResolvedValue({
          id: "order-split-1",
          tableId: "table-1",
          orderNumber: 6,
          status: "OPEN",
          paidCop: 0,
        }),
        update: vi.fn().mockImplementation(
          ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
            Promise.resolve({
              ...(where.id === "order-split-1"
                ? { id: "order-split-1", tableId: "table-1", paidCop: 0, status: "OPEN" }
                : sourceOrder),
              ...data,
            }),
        ),
        findUnique: vi.fn().mockResolvedValue({ ...sourceOrder, subtotalCop: 66667, totalCop: 66667 }),
      },
      orderItem: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([bottleItem])
          .mockResolvedValueOnce([{ status: "DELIVERED", totalPriceCop: 66667 }])
          .mockResolvedValueOnce([{ status: "DELIVERED", totalPriceCop: 33333 }]),
        update: vi.fn().mockImplementation(({ data }: { data: { totalPriceCop: number } }) => {
          remainTotalSaved = data.totalPriceCop;
          return Promise.resolve({});
        }),
        create: vi.fn().mockImplementation(({ data }: { data: { totalPriceCop: number } }) => {
          splitTotalSaved = data.totalPriceCop;
          return Promise.resolve({});
        }),
      },
      table: { update: vi.fn() },
    };

    const prisma = {
      $transaction: vi.fn(
        async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      ),
    };
    const service = new OrdersService(
      prisma as unknown as PrismaService,
      { emitToBranch: vi.fn(), emitToHq: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn() } as unknown as AuditService,
    );

    await service.split("tenant-1", "branch-1", "order-1", {
      items: [],
      fractionalItems: [{ orderItemId: "item-bottle", numerator: 1, denominator: 3 }],
      keepOnTable: true,
      tabName: "Carlos",
    });

    expect(splitTotalSaved).toBe(33333);
    expect(remainTotalSaved).toBe(66667);
    expect(splitTotalSaved + remainTotalSaved).toBe(100000);
  });

  it("repite exactamente los productos activos de la última ronda excluyendo cargos VIP", async () => {
    const prisma = {
      order: {
        findFirst: vi.fn().mockResolvedValue({
          id: "order-1",
          items: [
            { roundNumber: 1, productId: "p1", quantity: 2, notes: null, product: { name: "Poker", isActive: true } },
            { roundNumber: 2, productId: "p2", quantity: 1, notes: "Con limón", product: { name: "Michelada", isActive: true } },
            { roundNumber: 2, productId: "p-vip", quantity: 1, notes: null, product: { name: "Consumo Mínimo No Alcanzado", isActive: false } },
          ],
        }),
      },
    };
    const service = new OrdersService(
      prisma as unknown as PrismaService,
      { emitToBranch: vi.fn(), emitToHq: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn() } as unknown as AuditService,
    );
    const spy = vi
      .spyOn(service, "addItems")
      .mockResolvedValue({ orderId: "order-1", roundNumber: 3, items: [] });

    await service.repeatLastRound("tenant-1", "branch-1", "waiter-1", "order-1");

    expect(spy).toHaveBeenCalledWith("tenant-1", "branch-1", "waiter-1", "order-1", {
      items: [{ productId: "p2", quantity: 1, notes: "Con limón" }],
    });
  });
});
