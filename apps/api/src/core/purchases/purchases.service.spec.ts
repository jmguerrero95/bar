import { describe, expect, it, vi } from "vitest";
import { PurchasesService } from "./purchases.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuditService } from "../audit/audit.service";

describe("PurchasesService.create", () => {
  it("incrementa inventario y recalcula el costo promedio ponderado exacto + porciones", async () => {
    const updatedProducts: { id: string; costCop: number; stockIncrement?: number }[] = [];
    const updatedBp: { id: string; increment: number }[] = [];

    const tx = {
      product: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "prod-ron",
            name: "Ron Viejo de Caldas 750ml",
            costCop: 40000,
            stock: 10,
            minStock: 3,
            isActive: true,
            isCombo: false,
            isPortion: false,
            branchProducts: [{ id: "bp-ron", stock: 10 }],
            portions: [{ id: "prod-trago-ron", portionsPerBottle: 15 }],
          },
        ]),
        update: vi.fn().mockImplementation(
          async ({ where, data }: { where: { id: string }; data: { costCop: number; stock?: { increment: number } } }) => {
            updatedProducts.push({
              id: where.id,
              costCop: data.costCop,
              stockIncrement: data.stock?.increment,
            });
            return {};
          },
        ),
      },
      station: {
        findFirst: vi.fn().mockResolvedValue({ id: "st-bar" }),
      },
      branchProduct: {
        update: vi.fn().mockImplementation(
          async ({ where, data }: { where: { id: string }; data: { stock: { increment: number } } }) => {
            updatedBp.push({ id: where.id, increment: data.stock.increment });
            return {};
          },
        ),
        create: vi.fn(),
      },
      purchaseInvoice: {
        create: vi.fn().mockResolvedValue({
          id: "inv-1",
          supplierName: "Dislicores",
          invoiceNumber: "FE-100",
          totalCop: 500000,
          items: [{ id: "pi-1" }],
        }),
      },
    };

    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };

    const service = new PurchasesService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    const invoice = await service.create("tenant-1", "branch-1", "owner-1", {
      supplierName: "Dislicores",
      invoiceNumber: "FE-100",
      items: [{ productId: "prod-ron", quantity: 10, unitCostCop: 50000 }],
    });

    expect(invoice.totalCop).toBe(500000);
    // 10 botellas @ 40.000 + 10 botellas @ 50.000 => 45.000 promedio ponderado
    expect(updatedProducts[0]).toEqual({
      id: "prod-ron",
      costCop: 45000,
      stockIncrement: 10,
    });
    // Trago hijo de 15 porciones por botella => 45.000 / 15 = 3.000
    expect(updatedProducts[1]).toEqual({
      id: "prod-trago-ron",
      costCop: 3000,
      stockIncrement: undefined,
    });
    expect(updatedBp[0]).toEqual({ id: "bp-ron", increment: 10 });
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "PURCHASE_RECORDED", entityId: "inv-1" }),
    );
  });
});
