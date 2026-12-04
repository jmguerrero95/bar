import { ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";
import {
  resolveBogotaDateRange,
  sumShiftDiscrepancyCop,
} from "../../core/utils/bogota-date.util";

function groupByBranchId<T extends { branchId: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    let list = map.get(row.branchId);
    if (!list) {
      list = [];
      map.set(row.branchId, list);
    }
    list.push(row);
  }
  return map;
}

@Injectable()
export class HqService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(
    tenantId: string,
    allBranches: boolean,
    from?: string,
    to?: string,
    city?: string,
  ) {
    if (!allBranches) {
      throw new ForbiddenException("Acceso exclusivo para administración nacional");
    }

    const { fromStr, toStr, start, end } = resolveBogotaDateRange(from, to);

    const allActiveBranches = await this.prisma.branch.findMany({
      where: { tenantId, isActive: true },
      orderBy: [{ city: "asc" }, { createdAt: "asc" }],
    });

    const cities = Array.from(new Set(allActiveBranches.map((b) => b.city))).sort(
      (a, b) => a.localeCompare(b),
    );

    const branches =
      city && city !== "ALL"
        ? allActiveBranches.filter((b) => b.city === city)
        : allActiveBranches;
    const branchIds = branches.map((b) => b.id);

    if (branchIds.length === 0) {
      return {
        range: { from: fromStr, to: toStr },
        cities,
        kpis: {
          totalNetSalesCop: 0,
          totalOpenTabsCop: 0,
          totalTipsCop: 0,
          activeBranchesCount: 0,
          openShiftsCount: 0,
          totalOccupiedTables: 0,
          totalTables: 0,
        },
        branches: [],
        alerts: [],
      };
    }

    const [
      payments,
      paidOrders,
      openOrders,
      tables,
      openShifts,
      closedShifts,
      voidLogs,
    ] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          tenantId,
          branchId: { in: branchIds },
          createdAt: { gte: start, lte: end },
        },
        select: { branchId: true, amountCop: true },
      }),
      this.prisma.order.findMany({
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: "PAID",
          closedAt: { gte: start, lte: end },
        },
        select: { branchId: true, tipCop: true, discountCop: true },
      }),
      this.prisma.order.findMany({
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: "OPEN",
        },
        select: { branchId: true, totalCop: true, paidCop: true },
      }),
      this.prisma.table.findMany({
        where: { tenantId, branchId: { in: branchIds }, isActive: true },
        select: { branchId: true, status: true },
      }),
      this.prisma.cashShift.findMany({
        where: { tenantId, branchId: { in: branchIds }, status: "OPEN" },
        select: { branchId: true },
      }),
      this.prisma.cashShift.findMany({
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: "CLOSED",
          closedAt: { gte: start, lte: end },
        },
        include: {
          branch: { select: { name: true } },
          closedBy: { select: { name: true } },
        },
      }),
      this.prisma.voidLog.findMany({
        where: {
          tenantId,
          branchId: { in: branchIds },
          createdAt: { gte: start, lte: end },
        },
        include: {
          branch: { select: { name: true } },
          orderItem: { include: { product: { select: { name: true } } } },
          requestedBy: { select: { name: true } },
          authorizedBy: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const paymentsByBranch = groupByBranchId(payments);
    const paidByBranch = groupByBranchId(paidOrders);
    const openByBranch = groupByBranchId(openOrders);
    const tablesByBranch = groupByBranchId(tables);
    const openShiftsByBranch = groupByBranchId(openShifts);
    const closedShiftsByBranch = groupByBranchId(closedShifts);
    const voidsByBranch = groupByBranchId(voidLogs);

    const branchRows = branches.map((b) => {
      const bPayments = paymentsByBranch.get(b.id) ?? [];
      const bPaidOrders = paidByBranch.get(b.id) ?? [];
      const bOpenOrders = openByBranch.get(b.id) ?? [];
      const bTables = tablesByBranch.get(b.id) ?? [];
      const bOpenShifts = openShiftsByBranch.get(b.id) ?? [];
      const bClosedShifts = closedShiftsByBranch.get(b.id) ?? [];
      const bVoids = voidsByBranch.get(b.id) ?? [];

      const gross = bPayments.reduce((s, p) => s + p.amountCop, 0);
      const tipsCop = bPaidOrders.reduce((s, o) => s + o.tipCop, 0);
      const discountsCop = bPaidOrders.reduce((s, o) => s + o.discountCop, 0);
      const netSalesCop = Math.max(0, gross - tipsCop);
      const ordersCount = bPaidOrders.length;
      const avgTicketCop = ordersCount > 0 ? Math.round(netSalesCop / ordersCount) : 0;
      const openTabsCop = bOpenOrders.reduce(
        (s, o) => s + Math.max(0, o.totalCop - o.paidCop),
        0,
      );
      const voidsCount = bVoids.length;
      const voidsTotalCop = bVoids.reduce((s, v) => s + v.amountCop, 0);
      const denom = netSalesCop + voidsTotalCop;
      const voidRatePct =
        denom > 0 ? Number(((voidsTotalCop / denom) * 100).toFixed(1)) : 0;
      const discrepancyCop = bClosedShifts.reduce(
        (s, cs) => s + sumShiftDiscrepancyCop(cs),
        0,
      );
      const occupiedTables = bTables.filter((t) => t.status !== "FREE").length;

      return {
        branchId: b.id,
        name: b.name,
        code: b.code,
        city: b.city,
        netSalesCop,
        openTabsCop,
        tipsCop,
        discountsCop,
        ordersCount,
        avgTicketCop,
        voidsCount,
        voidsTotalCop,
        voidRatePct,
        discrepancyCop,
        occupiedTables,
        totalTables: bTables.length,
        openShiftsCount: bOpenShifts.length,
      };
    });

    const voidAlerts = voidLogs.slice(0, 30).map((v) => ({
      id: `void-${v.id}`,
      type: "VOID_CREATED" as const,
      branchId: v.branchId,
      branchName: v.branch.name,
      title: `Anulación: ${v.orderItem.product.name}`,
      detail: `${v.reason} · Solicitó ${v.requestedBy.name} · Autorizó ${v.authorizedBy.name}`,
      amountCop: v.amountCop,
      createdAt: v.createdAt.toISOString(),
    }));

    const shiftAlerts = closedShifts
      .map((cs) => ({ cs, diff: sumShiftDiscrepancyCop(cs) }))
      .filter((x) => x.diff < 0)
      .map(({ cs, diff }) => ({
        id: `shift-${cs.id}`,
        type: "SHIFT_SHORTAGE" as const,
        branchId: cs.branchId,
        branchName: cs.branch.name,
        title: "Faltante en cierre de caja",
        detail: `Cajero: ${cs.closedBy?.name ?? "—"}`,
        amountCop: Math.abs(diff),
        createdAt: (cs.closedAt ?? cs.openedAt).toISOString(),
      }));

    const alerts = [...voidAlerts, ...shiftAlerts]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30);

    return {
      range: { from: fromStr, to: toStr },
      cities,
      kpis: {
        totalNetSalesCop: branchRows.reduce((s, r) => s + r.netSalesCop, 0),
        totalOpenTabsCop: branchRows.reduce((s, r) => s + r.openTabsCop, 0),
        totalTipsCop: branchRows.reduce((s, r) => s + r.tipsCop, 0),
        activeBranchesCount: branchRows.length,
        openShiftsCount: branchRows.reduce((s, r) => s + r.openShiftsCount, 0),
        totalOccupiedTables: branchRows.reduce((s, r) => s + r.occupiedTables, 0),
        totalTables: branchRows.reduce((s, r) => s + r.totalTables, 0),
      },
      branches: branchRows,
      alerts,
    };
  }
}
