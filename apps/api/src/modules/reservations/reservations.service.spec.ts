import { ConflictException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { ReservationsService } from "./reservations.service";

describe("ReservationsService (V4.0)", () => {
  it("checks in a VIP reservation, applies active event override, credits paid deposit via OTHER, and blocks duplicate check-in", async () => {
    let status: "CONFIRMED" | "SEATED" = "CONFIRMED";
    let tableStatus: "FREE" | "OCCUPIED" = "FREE";
    const createdPayments: { method: string; amountCop: number; reference: string }[] = [];

    const tx = {
      tableReservation: {
        findFirst: vi.fn().mockImplementation(async () => ({
          id: "resv-1",
          tenantId: "tenant-1",
          branchId: "branch-1",
          eventId: "ev-1",
          tableId: "tbl-vip",
          promoterId: "prom-1",
          customerName: "Carlos VIP",
          partySize: 6,
          depositCop: 300000,
          depositPaid: true,
          status,
          notes: "Cumpleaños",
        })),
        update: vi.fn().mockImplementation(async ({ data }: { data: { status: "SEATED"; orderId: string } }) => {
          status = data.status;
          return { id: "resv-1", ...data };
        }),
      },
      table: {
        findFirst: vi.fn().mockImplementation(async () => ({
          id: "tbl-vip",
          name: "Palco 1",
          isActive: true,
          status: tableStatus,
          isVip: true,
          minConsumptionCop: 800000,
          tableGroupId: null,
        })),
        update: vi.fn().mockImplementation(async () => {
          tableStatus = "OCCUPIED";
          return {};
        }),
      },
      venueEvent: {
        findFirst: vi.fn().mockResolvedValue({
          id: "ev-1",
          vipMinConsumptionOverrideCop: 1200000,
          vipDepositOverrideCop: 300000,
        }),
      },
      order: {
        count: vi.fn().mockResolvedValue(4),
        create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "ord-resv-1",
          totalCop: 0,
          ...data,
        })),
      },
      payment: {
        create: vi.fn().mockImplementation(async ({ data }: { data: { method: string; amountCop: number; reference: string } }) => {
          createdPayments.push(data);
          return { id: "pay-1", ...data };
        }),
      },
    };

    const prisma = {
      cashShift: {
        findFirst: vi.fn().mockResolvedValue({ id: "shift-1", status: "OPEN" }),
      },
      $transaction: vi.fn().mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
    };

    const realtime = { emitToBranch: vi.fn() };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };

    const service = new ReservationsService(
      prisma as never,
      realtime as never,
      audit as never,
    );

    const result = await service.checkIn("tenant-1", "branch-1", "user-1", "resv-1", {});
    expect(result.order.minConsumptionCop).toBe(1200000);
    expect(result.order.paidCop).toBe(300000);
    expect(result.order.eventId).toBe("ev-1");
    expect(createdPayments[0]).toMatchObject({
      method: "OTHER",
      amountCop: 300000,
    });
    expect(status).toBe("SEATED");
    expect(tableStatus).toBe("OCCUPIED");

    await expect(
      service.checkIn("tenant-1", "branch-1", "user-1", "resv-1", {}),
    ).rejects.toThrow(ConflictException);
  });
});
