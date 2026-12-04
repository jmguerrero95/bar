import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";
import { AuditService } from "../../core/audit/audit.service";
import { resolveBogotaDateRange } from "../../core/utils/bogota-date.util";
import type { UpdateTipConfigDto } from "./operations.dto";

@Injectable()
export class TipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getConfig(tenantId: string, branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: {
        tipPoolEnabled: true,
        tipWaiterPct: true,
        tipBartenderPct: true,
        tipCashierPct: true,
        tipHousePct: true,
      },
    });
    if (!branch) throw new NotFoundException("Sede no encontrada");
    return branch;
  }

  async updateConfig(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: UpdateTipConfigDto,
  ) {
    const existing = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException("Sede no encontrada");

    const updated = await this.prisma.branch.update({
      where: { id: existing.id },
      data: {
        tipPoolEnabled: dto.tipPoolEnabled,
        tipWaiterPct: dto.tipWaiterPct,
        tipBartenderPct: dto.tipBartenderPct,
        tipCashierPct: dto.tipCashierPct,
        tipHousePct: dto.tipHousePct,
      },
      select: {
        tipPoolEnabled: true,
        tipWaiterPct: true,
        tipBartenderPct: true,
        tipCashierPct: true,
        tipHousePct: true,
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "TIP_CONFIG_UPDATED",
      entity: "Branch",
      entityId: branchId,
      metadata: updated,
    });
    return updated;
  }

  async getSettlement(
    tenantId: string,
    branchId: string,
    from?: string,
    to?: string,
  ) {
    const { fromStr, toStr, start, end } = resolveBogotaDateRange(from, to);

    const [config, paidOrders, staff] = await Promise.all([
      this.getConfig(tenantId, branchId),
      this.prisma.order.findMany({
        where: {
          tenantId,
          branchId,
          status: "PAID",
          closedAt: { gte: start, lte: end },
          tipCop: { gt: 0 },
        },
        select: {
          waiterId: true,
          tipCop: true,
          waiter: { select: { id: true, name: true, role: true } },
        },
      }),
      this.prisma.user.findMany({
        where: {
          tenantId,
          isActive: true,
          role: { in: ["WAITER", "BARTENDER", "CASHIER"] },
          OR: [{ allBranches: true }, { branches: { some: { branchId } } }],
        },
        select: { id: true, name: true, role: true },
        orderBy: { name: "asc" },
      }),
    ]);

    const directTipsByUser = new Map<string, number>();
    let totalTipsCop = 0;
    for (const o of paidOrders) {
      totalTipsCop += o.tipCop;
      directTipsByUser.set(
        o.waiterId,
        (directTipsByUser.get(o.waiterId) ?? 0) + o.tipCop,
      );
    }

    // EN: House share is computed as remainder so rounded pools always sum exactly to totalTipsCop.
    // ES: La parte de la casa absorbe el residuo de redondeo para conservar exactamente el total en COP.
    const waiterPoolCop = config.tipPoolEnabled
      ? Math.round((totalTipsCop * config.tipWaiterPct) / 100)
      : totalTipsCop;
    const bartenderPoolCop = config.tipPoolEnabled
      ? Math.round((totalTipsCop * config.tipBartenderPct) / 100)
      : 0;
    const cashierPoolCop = config.tipPoolEnabled
      ? Math.round((totalTipsCop * config.tipCashierPct) / 100)
      : 0;
    const houseShareCop = config.tipPoolEnabled
      ? Math.max(0, totalTipsCop - waiterPoolCop - bartenderPoolCop - cashierPoolCop)
      : 0;

    const waiters = staff.filter((u) => u.role === "WAITER");
    const bartenders = staff.filter((u) => u.role === "BARTENDER");
    const cashiers = staff.filter((u) => u.role === "CASHIER");

    const distributeEvenly = (pool: number, count: number): number[] => {
      if (count <= 0 || pool <= 0) return [];
      const base = Math.floor(pool / count);
      let rem = pool - base * count;
      return Array.from({ length: count }, () => {
        const extra = rem > 0 ? 1 : 0;
        if (rem > 0) rem -= 1;
        return base + extra;
      });
    };

    const waiterShares = distributeEvenly(waiterPoolCop, waiters.length);
    const bartenderShares = distributeEvenly(bartenderPoolCop, bartenders.length);
    const cashierShares = distributeEvenly(cashierPoolCop, cashiers.length);

    const settlementRows = [
      ...waiters.map((u, idx) => {
        const directCop = directTipsByUser.get(u.id) ?? 0;
        return {
          userId: u.id,
          name: u.name,
          role: u.role,
          directCop,
          poolShareCop: config.tipPoolEnabled ? waiterShares[idx] : directCop,
        };
      }),
      ...bartenders.map((u, idx) => ({
        userId: u.id,
        name: u.name,
        role: u.role,
        directCop: directTipsByUser.get(u.id) ?? 0,
        poolShareCop: config.tipPoolEnabled ? bartenderShares[idx] : 0,
      })),
      ...cashiers.map((u, idx) => ({
        userId: u.id,
        name: u.name,
        role: u.role,
        directCop: directTipsByUser.get(u.id) ?? 0,
        poolShareCop: config.tipPoolEnabled ? cashierShares[idx] : 0,
      })),
    ];

    // Also include owners/extra waiters who collected direct tips directly if not in staff roles
    const includedIds = new Set(settlementRows.map((r) => r.userId));
    for (const o of paidOrders) {
      if (!includedIds.has(o.waiterId)) {
        includedIds.add(o.waiterId);
        const directCop = directTipsByUser.get(o.waiterId) ?? 0;
        settlementRows.push({
          userId: o.waiterId,
          name: o.waiter.name,
          role: o.waiter.role,
          directCop,
          poolShareCop: config.tipPoolEnabled ? 0 : directCop,
        });
      }
    }

    return {
      range: { from: fromStr, to: toStr },
      config,
      summary: {
        totalTipsCop,
        waiterPoolCop,
        bartenderPoolCop,
        cashierPoolCop,
        houseShareCop,
        ordersWithTipsCount: paidOrders.length,
      },
      staff: settlementRows,
    };
  }
}
