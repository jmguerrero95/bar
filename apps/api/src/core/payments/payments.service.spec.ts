import { describe, expect, it, vi } from "vitest";
import { BadRequestException } from "@nestjs/common";
import { PaymentsService } from "./payments.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { RealtimeGateway } from "../realtime/realtime.gateway";
import type { CreatePaymentsDto } from "./payments.dto";

interface OrderRow {
  id: string;
  tenantId: string;
  status: string;
  totalCop: number;
  paidCop: number;
  tableId: string | null;
  cashShiftId: string;
}

interface CreatedPayment {
  data: {
    method: string;
    amountCop: number;
  };
}

function createHarness(order: OrderRow) {
  const tx = {
    order: {
      findFirst: vi.fn().mockResolvedValue(order),
      update: vi.fn().mockResolvedValue({
        ...order,
        paidCop: order.totalCop,
        status: "PAID",
      }),
    },
    payment: {
      create: vi.fn().mockResolvedValue({}),
    },
    table: {
      update: vi.fn().mockResolvedValue({}),
    },
  };

  const prisma = {
    $transaction: vi.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    ),
    order: {
      findUnique: vi.fn().mockResolvedValue({
        ...order,
        paidCop: order.totalCop,
        status: "PAID",
      }),
    },
  };

  const realtime = { emitToTenant: vi.fn() };

  const service = new PaymentsService(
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
    totalCop: 10000,
    paidCop: 0,
    tableId: "table-1",
    cashShiftId: "shift-1",
    ...overrides,
  };
}

function createdPayments(tx: ReturnType<typeof createHarness>["tx"]): CreatedPayment[] {
  return tx.payment.create.mock.calls.map(
    (call) => call[0] as CreatedPayment,
  );
}

describe("PaymentsService.create", () => {
  it("pago exacto en efectivo cierra la orden y libera la mesa sin vueltas", async () => {
    const { service, tx } = createHarness(baseOrder());
    const dto: CreatePaymentsDto = {
      payments: [{ method: "CASH", amountCop: 10000 }],
    };

    const result = await service.create("tenant-1", "user-1", "order-1", dto);

    expect(result.changeCop).toBe(0);
    expect(tx.payment.create).toHaveBeenCalledTimes(1);
    expect(createdPayments(tx)[0].data).toMatchObject({
      method: "CASH",
      amountCop: 10000,
    });
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({ paidCop: 10000, status: "PAID" }),
    });
    expect(tx.table.update).toHaveBeenCalledWith({
      where: { id: "table-1" },
      data: { status: "FREE" },
    });
  });

  it("efectivo mayor al saldo calcula vueltas y registra solo el monto neto", async () => {
    const { service, tx } = createHarness(baseOrder());
    const dto: CreatePaymentsDto = {
      payments: [{ method: "CASH", amountCop: 15000 }],
    };

    const result = await service.create("tenant-1", "user-1", "order-1", dto);

    expect(result.changeCop).toBe(5000);
    expect(createdPayments(tx)[0].data.amountCop).toBe(10000);
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({ paidCop: 10000, status: "PAID" }),
    });
  });

  it("pago mixto aplica primero Nequi y devuelve vueltas únicamente sobre efectivo", async () => {
    const { service, tx } = createHarness(baseOrder());
    const dto: CreatePaymentsDto = {
      payments: [
        { method: "CASH", amountCop: 6000 },
        { method: "NEQUI", amountCop: 6000 },
      ],
    };

    const result = await service.create("tenant-1", "user-1", "order-1", dto);

    expect(result.changeCop).toBe(2000);
    const payments = createdPayments(tx).map((p) => ({
      method: p.data.method,
      amountCop: p.data.amountCop,
    }));
    expect(payments).toEqual([
      { method: "NEQUI", amountCop: 6000 },
      { method: "CASH", amountCop: 4000 },
    ]);
    expect(tx.order.update).toHaveBeenCalledWith({
      where: { id: "order-1" },
      data: expect.objectContaining({ paidCop: 10000, status: "PAID" }),
    });
  });

  it("pago digital mayor al saldo lanza BadRequestException", async () => {
    const { service, tx } = createHarness(baseOrder());
    const dto: CreatePaymentsDto = {
      payments: [{ method: "NEQUI", amountCop: 12000 }],
    };

    await expect(
      service.create("tenant-1", "user-1", "order-1", dto),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();
  });
});
