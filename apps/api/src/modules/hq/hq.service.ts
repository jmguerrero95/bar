import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";

@Injectable()
export class HqService {
  constructor(private readonly prisma: PrismaService) {}

  private todayBogota(): string {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
    }).format(new Date());
  }

  private resolveDateRange(from?: string, to?: string) {
    const today = this.todayBogota();
    const fromStr = from ?? today;
    const toStr = to ?? fromStr;
    const start = new Date(`${fromStr}T00:00:00.000-05:00`);
    const end = new Date(`${toStr}T23:59:59.999-05:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
      throw new BadRequestException("Rango de fechas inválido");
    }
    const diffDays = (end.getTime() - start.getTime()) / 86400000;
    if (diffDays > 366) {
      throw new BadRequestException("El rango máximo permitido es de 366 días");
    }
    return { fromStr, toStr, start, end };
  }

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

    const { fromStr, toStr, start, end } = this.resolveDateRange(from, to);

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

    const branchRows = branches.map((b) => {
      const bPayments = payments.filter((p) => p.branchId === b.id);
      const bPaidOrders = paidOrders.filter((o) => o.branchId === b.id);
      const bOpenOrders = openOrders.filter((o) => o.branchId === b.id);
      const bTables = tables.filter((t) => t.branchId === b.id);
      const bOpenShifts = openShifts.filter((s) => s.branchId === b.id);
      const bClosedShifts = closedShifts.filter((s) => s.branchId === b.id);
      const bVoids = voidLogs.filter((v) => v.branchId === b.id);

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
        (s, cs) =>
          s +
          (cs.discrepancyCashCop ?? 0) +
          (cs.discrepancyNequiCop ?? 0) +
          (cs.discrepancyCardCop ?? 0),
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
      .map((cs) => {
        const diff =
          (cs.discrepancyCashCop ?? 0) +
          (cs.discrepancyNequiCop ?? 0) +
          (cs.discrepancyCardCop ?? 0);
        return { cs, diff };
      })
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
