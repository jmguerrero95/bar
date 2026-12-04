import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenException } from "@nestjs/common";
import * as bcrypt from "bcrypt";
import { OrdersService } from "./orders.service";
import type { PrismaService } from "../../core/prisma/prisma.service";
import type { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import type { AuditService } from "../../core/audit/audit.service";

vi.mock("bcrypt", () => ({
  compare: vi.fn().mockResolvedValue(true),
  hash: vi.fn().mockResolvedValue("hashed"),
}));

describe("OrdersService VIP Palcos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
  });

  it("create inherits minConsumptionCop and registers reserve depositCop automatically for VIP tables", async () => {
    const orderCreate = vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "order-vip-1",
      ...data,
    }));
    const paymentCreate = vi.fn().mockResolvedValue({ id: "pay-deposit" });
    const tableUpdate = vi.fn().mockResolvedValue({});

    const tx = {
      table: {
        findFirst: vi.fn().mockResolvedValue({
          id: "table-vip",
          tenantId: "tenant-1",
          branchId: "branch-1",
          name: "Palco VIP 1",
          isActive: true,
          status: "FREE",
          isVip: true,
          minConsumptionCop: 1500000,
          depositCop: 300000,
        }),
        update: tableUpdate,
      },
      promoter: {
        findFirst: vi.fn().mockResolvedValue({ id: "promo-1" }),
      },
      order: {
        count: vi.fn().mockResolvedValue(4),
        create: orderCreate,
      },
      payment: { create: paymentCreate },
    };

    const prisma = {
      cashShift: {
        findFirst: vi.fn().mockResolvedValue({ id: "shift-1", status: "OPEN" }),
      },
      table: {
        findUnique: vi.fn().mockResolvedValue({ id: "table-vip", name: "Palco VIP 1" }),
      },
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };

    const service = new OrdersService(
      prisma as unknown as PrismaService,
      { emitToBranch: vi.fn(), emitToHq: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn() } as unknown as AuditService,
    );

    const created = await service.create("tenant-1", "branch-1", "waiter-1", {
      type: "TABLE",
      tableId: "table-vip",
      promoterId: "promo-1",
    });

    expect(created.minConsumptionCop).toBe(1500000);
    expect(created.paidCop).toBe(300000);
    expect(paymentCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId: "order-vip-1",
        amountCop: 300000,
        reference: "Abono Reserva Palco",
      }),
    });
    expect(tableUpdate).toHaveBeenCalledWith({
      where: { id: "table-vip" },
      data: { status: "OCCUPIED" },
    });
  });

  it("applyVipPenalty adds missing consumption shortfall as line item and recalculates order totals", async () => {
    const orderItemCreate = vi.fn().mockResolvedValue({ id: "item-penalty" });
    const orderUpdate = vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "order-vip-1",
      orderNumber: 5,
      tableId: "table-vip",
      paidCop: 300000,
      status: "OPEN",
      ...data,
    }));

    const tx = {
      order: {
        findFirst: vi.fn().mockResolvedValue({
          id: "order-vip-1",
          orderNumber: 5,
          status: "OPEN",
          tableId: "table-vip",
          subtotalCop: 1100000,
          discountCop: 0,
          tipCop: 0,
          paidCop: 300000,
          minConsumptionCop: 1500000,
        }),
        update: orderUpdate,
      },
      category: {
        findUnique: vi.fn().mockResolvedValue({ id: "cat-vip", name: "Cargos VIP" }),
      },
      product: {
        findFirst: vi.fn().mockResolvedValue({ id: "prod-penalty", name: "Consumo Mínimo No Alcanzado" }),
      },
      orderItem: {
        create: orderItemCreate,
        findMany: vi.fn().mockResolvedValue([
          { status: "DELIVERED", totalPriceCop: 1100000 },
          { status: "DELIVERED", totalPriceCop: 400000 },
        ]),
      },
    };

    const auditLog = vi.fn().mockResolvedValue(undefined);
    const service = new OrdersService(
      {
        $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
        table: { findUnique: vi.fn().mockResolvedValue({ id: "table-vip", name: "Palco VIP 1" }) },
      } as unknown as PrismaService,
      { emitToBranch: vi.fn(), emitToHq: vi.fn() } as unknown as RealtimeGateway,
      { log: auditLog } as unknown as AuditService,
    );

    const updated = await service.applyVipPenalty("tenant-1", "branch-1", "cashier-1", "order-vip-1", {});

    expect(orderItemCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        unitPriceCop: 400000,
        totalPriceCop: 400000,
      }),
    });
    expect(updated.subtotalCop).toBe(1500000);
    expect(updated.totalCop).toBe(1500000);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "VIP_PENALTY_APPLIED" }),
    );
  });

  it("waiveVipPenalty requires valid Owner PIN, lowers minConsumptionCop to actual consumption, and logs audit", async () => {
    const orderUpdate = vi.fn().mockResolvedValue({
      id: "order-vip-1",
      tableId: "table-vip",
      totalCop: 900000,
      paidCop: 0,
      status: "OPEN",
      minConsumptionCop: 900000,
    });
    const auditLog = vi.fn().mockResolvedValue(undefined);

    const order = {
      findFirst: vi.fn().mockResolvedValue({
        id: "order-vip-1",
        orderNumber: 9,
        status: "OPEN",
        subtotalCop: 900000,
        discountCop: 0,
        minConsumptionCop: 1500000,
      }),
      update: orderUpdate,
    };

    const prisma = {
      user: {
        findMany: vi.fn().mockResolvedValue([
          { id: "owner-1", name: "Carlos Dueño", pinHash: "pin-hash" },
        ]),
      },
      order,
      table: {
        findUnique: vi.fn().mockResolvedValue({ id: "table-vip", name: "Palco VIP 1" }),
      },
      $transaction: vi.fn(async (cb: (client: { order: typeof order }) => Promise<unknown>) =>
        cb({ order }),
      ),
    };

    const service = new OrdersService(
      prisma as unknown as PrismaService,
      { emitToBranch: vi.fn(), emitToHq: vi.fn() } as unknown as RealtimeGateway,
      { log: auditLog } as unknown as AuditService,
    );

    const waived = await service.waiveVipPenalty("tenant-1", "branch-1", "cashier-1", "order-vip-1", {
      adminPin: "1234",
      reason: "Autorizado por cumpleaños cliente frecuente",
    });

    expect(waived.minConsumptionCop).toBe(900000);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "VIP_PENALTY_WAIVED" }),
    );

    vi.mocked(bcrypt.compare).mockResolvedValueOnce(false as never);
    await expect(
      service.waiveVipPenalty("tenant-1", "branch-1", "cashier-1", "order-vip-1", {
        adminPin: "0000",
        reason: "Intento inválido",
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
