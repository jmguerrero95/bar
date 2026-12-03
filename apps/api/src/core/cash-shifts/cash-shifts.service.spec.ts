import { describe, expect, it, vi } from "vitest";
import { ConflictException } from "@nestjs/common";
import { CashShiftsService } from "./cash-shifts.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { RealtimeGateway } from "../realtime/realtime.gateway";
import type { CloseShiftDto } from "./cash-shifts.dto";

interface ShiftRow {
  id: string;
  tenantId: string;
  status: string;
  baseCashCop: number;
  openedAt: Date;
}

interface PaymentRow {
  method: string;
  amountCop: number;
}

interface MovementRow {
  type: string;
  amountCop: number;
}

function createHarness(options?: {
  openOrders?: number;
  payments?: PaymentRow[];
  movements?: MovementRow[];
  paidTips?: number[];
}) {
  const shift: ShiftRow = {
    id: "shift-1",
    tenantId: "tenant-1",
    status: "OPEN",
    baseCashCop: 10000,
    openedAt: new Date("2026-12-02T12:00:00.000Z"),
  };

  const cashShift = {
    findFirst: vi.fn().mockResolvedValue(shift),
    create: vi.fn().mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...shift, ...data }),
    ),
    update: vi.fn().mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...shift, ...data }),
    ),
  };
  const order = {
    count: vi.fn().mockResolvedValue(options?.openOrders ?? 0),
    findMany: vi.fn().mockResolvedValue(
      (options?.paidTips ?? []).map((tipCop) => ({ tipCop })),
    ),
  };
  const payment = {
    findMany: vi.fn().mockResolvedValue(options?.payments ?? []),
  };
  const cashMovement = {
    findMany: vi.fn().mockResolvedValue(options?.movements ?? []),
  };

  const tx = { cashShift, order, payment, cashMovement };

  const prisma = {
    ...tx,
    $transaction: vi.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    ),
  };

  const realtime = { emitToTenant: vi.fn() };

  const service = new CashShiftsService(
    prisma as unknown as PrismaService,
    realtime as unknown as RealtimeGateway,
  );

  return { service, prisma, realtime };
}

function closeDto(overrides: Partial<CloseShiftDto> = {}): CloseShiftDto {
  return {
    countedCashCop: 14500,
    countedNequiCop: 3000,
    countedCardCop: 2000,
    notes: "",
    ...overrides,
  };
}

describe("CashShiftsService.open", () => {
  it("bloquea un segundo turno abierto dentro de la transacción", async () => {
    const { service, prisma } = createHarness();

    await expect(
      service.open("tenant-1", "user-1", { baseCashCop: 10000 }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.cashShift.create).not.toHaveBeenCalled();
  });
});

describe("CashShiftsService.close", () => {
  it("bloquea el cierre cuando hay comandas abiertas", async () => {
    const { service, prisma } = createHarness({ openOrders: 1 });

    await expect(
      service.close("tenant-1", "user-1", "OWNER", closeDto()),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.cashShift.update).not.toHaveBeenCalled();
  });

  it("calcula efectivo esperado y diferencia con la base, pagos y movimientos", async () => {
    const { service, prisma } = createHarness({
      payments: [
        { method: "CASH", amountCop: 5000 },
        { method: "NEQUI", amountCop: 3000 },
        { method: "CARD", amountCop: 2000 },
      ],
      movements: [
        { type: "EXPENSE", amountCop: 1000 },
        { type: "INCOME", amountCop: 500 },
      ],
      paidTips: [1500, 500],
    });

    const result = await service.close(
      "tenant-1",
      "user-1",
      "OWNER",
      closeDto({ countedCashCop: 14000 }),
    );

    expect(prisma.cashShift.update).toHaveBeenCalledWith({
      where: { id: "shift-1" },
      data: expect.objectContaining({
        expectedCashCop: 14500,
        expectedNequiCop: 3000,
        expectedCardCop: 2000,
        discrepancyCashCop: -500,
        discrepancyNequiCop: 0,
        discrepancyCardCop: 0,
        tipsCop: 2000,
      }),
    });
    expect(result).toMatchObject({
      expectedCashCop: 14500,
      discrepancyCashCop: -500,
      tipsCop: 2000,
      status: "CLOSED",
    });
  });

  it("no expone los totales esperados ni diferencias al rol CASHIER", async () => {
    const { service } = createHarness();

    const result = await service.close(
      "tenant-1",
      "user-1",
      "CASHIER",
      closeDto(),
    );

    expect(result).not.toHaveProperty("expectedCashCop");
    expect(result).not.toHaveProperty("expectedNequiCop");
    expect(result).not.toHaveProperty("expectedCardCop");
    expect(result).not.toHaveProperty("discrepancyCashCop");
    expect(result).not.toHaveProperty("discrepancyNequiCop");
    expect(result).not.toHaveProperty("discrepancyCardCop");
    expect(result).toMatchObject({ status: "CLOSED" });
  });
});
