import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { ReportsService } from "./reports.service";
import type { PrismaService } from "../../core/prisma/prisma.service";

function createHarness() {
  const createdAt = new Date("2026-12-03T18:00:00.000Z");

  const prisma = {
    branch: {
      findFirst: vi.fn().mockResolvedValue({ id: "branch-1" }),
    },
    userBranch: {
      findFirst: vi.fn().mockResolvedValue({ branchId: "branch-1" }),
    },
    payment: {
      findMany: vi.fn().mockResolvedValue([
        { method: "CASH", amountCop: 40000, createdAt },
        { method: "NEQUI", amountCop: 26000, createdAt },
      ]),
    },
    order: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: "order-1",
          tipCop: 4000,
          discountCop: 2000,
          totalCop: 44000,
          closedAt: createdAt,
          waiterId: "w-1",
          waiter: { id: "w-1", name: "Mateo", role: "WAITER" },
        },
        {
          id: "order-2",
          tipCop: 2000,
          discountCop: 0,
          totalCop: 22000,
          closedAt: createdAt,
          waiterId: "w-1",
          waiter: { id: "w-1", name: "Mateo", role: "WAITER" },
        },
      ]),
    },
    cashMovement: {
      findMany: vi.fn().mockResolvedValue([{ type: "EXPENSE", amountCop: 5000 }]),
    },
    voidLog: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: "v-1",
          amountCop: 10000,
          createdAt,
          requestedById: "w-1",
          requestedBy: { id: "w-1", name: "Mateo", role: "WAITER" },
        },
      ]),
    },
    orderItem: {
      findMany: vi.fn().mockResolvedValue([
        {
          productId: "p-1",
          quantity: 4,
          unitCostCop: 3000,
          totalPriceCop: 48000,
          product: { name: "Club Colombia", costCop: 3000, category: { id: "c-1", name: "Cervezas" } },
        },
        {
          productId: "p-2",
          quantity: 1,
          unitCostCop: 6000,
          totalPriceCop: 14000,
          product: { name: "Picada", costCop: 6000, category: { id: "c-2", name: "Cocina" } },
        },
      ]),
    },
    cashShift: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  };

  const service = new ReportsService(prisma as unknown as PrismaService);
  return { service, prisma };
}

const baseFilter = {
  tenantId: "tenant-1",
  userId: "owner-1",
  allBranches: true,
  requestedBranchId: "ALL",
  from: "2026-12-03",
  to: "2026-12-03",
};

describe("ReportsService", () => {
  it("calcula ventas netas, propinas, ticket promedio, métodos y top productos", async () => {
    const { service } = createHarness();

    const overview = await service.overview(baseFilter);

    expect(overview.kpis).toEqual({
      netSalesCop: 60000,
      cogsCop: 18000,
      grossProfitCop: 42000,
      grossMarginPct: 70,
      grossCollectedCop: 66000,
      tipsCop: 6000,
      discountsCop: 2000,
      expensesCop: 5000,
      voidsCount: 1,
      voidsTotalCop: 10000,
      ordersCount: 2,
      avgTicketCop: 30000,
    });
    expect(overview.byMethod).toMatchObject({ CASH: 40000, NEQUI: 26000 });
    expect(overview.dailySeries).toHaveLength(1);
    expect(overview.topProducts[0].productName).toBe("Club Colombia");
  });

  it("calcula desempeño del equipo y porcentaje de anulación", async () => {
    const { service } = createHarness();

    const staff = await service.staff(baseFilter);

    expect(staff).toHaveLength(1);
    expect(staff[0]).toMatchObject({
      name: "Mateo",
      ordersCount: 2,
      netSalesCop: 60000,
      tipsCop: 6000,
      avgTicketCop: 30000,
      voidsRequestedCount: 1,
      voidsAmountCop: 10000,
      voidRatePct: 14.3,
    });
  });

  it("genera archivos CSV con BOM UTF-8 y XLSX válido", async () => {
    const { service } = createHarness();

    const csv = await service.exportReport("csv", "sales", baseFilter);
    const csvText = csv.buffer.toString("utf8");
    expect(csv.contentType).toContain("text/csv");
    expect(csvText.startsWith("\uFEFF")).toBe(true);
    expect(csvText).toContain("Ventas Netas (COP)");
    expect(csvText).toContain("60000");

    const xlsx = await service.exportReport("xlsx", "sales", baseFilter);
    expect(xlsx.contentType).toContain("spreadsheetml.sheet");
    expect(xlsx.buffer.length).toBeGreaterThan(500);
    // ZIP/XLSX magic bytes PK
    expect(xlsx.buffer[0]).toBe(0x50);
    expect(xlsx.buffer[1]).toBe(0x4b);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Ventas Diarias",
      "Top Productos",
      "Rentabilidad",
      "Métodos y Categorías",
    ]);

    const methodsSheet = wb.getWorksheet("Métodos y Categorías");
    const lastMethodsRow = methodsSheet?.lastRow?.getCell(1).value;
    expect(lastMethodsRow).not.toBe("TOTAL");

    const profitSheet = wb.getWorksheet("Rentabilidad");
    const lastProfitRow = profitSheet?.lastRow?.getCell(1).value;
    expect(lastProfitRow).not.toBe("TOTAL");
  });

  it("sanitizes leading formula prefixes (=,+,-,@) against CSV/Excel formula injection", async () => {
    const { service, prisma } = createHarness();
    const evilCreatedAt = new Date("2026-12-03T18:00:00.000Z");
    prisma.order.findMany = vi.fn().mockResolvedValue([
      {
        id: "order-evil",
        tipCop: 0,
        discountCop: 0,
        totalCop: 10000,
        closedAt: evilCreatedAt,
        waiterId: "w-evil",
        waiter: { id: "w-evil", name: "=CMD('calc')", role: "WAITER" },
      },
    ]);
    prisma.orderItem.findMany = vi.fn().mockResolvedValue([
      {
        productId: "p-evil",
        quantity: 2,
        unitCostCop: 1000,
        totalPriceCop: 10000,
        product: {
          name: "=CMD('calc')",
          costCop: 1000,
          category: { id: "c-evil", name: "+SUM(A1:A2)" },
        },
      },
    ]);

    const csv = await service.exportReport("csv", "staff", baseFilter);
    const csvText = csv.buffer.toString("utf8");
    expect(csvText).toContain("'=CMD('calc')");
    expect(csvText).not.toContain("\n=CMD");

    const xlsx = await service.exportReport("xlsx", "sales", baseFilter);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.buffer);
    const topProductsSheet = wb.getWorksheet("Top Productos");
    const cellValues: string[] = [];
    topProductsSheet?.eachRow((row) => {
      row.eachCell((cell) => {
        if (typeof cell.value === "string") cellValues.push(cell.value);
      });
    });
    expect(cellValues).toContain("'=CMD('calc')");
    expect(cellValues).toContain("'+SUM(A1:A2)");
  });
});
