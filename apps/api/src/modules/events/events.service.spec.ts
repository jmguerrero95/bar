import { ConflictException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { EventsService } from "./events.service";

const TENANT_ID = "tenant-1";
const BRANCH_ID = "branch-1";
const USER_ID = "owner-1";

function createCommonDeps() {
  return {
    realtime: { emitToBranch: vi.fn() },
    audit: { log: vi.fn().mockResolvedValue(undefined) },
    printing: { enqueueCoverTickets: vi.fn().mockResolvedValue(undefined) },
    telegram: { sendTalentReminder: vi.fn().mockResolvedValue({ ok: true, message: "ok" }) },
  };
}

describe("EventsService (V4.0)", () => {
  it("computes real Event P&L without double-counting redeemed cover balance", async () => {
    const deps = createCommonDeps();
    const prisma = {
      venueEvent: {
        findFirst: vi.fn().mockResolvedValue({
          id: "ev-1",
          name: "Noche Crossover",
          status: "ACTIVE",
          eventDate: new Date("2026-12-10T20:00:00-05:00"),
          startsAt: new Date("2026-12-10T20:00:00-05:00"),
          endsAt: new Date("2026-12-11T04:00:00-05:00"),
          maxCapacity: 300,
          currentOccupancy: 120,
          coverCommissionOverridePct: 10,
          vipCommissionOverridePct: 5,
          ticketTiers: [{ id: "tier-1", name: "General" }],
          artists: [
            {
              id: "tal-1",
              artistName: "DJ Kairo",
              agreedFeeCop: 1000000,
              paidCop: 500000,
              status: "CONFIRMED",
            },
          ],
          expenses: [
            { id: "exp-1", talentBookingId: "tal-1", amountCop: 500000 },
            { id: "exp-2", talentBookingId: null, amountCop: 300000 },
          ],
        }),
      },
      order: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "ord-1",
            totalCop: 1200000,
            tipCop: 100000,
            subtotalCop: 1100000,
            discountCop: 0,
            table: { isVip: true },
            promoter: { id: "prom-1", commissionVipPct: 5 },
            items: [
              {
                quantity: 2,
                unitCostCop: 150000,
                product: { costCop: 150000 },
              },
            ],
          },
        ]),
      },
      coverTicket: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "cov-1",
            faceValueCop: 500000,
            checkedInAt: new Date("2026-12-10T22:00:00-05:00"),
            ticketTierId: "tier-1",
            ticketTier: { id: "tier-1", name: "General" },
            promoter: { id: "prom-1", commissionCoverPct: 10 },
            redemptions: [{ amountCop: 200000 }],
          },
        ]),
      },
    };

    const service = new EventsService(
      prisma as never,
      deps.realtime as never,
      deps.audit as never,
      deps.printing as never,
      deps.telegram as never,
    );

    const pnl = await service.getEventPnl(TENANT_ID, BRANCH_ID, "ev-1");

    // ordersSalesCop = 1,200,000 - 100,000 = 1,100,000
    // netRevenueCop = 1,100,000 + 500,000 - 200,000 = 1,400,000
    // ordersCogsCop = 2 * 150,000 = 300,000
    // talentCost = max(1,000,000, 500,000) = 1,000,000; prod = 300,000
    // rrpp commissions = 10% of 500,000 (50,000) + 5% of 1,100,000 (55,000) = 105,000
    // totalExpenses = 1,405,000 => netProfitCop = 1,400,000 - 300,000 - 1,405,000 = -305,000
    expect(pnl.summary.ordersSalesCop).toBe(1100000);
    expect(pnl.summary.ticketsRedeemedCop).toBe(200000);
    expect(pnl.summary.netRevenueCop).toBe(1400000);
    expect(pnl.summary.ordersCogsCop).toBe(300000);
    expect(pnl.summary.promoterCommissionsCop).toBe(105000);
    expect(pnl.summary.totalExpensesCop).toBe(1405000);
    expect(pnl.summary.netProfitCop).toBe(-305000);
    expect(pnl.summary.attendanceCount).toBe(1);
  });

  it("enforces ticket tier quota atomically and sets EXHAUSTED on entry-only tickets", async () => {
    const deps = createCommonDeps();
    let tierSold = 9;
    const createdCovers: { status: string; remainingBalanceCop: number; cashShiftId: string | null }[] = [];

    const tx = {
      eventTicketTier: {
        findFirst: vi.fn().mockImplementation(async () => ({
          id: "tier-1",
          eventId: "ev-1",
          name: "Preventa",
          priceCop: 40000,
          consumableCop: 0,
          quota: 10,
          soldCount: tierSold,
          validUntil: null,
          isActive: true,
          event: {
            id: "ev-1",
            name: "Fiesta",
            status: "PLANNED",
            endsAt: new Date("2026-12-11T04:00:00-05:00"),
          },
        })),
        update: vi.fn().mockImplementation(async ({ data }: { data: { soldCount: { increment: number } } }) => {
          tierSold += data.soldCount.increment;
          return {};
        }),
      },
      coverTicket: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(async ({ data }: { data: { status: string; remainingBalanceCop: number; cashShiftId: string | null; code: string; faceValueCop: number; expiresAt: Date } }) => {
          createdCovers.push(data);
          return { id: "cov-new", ...data };
        }),
      },
    };

    const prisma = {
      $transaction: vi.fn().mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
    };

    const service = new EventsService(
      prisma as never,
      deps.realtime as never,
      deps.audit as never,
      deps.printing as never,
    );

    // Request 2 when only 1 remains => ConflictException
    await expect(
      service.issueEventTickets(TENANT_ID, BRANCH_ID, USER_ID, "ev-1", {
        ticketTierId: "tier-1",
        quantity: 2,
        paymentMethod: "NEQUI",
        chargeToShift: false,
      }),
    ).rejects.toThrow(ConflictException);

    // Request 1 off-shift (chargeToShift: false) => succeeds with EXHAUSTED status and cashShiftId: null
    const res = await service.issueEventTickets(TENANT_ID, BRANCH_ID, USER_ID, "ev-1", {
      ticketTierId: "tier-1",
      quantity: 1,
      paymentMethod: "NEQUI",
      chargeToShift: false,
    });
    expect(res.tickets).toHaveLength(1);
    expect(createdCovers[0].status).toBe("EXHAUSTED");
    expect(createdCovers[0].remainingBalanceCop).toBe(0);
    expect(createdCovers[0].cashShiftId).toBeNull();
    expect(tierSold).toBe(10);
  });

  it("checks in a door QR ticket once, increments occupancy, and blocks duplicate re-entry", async () => {
    const deps = createCommonDeps();
    let checkedInAt: Date | null = null;
    let branchOccupancy = 10;

    const tx = {
      coverTicket: {
        findFirst: vi.fn().mockImplementation(async () => ({
          id: "cov-1",
          code: "E-AB12CD",
          eventId: "ev-1",
          status: "EXHAUSTED",
          remainingBalanceCop: 0,
          customerName: "Ana",
          checkedInAt,
          expiresAt: new Date(Date.now() + 3600_000),
          ticketTier: { name: "General", validUntil: null, consumableCop: 0 },
          event: { id: "ev-1", name: "Fiesta" },
          promoter: null,
        })),
        update: vi.fn().mockImplementation(async ({ data }: { data: { checkedInAt: Date } }) => {
          checkedInAt = data.checkedInAt;
          return { id: "cov-1", checkedInAt };
        }),
      },
      branch: {
        update: vi.fn().mockImplementation(async () => {
          branchOccupancy += 1;
          return { currentOccupancy: branchOccupancy, maxCapacity: 200 };
        }),
      },
      venueEvent: {
        update: vi.fn().mockResolvedValue({}),
      },
    };

    const prisma = {
      $transaction: vi.fn().mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
    };

    const service = new EventsService(
      prisma as never,
      deps.realtime as never,
      deps.audit as never,
    );

    const first = await service.checkInTicket(TENANT_ID, BRANCH_ID, USER_ID, "e-ab12cd");
    expect(first.ok).toBe(true);
    expect(first.currentOccupancy).toBe(11);

    await expect(
      service.checkInTicket(TENANT_ID, BRANCH_ID, USER_ID, "E-AB12CD"),
    ).rejects.toThrow(ConflictException);
  });

  it("records artist advance off-shift and increments TalentBooking.paidCop", async () => {
    const deps = createCommonDeps();
    let paidCop = 0;

    const tx = {
      talentBooking: {
        findFirst: vi.fn().mockResolvedValue({
          id: "tal-1",
          eventId: "ev-1",
          artistName: "DJ Kairo",
        }),
        update: vi.fn().mockImplementation(async ({ data }: { data: { paidCop: { increment: number } } }) => {
          paidCop += data.paidCop.increment;
          return {};
        }),
      },
      venueEvent: {
        findFirst: vi.fn().mockResolvedValue({ id: "ev-1" }),
      },
      eventExpense: {
        create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "exp-new",
          ...data,
        })),
      },
    };

    const prisma = {
      $transaction: vi.fn().mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
    };

    const service = new EventsService(
      prisma as never,
      deps.realtime as never,
      deps.audit as never,
    );

    const exp = await service.recordExpense(TENANT_ID, BRANCH_ID, USER_ID, {
      talentBookingId: "tal-1",
      concept: "Anticipo 50%",
      amountCop: 500000,
      paymentSource: "BANK_TRANSFER",
    });

    expect(exp.eventId).toBe("ev-1");
    expect(paidCop).toBe(500000);
  });
});
