import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { lockBranchProductRow, lockProductsOrdered } from "../prisma/tx-lock.util";
import { AuditService } from "../audit/audit.service";
import { CreatePurchaseDto } from "./purchases.dto";

@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(tenantId: string, branchId: string, from?: string, to?: string) {
    const start = from ? new Date(`${from}T00:00:00.000-05:00`) : undefined;
    const end = to ? new Date(`${to}T23:59:59.999-05:00`) : undefined;
    const dateFilter =
      start && end && !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())
        ? { purchasedAt: { gte: start, lte: end } }
        : {};

    return this.prisma.purchaseInvoice.findMany({
      where: { tenantId, branchId, ...dateFilter },
      orderBy: { purchasedAt: "desc" },
      take: 50,
      include: {
        user: { select: { id: true, name: true } },
        items: {
          include: {
            product: { select: { id: true, name: true, costCop: true } },
          },
        },
      },
    });
  }

  async create(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreatePurchaseDto,
  ) {
    const productIds = Array.from(new Set(dto.items.map((i) => i.productId)));

    const created = await this.prisma.$transaction(async (tx) => {
      // EN: Always lock products and branchProducts in sorted UUID order to prevent deadlocks under concurrent purchases/sales.
      // ES: Bloquea productos y saldos por sede en orden ascendente de UUID para evitar deadlocks entre compras y ventas simultáneas.
      await lockProductsOrdered(tx, productIds);
      for (const pid of productIds.slice().sort()) {
        await lockBranchProductRow(tx, branchId, pid);
      }

      const products = await tx.product.findMany({
        where: { tenantId, id: { in: productIds } },
        include: {
          branchProducts: { where: { branchId }, take: 1 },
          portions: { select: { id: true, portionsPerBottle: true } },
        },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      if (productMap.size !== productIds.length) {
        throw new BadRequestException("Uno o más productos no pertenecen a este local");
      }

      const fallbackStation = await tx.station.findFirst({
        where: { tenantId, branchId, isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true },
      });

      let totalCop = 0;
      const itemRecords: {
        tenantId: string;
        productId: string;
        quantity: number;
        unitCostCop: number;
        totalCostCop: number;
      }[] = [];

      for (const item of dto.items) {
        const product = productMap.get(item.productId)!;
        if (product.isCombo || product.isPortion) {
          throw new BadRequestException(
            `El producto "${product.name}" es combo o porción; ingresa compras sobre la unidad/botella base`,
          );
        }

        let bp = product.branchProducts[0];
        const currentBranchStock = Math.max(0, bp?.stock ?? 0);
        const currentGlobalStock = Math.max(0, product.stock);
        const currentWeightStock = bp ? currentBranchStock : currentGlobalStock;
        const totalUnits = currentWeightStock + item.quantity;

        const nextCostCop =
          totalUnits > 0
            ? Math.round(
                (currentWeightStock * product.costCop + item.quantity * item.unitCostCop) /
                  totalUnits,
              )
            : item.unitCostCop;

        if (bp) {
          await tx.branchProduct.update({
            where: { id: bp.id },
            data: { stock: { increment: item.quantity } },
          });
          bp.stock += item.quantity;
        } else {
          const createdBp = await tx.branchProduct.create({
            data: {
              tenantId,
              branchId,
              productId: product.id,
              stock: item.quantity,
              minStock: product.minStock,
              isActive: product.isActive,
              stationId: fallbackStation?.id ?? null,
            },
          });
          bp = createdBp;
          product.branchProducts[0] = createdBp;
        }

        await tx.product.update({
          where: { id: product.id },
          data: {
            costCop: nextCostCop,
            stock: { increment: item.quantity },
          },
        });
        product.costCop = nextCostCop;
        product.stock += item.quantity;

        // EN: Cascade recalculated weighted-average cost down to portion/shot child products per bottle.
        // ES: Recalcula en cascada el costo promedio ponderado hacia los tragos/shots derivados de la botella padre.
        for (const portion of product.portions) {
          if (portion.portionsPerBottle && portion.portionsPerBottle > 0) {
            await tx.product.update({
              where: { id: portion.id },
              data: {
                costCop: Math.round(nextCostCop / portion.portionsPerBottle),
              },
            });
          }
        }

        const totalCostCop = item.quantity * item.unitCostCop;
        totalCop += totalCostCop;
        itemRecords.push({
          tenantId,
          productId: product.id,
          quantity: item.quantity,
          unitCostCop: item.unitCostCop,
          totalCostCop,
        });
      }

      const invoice = await tx.purchaseInvoice.create({
        data: {
          tenantId,
          branchId,
          userId,
          supplierName: dto.supplierName.trim(),
          invoiceNumber: dto.invoiceNumber?.trim() || null,
          notes: dto.notes?.trim() || null,
          purchasedAt: dto.purchasedAt ? new Date(dto.purchasedAt) : new Date(),
          totalCop,
          items: {
            create: itemRecords,
          },
        },
        include: {
          user: { select: { id: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, name: true, costCop: true } },
            },
          },
        },
      });

      return invoice;
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "PURCHASE_RECORDED",
      entity: "PurchaseInvoice",
      entityId: created.id,
      metadata: {
        supplierName: created.supplierName,
        invoiceNumber: created.invoiceNumber,
        totalCop: created.totalCop,
        itemsCount: created.items.length,
      },
    });

    return created;
  }
}
