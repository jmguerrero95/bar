import { describe, expect, it, vi } from "vitest";
import { SyncService } from "./sync.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { OrdersService } from "../../modules/orders/orders.service";
import type { PaymentsService } from "../payments/payments.service";

describe("SyncService", () => {
  it("processes offline batch sequentially mapping clientUuid -> serverId", async () => {
    const prisma = {
      order: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ status: "OPEN" }),
      },
      orderItem: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };
    const ordersService = {
      create: vi.fn().mockResolvedValue({ id: "ord-server-1" }),
      addItems: vi.fn().mockResolvedValue({ id: "ord-server-1" }),
      cancel: vi.fn(),
    };
    const paymentsService = {
      create: vi.fn().mockResolvedValue({ status: "PAID", changeCop: 0 }),
    };

    const service = new SyncService(
      prisma as unknown as PrismaService,
      ordersService as unknown as OrdersService,
      paymentsService as unknown as PaymentsService,
    );

    const res = await service.processBatch(
      "tenant-1",
      "branch-1",
      "cashier-1",
      "CASHIER",
      {
        mutations: [
          {
            idempotencyKey: "uuid-order-1",
            action: "CREATE_ORDER",
            timestamp: "2026-12-03T22:00:00.000Z",
            payloadJson: {
              type: "TABLE",
              tableId: "table-1",
              clientUuid: "uuid-order-1",
            },
          },
          {
            idempotencyKey: "uuid-round-1",
            action: "ADD_ITEMS",
            timestamp: "2026-12-03T22:01:00.000Z",
            payloadJson: {
              orderId: "offline:uuid-order-1",
              orderClientUuid: "uuid-order-1",
              items: [{ productId: "prod-1", quantity: 2 }],
            },
          },
          {
            idempotencyKey: "uuid-pay-1",
            action: "RECORD_PAYMENT",
            timestamp: "2026-12-03T22:05:00.000Z",
            payloadJson: {
              orderClientUuid: "uuid-order-1",
              payments: [{ method: "CASH", amountCop: 20000 }],
            },
          },
        ],
      },
    );

    expect(res.processed).toBe(3);
    expect(res.errors).toHaveLength(0);
    expect(res.mappings).toEqual([
      { clientUuid: "uuid-order-1", serverId: "ord-server-1" },
    ]);
    expect(ordersService.addItems).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "cashier-1",
      "ord-server-1",
      { items: [{ productId: "prod-1", quantity: 2 }] },
      expect.objectContaining({ clientUuid: "uuid-round-1" }),
    );
    expect(paymentsService.create).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "cashier-1",
      "ord-server-1",
      { payments: [{ method: "CASH", amountCop: 20000 }], clientUuid: "uuid-pay-1" },
    );
  });

  it("deduplicates repeated CREATE_ORDER and ADD_ITEMS mutations by clientUuid", async () => {
    const prisma = {
      order: {
        findFirst: vi.fn().mockResolvedValue({ id: "ord-existing" }),
      },
      orderItem: {
        findFirst: vi.fn().mockResolvedValue({ id: "item-existing" }),
      },
    };
    const ordersService = {
      create: vi.fn(),
      addItems: vi.fn(),
      cancel: vi.fn(),
    };
    const paymentsService = { create: vi.fn() };

    const service = new SyncService(
      prisma as unknown as PrismaService,
      ordersService as unknown as OrdersService,
      paymentsService as unknown as PaymentsService,
    );

    const res = await service.processBatch(
      "tenant-1",
      "branch-1",
      "waiter-1",
      "WAITER",
      {
        mutations: [
          {
            idempotencyKey: "uuid-dup",
            action: "CREATE_ORDER",
            timestamp: "2026-12-03T22:00:00.000Z",
            payloadJson: { type: "TABLE", tableId: "table-1", clientUuid: "uuid-dup" },
          },
          {
            idempotencyKey: "uuid-items-dup",
            action: "ADD_ITEMS",
            timestamp: "2026-12-03T22:01:00.000Z",
            payloadJson: {
              orderId: "ord-existing",
              items: [{ productId: "prod-1", quantity: 1 }],
            },
          },
        ],
      },
    );

    expect(res.processed).toBe(2);
    expect(res.errors).toHaveLength(0);
    expect(ordersService.create).not.toHaveBeenCalled();
    expect(ordersService.addItems).not.toHaveBeenCalled();
  });

  it("rejects RECORD_PAYMENT from WAITER role in errors list without throwing", async () => {
    const service = new SyncService(
      { order: { findFirst: vi.fn() }, orderItem: { findFirst: vi.fn() } } as unknown as PrismaService,
      {} as unknown as OrdersService,
      {} as unknown as PaymentsService,
    );

    const res = await service.processBatch(
      "tenant-1",
      "branch-1",
      "waiter-1",
      "WAITER",
      {
        mutations: [
          {
            idempotencyKey: "pay-waiter-1",
            action: "RECORD_PAYMENT",
            timestamp: "2026-12-03T22:10:00.000Z",
            payloadJson: {
              orderId: "ord-1",
              payments: [{ method: "CASH", amountCop: 15000 }],
            },
          },
        ],
      },
    );

    expect(res.processed).toBe(0);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].message).toContain("Dueño o Cajero");
  });
});
