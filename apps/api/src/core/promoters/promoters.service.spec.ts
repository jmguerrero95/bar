import { describe, expect, it, vi } from "vitest";
import { ReportsService } from "../../modules/reports/reports.service";
import type { PrismaService } from "../prisma/prisma.service";

describe("ReportsService - Promoters (RRPP) Settlement", () => {
  it("computes cross commissions for cover sales and VIP consumption accurately", async () => {
    const prisma = {
      branch: {
        findFirst: vi.fn().mockResolvedValue({ id: "branch-1" }),
      },
      promoter: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "promo-1",
            name: "Sofía RRPP",
            phone: "3001112233",
            isActive: true,
            commissionCoverPct: 10,
            commissionVipPct: 5,
          },
          {
            id: "promo-2",
            name: "Sin Movimiento",
            phone: null,
            isActive: false,
            commissionCoverPct: 10,
            commissionVipPct: 5,
          },
        ]),
      },
      coverTicket: {
        findMany: vi.fn().mockResolvedValue([
          { promoterId: "promo-1", faceValueCop: 50000 },
          { promoterId: "promo-1", faceValueCop: 50000 },
        ]),
      },
      order: {
        findMany: vi.fn().mockResolvedValue([
          { promoterId: "promo-1", subtotalCop: 1100000, discountCop: 100000 },
        ]),
      },
    };

    const service = new ReportsService(prisma as unknown as PrismaService);

    const rows = await service.promoters({
      tenantId: "tenant-1",
      userId: "owner-1",
      allBranches: true,
      requestedBranchId: "branch-1",
      from: "2026-12-01",
      to: "2026-12-03",
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      promoterId: "promo-1",
      name: "Sofía RRPP",
      phone: "3001112233",
      isActive: true,
      commissionCoverPct: 10,
      commissionVipPct: 5,
      coversCount: 2,
      coversSalesCop: 100000,
      vipOrdersCount: 1,
      vipConsumptionCop: 1000000,
      coverCommissionCop: 10000,
      vipCommissionCop: 50000,
      totalCommissionCop: 60000,
    });
  });
});
