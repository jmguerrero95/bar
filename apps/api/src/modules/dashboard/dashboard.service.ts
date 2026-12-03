import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(tenantId: string, branchId: string) {
    const openShifts = await this.prisma.cashShift.findMany({
      where: { tenantId, branchId, status: "OPEN" },
      include: { cashRegister: { select: { id: true, name: true } } },
      orderBy: { openedAt: "asc" },
    });

    if (openShifts.length === 0) {
      return {
        activeShiftId: null,
        openShiftsCount: 0,
        byRegister: [],
        paidSalesCop: 0,
        netSalesCop: 0,
        cogsCop: 0,
        grossProfitCop: 0,
        grossMarginPct: 0,
        tipsCop: 0,
        discountsTotalCop: 0,
        openTabsCop: 0,
        byMethod: { CASH: 0, NEQUI: 0, CARD: 0, OTHER: 0 },
        expensesCop: 0,
        voidsCount: 0,
        voidsTotalCop: 0,
        hourlySales: [],
        topProducts: [],
      };
    }

    const shiftIds = openShifts.map((s) => s.id);
    const earliestOpenedAt = openShifts[0].openedAt;

    const [
      payments,
      openOrders,
      movements,
      paidOrders,
      discountedOrders,
      voids,
      orderItems,
    ] = await Promise.all([
      this.prisma.payment.findMany({
        where: { tenantId, branchId, cashShiftId: { in: shiftIds } },
      }),
      this.prisma.order.findMany({
        where: { tenantId, branchId, status: "OPEN" },
      }),
      this.prisma.cashMovement.findMany({
        where: {
          tenantId,
          branchId,
          cashShiftId: { in: shiftIds },
          type: "EXPENSE",
        },
      }),
      this.prisma.order.findMany({
        where: {
          tenantId,
          branchId,
          cashShiftId: { in: shiftIds },
          status: "PAID",
        },
        select: { tipCop: true },
      }),
      this.prisma.order.findMany({
        where: {
          tenantId,
          branchId,
          cashShiftId: { in: shiftIds },
          status: { in: ["OPEN", "PAID"] },
        },
        select: { discountCop: true },
      }),
      this.prisma.voidLog.findMany({
        where: { tenantId, branchId, createdAt: { gte: earliestOpenedAt } },
      }),
      this.prisma.orderItem.findMany({
        where: {
          tenantId,
          branchId,
          order: { cashShiftId: { in: shiftIds } },
        },
        include: {
          product: true,
          order: { select: { status: true } },
        },
      }),
    ]);

    const byMethod = { CASH: 0, NEQUI: 0, CARD: 0, OTHER: 0 };
    const byShiftMap = new Map<string, number>();
    let paidSalesCop = 0;
    for (const p of payments) {
      byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amountCop;
      byShiftMap.set(p.cashShiftId, (byShiftMap.get(p.cashShiftId) ?? 0) + p.amountCop);
      paidSalesCop += p.amountCop;
    }

    const byRegister = openShifts.map((s) => ({
      registerId: s.cashRegister.id,
      registerName: s.cashRegister.name,
      shiftId: s.id,
      paidSalesCop: byShiftMap.get(s.id) ?? 0,
    }));

    const openTabsCop = openOrders.reduce(
      (s, o) => s + Math.max(0, o.totalCop - o.paidCop),
      0,
    );
    const expensesCop = movements.reduce((s, m) => s + m.amountCop, 0);
    const tipsCop = paidOrders.reduce((sum, order) => sum + order.tipCop, 0);
    const netSalesCop = Math.max(0, paidSalesCop - tipsCop);
    const discountsTotalCop = discountedOrders.reduce(
      (sum, order) => sum + order.discountCop,
      0,
    );
    const voidsCount = voids.length;
    const voidsTotalCop = voids.reduce((s, v) => s + v.amountCop, 0);

    const hourlyMap = new Map<string, number>();
    for (const p of payments) {
      const hour =
        new Intl.DateTimeFormat("en-GB", {
          hour: "2-digit",
          hour12: false,
          timeZone: "America/Bogota",
        }).format(new Date(p.createdAt)) + ":00";
      hourlyMap.set(hour, (hourlyMap.get(hour) ?? 0) + p.amountCop);
    }
    const hourlySales = Array.from(hourlyMap.entries())
      .map(([hour, totalCop]) => ({ hour, totalCop }))
      .sort((a, b) => a.hour.localeCompare(b.hour));

    const productMap = new Map<
      string,
      { productName: string; quantity: number; totalCop: number }
    >();
    let cogsCop = 0;
    for (const it of orderItems) {
      if (it.status === "VOIDED") continue;
      if (it.order.status === "PAID") {
        const unitCost =
          (it.unitCostCop && it.unitCostCop > 0 ? it.unitCostCop : it.product.costCop) ?? 0;
        cogsCop += unitCost * it.quantity;
      }
      const cur = productMap.get(it.productId) ?? {
        productName: it.product.name,
        quantity: 0,
        totalCop: 0,
      };
      cur.quantity += it.quantity;
      cur.totalCop += it.totalPriceCop;
      productMap.set(it.productId, cur);
    }
    const grossProfitCop = netSalesCop - cogsCop;
    const grossMarginPct =
      netSalesCop > 0 ? Number(((grossProfitCop / netSalesCop) * 100).toFixed(1)) : 0;
    const topProducts = Array.from(productMap.values())
      .sort((a, b) => b.totalCop - a.totalCop)
      .slice(0, 5);

    return {
      activeShiftId: openShifts[0].id,
      openShiftsCount: openShifts.length,
      byRegister,
      paidSalesCop,
      netSalesCop,
      cogsCop,
      grossProfitCop,
      grossMarginPct,
      tipsCop,
      discountsTotalCop,
      openTabsCop,
      byMethod,
      expensesCop,
      voidsCount,
      voidsTotalCop,
      hourlySales,
      topProducts,
    };
  }

  async voids(tenantId: string, branchId: string) {
    const earliestShift = await this.prisma.cashShift.findFirst({
      where: { tenantId, branchId, status: "OPEN" },
      orderBy: { openedAt: "asc" },
    });
    const where: { tenantId: string; branchId: string; createdAt?: { gte: Date } } = {
      tenantId,
      branchId,
    };
    if (earliestShift) where.createdAt = { gte: earliestShift.openedAt };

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

  async lowStock(tenantId: string, branchId: string) {
    const branchProducts = await this.prisma.branchProduct.findMany({
      where: {
        tenantId,
        branchId,
        isActive: true,
        product: { trackInventory: true, isActive: true },
      },
      include: { product: true },
      orderBy: { stock: "asc" },
    });

    return branchProducts
      .filter((bp) => bp.stock <= bp.minStock)
      .map((bp) => ({
        id: bp.product.id,
        name: bp.product.name,
        stock: bp.stock,
        minStock: bp.minStock,
        trackInventory: bp.product.trackInventory,
      }));
  }
}
