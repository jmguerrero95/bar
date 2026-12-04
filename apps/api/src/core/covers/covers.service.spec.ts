import { describe, expect, it, vi } from "vitest";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { CoversService } from "./covers.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { RealtimeGateway } from "../realtime/realtime.gateway";
import type { AuditService } from "../audit/audit.service";
import type { PrintingService } from "../printing/printing.service";

interface CoverTicketRow {
  id: string;
  tenantId: string;
  branchId: string;
  cashShiftId: string;
  code: string;
  faceValueCop: number;
  remainingBalanceCop: number;
  paymentMethod: string;
  status: string;
  soldById: string;
  promoterId: string | null;
  customerDoc: string | null;
  customerName: string | null;
  expiresAt: Date;
}

describe("CoversService", () => {
  it("createBatch emits batch with C-XXXX codes, increments shift revenue and enqueues printing", async () => {
    const created: CoverTicketRow[] = [];
    const shiftUpdate = vi.fn().mockResolvedValue({});

    const tx = {
      cashShift: {
        findMany: vi.fn().mockResolvedValue([
          { id: "shift-1", cashRegisterId: "reg-1", status: "OPEN" },
        ]),
        update: shiftUpdate,
      },
      promoter: {
        findFirst: vi.fn().mockResolvedValue({ id: "promo-1", name: "Mateo RRPP" }),
      },
      coverTicket: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(async ({ data }: { data: Omit<CoverTicketRow, "id"> }) => {
          const row = { id: `cov-${created.length + 1}`, ...data };
          created.push(row);
          return row;
        }),
      },
    };

    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };
    const realtime = { emitToBranch: vi.fn() };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };
    const printing = { enqueueCoverTickets: vi.fn().mockResolvedValue(undefined) };

    const service = new CoversService(
      prisma as unknown as PrismaService,
      realtime as unknown as RealtimeGateway,
      audit as unknown as AuditService,
      printing as unknown as PrintingService,
    );

    const res = await service.createBatch("tenant-1", "branch-1", "user-1", {
      faceValueCop: 50000,
      quantity: 3,
      paymentMethod: "NEQUI",
      promoterId: "promo-1",
    });

    expect(res.totalCollectedCop).toBe(150000);
    expect(res.tickets).toHaveLength(3);
    res.tickets.forEach((t) => {
      expect(t.code).toMatch(/^C-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
      expect(t.remainingBalanceCop).toBe(50000);
      expect(t.status).toBe("ACTIVE");
    });
    expect(shiftUpdate).toHaveBeenCalledWith({
      where: { id: "shift-1" },
      data: { grossPaymentsCop: { increment: 150000 } },
    });
    expect(printing.enqueueCoverTickets).toHaveBeenCalledTimes(1);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "COVER_EMITTED" }),
    );
  });

  it("validateCode returns valid for active cover, invalid when exhausted, and expires past-due tickets", async () => {
    const updateMock = vi.fn().mockResolvedValue({});
    const findFirstMock = vi
      .fn()
      .mockResolvedValueOnce({
        id: "c1",
        code: "C-AAAA",
        status: "ACTIVE",
        faceValueCop: 50000,
        remainingBalanceCop: 50000,
        expiresAt: new Date(Date.now() + 3600_000),
        customerName: null,
        promoter: null,
      })
      .mockResolvedValueOnce({
        id: "c2",
        code: "C-BBBB",
        status: "EXHAUSTED",
        faceValueCop: 50000,
        remainingBalanceCop: 0,
        expiresAt: new Date(Date.now() + 3600_000),
        customerName: null,
        promoter: null,
      })
      .mockResolvedValueOnce({
        id: "c3",
        code: "C-CCCC",
        status: "ACTIVE",
        faceValueCop: 50000,
        remainingBalanceCop: 50000,
        expiresAt: new Date(Date.now() - 60_000),
        customerName: null,
        promoter: null,
      });

    const service = new CoversService(
      {
        coverTicket: { findFirst: findFirstMock, update: updateMock },
      } as unknown as PrismaService,
      { emitToBranch: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn() } as unknown as AuditService,
    );

    const active = await service.validateCode("tenant-1", "branch-1", "c-aaaa");
    expect(active.isValid).toBe(true);
    expect(active.status).toBe("ACTIVE");

    const exhausted = await service.validateCode("tenant-1", "branch-1", "C-BBBB");
    expect(exhausted.isValid).toBe(false);
    expect(exhausted.status).toBe("EXHAUSTED");

    const expired = await service.validateCode("tenant-1", "branch-1", "C-CCCC");
    expect(expired.isValid).toBe(false);
    expect(expired.status).toBe("EXPIRED");
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: "c3" },
      data: { status: "EXPIRED" },
    });
  });

  it("redeemOnOrder supports partial consumption keeping cover ACTIVE and full exhaustion marking cover EXHAUSTED", async () => {
    const coverUpdate = vi.fn().mockImplementation(async ({ data }: { data: { remainingBalanceCop: number; status: string } }) => ({
      id: "cov-1",
      code: "C-7788",
      ...data,
    }));
    const orderUpdate = vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "ord-1",
      tableId: "table-1",
      totalCop: 30000,
      paidCop: Number(data.paidCop ?? 0),
      status: String(data.status ?? "OPEN"),
    }));
    const tableUpdate = vi.fn().mockResolvedValue({});
    const paymentCreate = vi.fn().mockResolvedValue({});
    const redemptionCreate = vi.fn().mockResolvedValue({ id: "red-1" });

    // Scenario 1: Cover 50.000 on Order 30.000 -> leaves 20.000 ACTIVE and pays order
    const txPartial = {
      order: {
        findFirst: vi.fn().mockResolvedValue({
          id: "ord-1",
          tableId: "table-1",
          cashShiftId: "shift-1",
          status: "OPEN",
          totalCop: 30000,
          paidCop: 0,
        }),
        update: orderUpdate,
      },
      coverTicket: {
        findFirst: vi.fn().mockResolvedValue({
          id: "cov-1",
          code: "C-7788",
          status: "ACTIVE",
          faceValueCop: 50000,
          remainingBalanceCop: 50000,
          expiresAt: new Date(Date.now() + 3600_000),
        }),
        update: coverUpdate,
      },
      coverRedemption: { create: redemptionCreate },
      payment: { create: paymentCreate },
      table: { update: tableUpdate },
    };

    const servicePartial = new CoversService(
      {
        $transaction: vi.fn(async (cb: (client: typeof txPartial) => Promise<unknown>) => cb(txPartial)),
      } as unknown as PrismaService,
      { emitToBranch: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditService,
    );

    const partialRes = await servicePartial.redeemOnOrder("tenant-1", "branch-1", "user-1", "ord-1", {
      code: "C-7788",
    });

    expect(partialRes.appliedCop).toBe(30000);
    expect(partialRes.remainingCoverBalanceCop).toBe(20000);
    expect(partialRes.coverStatus).toBe("ACTIVE");
    expect(partialRes.order.status).toBe("PAID");
    expect(tableUpdate).toHaveBeenCalledWith({
      where: { id: "table-1" },
      data: { status: "FREE" },
    });

    // Scenario 2: Cover 50.000 on Order 120.000 -> EXHAUSTED, order remains OPEN with paidCop 50.000
    const orderUpdateExhaust = vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "ord-2",
      tableId: "table-2",
      totalCop: 120000,
      paidCop: Number(data.paidCop ?? 0),
      status: "OPEN",
    }));
    const txExhaust = {
      order: {
        findFirst: vi.fn().mockResolvedValue({
          id: "ord-2",
          tableId: "table-2",
          cashShiftId: "shift-1",
          status: "OPEN",
          totalCop: 120000,
          paidCop: 0,
        }),
        update: orderUpdateExhaust,
      },
      coverTicket: {
        findFirst: vi.fn().mockResolvedValue({
          id: "cov-2",
          code: "C-9900",
          status: "ACTIVE",
          faceValueCop: 50000,
          remainingBalanceCop: 50000,
          expiresAt: new Date(Date.now() + 3600_000),
        }),
        update: vi.fn().mockResolvedValue({
          id: "cov-2",
          code: "C-9900",
          remainingBalanceCop: 0,
          status: "EXHAUSTED",
        }),
      },
      coverRedemption: { create: vi.fn().mockResolvedValue({ id: "red-2" }) },
      payment: { create: vi.fn().mockResolvedValue({}) },
      table: { update: vi.fn() },
    };

    const serviceExhaust = new CoversService(
      {
        $transaction: vi.fn(async (cb: (client: typeof txExhaust) => Promise<unknown>) => cb(txExhaust)),
      } as unknown as PrismaService,
      { emitToBranch: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditService,
    );

    const exhaustRes = await serviceExhaust.redeemOnOrder("tenant-1", "branch-1", "user-1", "ord-2", {
      code: "C-9900",
    });

    expect(exhaustRes.appliedCop).toBe(50000);
    expect(exhaustRes.remainingCoverBalanceCop).toBe(0);
    expect(exhaustRes.coverStatus).toBe("EXHAUSTED");
    expect(exhaustRes.order.paidCop).toBe(50000);
    expect(exhaustRes.order.status).toBe("OPEN");
  });

  it("redeemOnOrder rejects already exhausted or expired covers", async () => {
    const txExhausted = {
      order: {
        findFirst: vi.fn().mockResolvedValue({
          id: "ord-1",
          status: "OPEN",
          totalCop: 50000,
          paidCop: 0,
        }),
      },
      coverTicket: {
        findFirst: vi.fn().mockResolvedValue({
          id: "cov-1",
          code: "C-USED",
          status: "EXHAUSTED",
          remainingBalanceCop: 0,
          expiresAt: new Date(Date.now() + 3600_000),
        }),
        update: vi.fn(),
      },
    };

    const service = new CoversService(
      {
        $transaction: vi.fn(async (cb: (client: typeof txExhausted) => Promise<unknown>) => cb(txExhausted)),
      } as unknown as PrismaService,
      { emitToBranch: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn() } as unknown as AuditService,
    );

    await expect(
      service.redeemOnOrder("tenant-1", "branch-1", "user-1", "ord-1", { code: "C-USED" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("redeemOnOrder rejects with ConflictException if concurrent redemption exhausted cover balance", async () => {
    const txRace = {
      order: {
        findFirst: vi.fn().mockResolvedValue({
          id: "ord-1",
          cashShiftId: "shift-1",
          status: "OPEN",
          totalCop: 100000,
          paidCop: 0,
        }),
      },
      coverTicket: {
        findFirst: vi.fn().mockResolvedValue({
          id: "cov-1",
          code: "C-RACE12",
          status: "ACTIVE",
          faceValueCop: 50000,
          remainingBalanceCop: 50000,
          expiresAt: new Date(Date.now() + 3600_000),
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      coverRedemption: { create: vi.fn() },
      payment: { create: vi.fn() },
    };

    const service = new CoversService(
      {
        $transaction: vi.fn(async (cb: (client: typeof txRace) => Promise<unknown>) =>
          cb(txRace),
        ),
      } as unknown as PrismaService,
      { emitToBranch: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn() } as unknown as AuditService,
    );

    await expect(
      service.redeemOnOrder("tenant-1", "branch-1", "user-1", "ord-1", {
        code: "C-RACE12",
      }),
    ).rejects.toThrow(ConflictException);
    expect(txRace.coverRedemption.create).not.toHaveBeenCalled();
    expect(txRace.payment.create).not.toHaveBeenCalled();
  });
});
