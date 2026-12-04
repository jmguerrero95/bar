import { describe, expect, it, vi } from "vitest";
import { ConflictException } from "@nestjs/common";
import { CashShiftsService } from "./cash-shifts.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { RealtimeGateway } from "../realtime/realtime.gateway";
import type { CloseShiftDto } from "./cash-shifts.dto";

interface ShiftRow {
  id: string;
  tenantId: string;
  branchId: string;
  cashRegisterId: string;
  status: string;
  baseCashCop: number;
  openedAt: Date;
}

interface PaymentRow {
  method: string;
  amountCop: number;
  reference?: string | null;
}

interface MovementRow {
  type: string;
  amountCop: number;
}

interface CoverTicketRow {
  faceValueCop: number;
  paymentMethod: string;
}

function createHarness(options?: {
  openOrders?: number;
  otherOpenShifts?: number;
  existingShift?: ShiftRow | null;
  payments?: PaymentRow[];
  movements?: MovementRow[];
  paidTips?: number[];
  covers?: CoverTicketRow[];
  register?: { id: string; name: string; isActive: boolean } | null;
}) {
  const shift: ShiftRow = {
    id: "shift-1",
    tenantId: "tenant-1",
    branchId: "branch-1",
    cashRegisterId: options?.register?.id ?? "reg-1",
    status: "OPEN",
    baseCashCop: 10000,
    openedAt: new Date("2026-12-02T12:00:00.000Z"),
  };

  const registerRecord =
    options?.register === undefined
      ? { id: "reg-1", name: "Caja Principal", isActive: true }
      : options.register;

  const cashRegister = {
    findFirst: vi.fn().mockResolvedValue(registerRecord),
    findMany: vi
      .fn()
      .mockResolvedValue(registerRecord ? [registerRecord] : []),
  };

  const cashShift = {
    findFirst: vi
      .fn()
      .mockResolvedValue(
        options?.existingShift === undefined ? shift : options.existingShift,
      ),
    findMany: vi.fn().mockResolvedValue([shift]),
    count: vi.fn().mockResolvedValue(options?.otherOpenShifts ?? 0),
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
  const coverTicket = {
    findMany: vi.fn().mockResolvedValue(options?.covers ?? []),
  };

  const tx = { cashRegister, cashShift, order, payment, cashMovement, coverTicket };

  const prisma = {
    ...tx,
    $transaction: vi.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    ),
  };

  const realtime = { emitToBranch: vi.fn(), emitToHq: vi.fn() };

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
  it("bloquea un segundo turno abierto dentro de la transacción en la misma caja", async () => {
    const { service, prisma } = createHarness();

    await expect(
      service.open("tenant-1", "branch-1", "user-1", { baseCashCop: 10000 }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.cashShift.create).not.toHaveBeenCalled();
  });

  it("permite abrir una segunda caja simultáneamente en la misma sede", async () => {
    const { service, prisma, realtime } = createHarness({
      existingShift: null,
      register: { id: "reg-2", name: "Barra VIP", isActive: true },
    });

    const result = await service.open("tenant-1", "branch-1", "user-1", {
      cashRegisterId: "reg-2",
      baseCashCop: 50000,
    });

    expect(prisma.cashShift.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "tenant-1",
          branchId: "branch-1",
          cashRegisterId: "reg-2",
          baseCashCop: 50000,
        }),
      }),
    );
    expect(result).toMatchObject({ cashRegisterId: "reg-2", status: "OPEN" });
    expect(realtime.emitToBranch).toHaveBeenCalledTimes(1);
  });
});

describe("CashShiftsService.close", () => {
  it("bloquea el cierre del último turno cuando hay comandas abiertas", async () => {
    const { service, prisma } = createHarness({
      openOrders: 1,
      otherOpenShifts: 0,
    });

    await expect(
      service.close("tenant-1", "branch-1", "user-1", "OWNER", closeDto()),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.cashShift.update).not.toHaveBeenCalled();
  });

  it("permite cerrar una caja aunque haya comandas abiertas si otra caja sigue abierta", async () => {
    const { service, prisma } = createHarness({
      openOrders: 2,
      otherOpenShifts: 1,
    });

    const result = await service.close(
      "tenant-1",
      "branch-1",
      "user-1",
      "OWNER",
      closeDto({ cashRegisterId: "reg-1", countedCashCop: 10000, countedNequiCop: 0, countedCardCop: 0 }),
    );

    expect(prisma.cashShift.update).toHaveBeenCalled();
    expect(result).toMatchObject({ status: "CLOSED" });
  });

  it("calcula efectivo esperado, recaudo bruto y alerta HQ en faltante", async () => {
    const { service, prisma, realtime } = createHarness({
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
      "branch-1",
      "user-1",
      "OWNER",
      closeDto({ countedCashCop: 14000 }),
    );

    expect(prisma.cashShift.update).toHaveBeenCalledWith({
      where: { id: "shift-1" },
      data: expect.objectContaining({
        grossPaymentsCop: 10000,
        expectedCashCop: 14500,
        expectedNequiCop: 3000,
        expectedCardCop: 2000,
        discrepancyCashCop: -500,
        discrepancyNequiCop: 0,
        discrepancyCardCop: 0,
        tipsCop: 2000,
      }),
      include: { cashRegister: { select: { id: true, name: true } } },
    });
    expect(result).toMatchObject({
      grossPaymentsCop: 10000,
      expectedCashCop: 14500,
      discrepancyCashCop: -500,
      tipsCop: 2000,
      status: "CLOSED",
    });
    expect(realtime.emitToHq).toHaveBeenCalledWith(
      "tenant-1",
      "hq:alert",
      expect.objectContaining({
        type: "SHIFT_SHORTAGE",
        branchId: "branch-1",
        discrepancyCop: -500,
      }),
    );
  });

  it("no expone los totales esperados ni diferencias al rol CASHIER", async () => {
    const { service } = createHarness();

    const result = await service.close(
      "tenant-1",
      "branch-1",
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

  it("evita doble conteo cuando un cover emitido en taquilla se redime en el mismo turno", async () => {
    const { service } = createHarness({
      covers: [{ faceValueCop: 50000, paymentMethod: "CASH" }],
      payments: [
        { method: "OTHER", amountCop: 50000, reference: "Cover C-AB12CD" },
      ],
    });

    const result = await service.close(
      "tenant-1",
      "branch-1",
      "user-1",
      "OWNER",
      closeDto({ countedCashCop: 60000 }),
    );

    expect(result).toMatchObject({
      grossPaymentsCop: 50000,
      expectedCashCop: 60000,
      discrepancyCashCop: 0,
    });
  });
});
