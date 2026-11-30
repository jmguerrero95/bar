import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(tenantId: string) {
    const shift = await this.prisma.cashShift.findFirst({
      where: { tenantId, status: "OPEN" },
    });
    if (!shift) {
      return {
        activeShiftId: null,
        paidSalesCop: 0,
        openTabsCop: 0,
        byMethod: { CASH: 0, NEQUI: 0, CARD: 0, OTHER: 0 },
        expensesCop: 0,
        voidsCount: 0,
        voidsTotalCop: 0,
      };
    }

    const payments = await this.prisma.payment.findMany({
      where: { tenantId, cashShiftId: shift.id },
    });
    const byMethod = { CASH: 0, NEQUI: 0, CARD: 0, OTHER: 0 };
    let paidSalesCop = 0;
    for (const p of payments) {
      byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amountCop;
      paidSalesCop += p.amountCop;
    }

    const openOrders = await this.prisma.order.findMany({
      where: { tenantId, cashShiftId: shift.id, status: "OPEN" },
    });
    const openTabsCop = openOrders.reduce((s, o) => s + (o.totalCop - o.paidCop), 0);

    const movements = await this.prisma.cashMovement.findMany({
      where: { tenantId, cashShiftId: shift.id, type: "EXPENSE" },
    });
    const expensesCop = movements.reduce((s, m) => s + m.amountCop, 0);

    const voids = await this.prisma.voidLog.findMany({
      where: { tenantId, createdAt: { gte: shift.openedAt } },
    });
    const voidsCount = voids.length;
    const voidsTotalCop = voids.reduce((s, v) => s + v.amountCop, 0);

    return {
      activeShiftId: shift.id,
      paidSalesCop,
      openTabsCop,
      byMethod,
      expensesCop,
      voidsCount,
      voidsTotalCop,
    };
  }

  async voids(tenantId: string) {
    const shift = await this.prisma.cashShift.findFirst({
      where: { tenantId, status: "OPEN" },
    });
    const where: { tenantId: string; createdAt?: { gte: Date } } = { tenantId };
    if (shift) where.createdAt = { gte: shift.openedAt };
    const logs = await this.prisma.voidLog.findMany({
      where,
      include: {
        order: { include: { table: true } },
        orderItem: { include: { product: true } },
        requestedBy: true,
        authorizedBy: true,
      },
      orderBy: { createdAt: "desc" },
    });
    return logs.map((v) => ({
      id: v.id,
      voidLogId: v.id,
      tableName: v.order.table?.name ?? "Barra",
      productName: v.orderItem.product.name,
      amountCop: v.amountCop,
      reason: v.reason,
      requestedByName: v.requestedBy.name,
      authorizedByName: v.authorizedBy.name,
      createdAt: v.createdAt,
    }));
  }

  async lowStock(tenantId: string) {
    const products = await this.prisma.product.findMany({
      where: { tenantId, trackInventory: true, isActive: true },
    });
    return products.filter((p) => p.stock <= p.minStock);
  }
}