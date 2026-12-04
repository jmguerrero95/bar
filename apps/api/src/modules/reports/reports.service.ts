import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import ExcelJS from "exceljs";
import { PrismaService } from "../../core/prisma/prisma.service";

export interface ReportFilter {
  tenantId: string;
  userId: string;
  allBranches: boolean;
  requestedBranchId?: string;
  headerBranchId?: string;
  from?: string;
  to?: string;
  cashRegisterId?: string;
}

const ROLE_LABELS_ES: Record<string, string> = {
  OWNER: "Dueño",
  CASHIER: "Cajero",
  WAITER: "Mesero",
  BARTENDER: "Barra / Cocina",
};

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private todayBogota(): string {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
    }).format(new Date());
  }

  private bogotaDateKey(date: Date): string {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
    }).format(date);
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
      throw new BadRequestException("El rango máximo de reporte es de 366 días");
    }
    return { fromStr, toStr, start, end };
  }

  private async resolveBranchScope(
    filter: ReportFilter,
  ): Promise<{ branchIds: string[] | null; singleBranchId: string | null }> {
    const rawBranchId = filter.requestedBranchId?.trim() || filter.headerBranchId?.trim();

    if (rawBranchId === "ALL") {
      if (!filter.allBranches) {
        throw new ForbiddenException("No tienes permiso para consolidar todas las sedes");
      }
      return { branchIds: null, singleBranchId: null };
    }

    if (rawBranchId) {
      if (filter.allBranches) {
        const branch = await this.prisma.branch.findFirst({
          where: { id: rawBranchId, tenantId: filter.tenantId },
          select: { id: true },
        });
        if (!branch) throw new ForbiddenException("Sede inválida");
        return { branchIds: [branch.id], singleBranchId: branch.id };
      }
      const assignment = await this.prisma.userBranch.findFirst({
        where: {
          tenantId: filter.tenantId,
          userId: filter.userId,
          branchId: rawBranchId,
        },
        select: { branchId: true },
      });
      if (!assignment) throw new ForbiddenException("No tienes acceso a esta sede");
      return { branchIds: [assignment.branchId], singleBranchId: assignment.branchId };
    }

    if (filter.allBranches) {
      const first = await this.prisma.branch.findFirst({
        where: { tenantId: filter.tenantId, isActive: true },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      return first
        ? { branchIds: [first.id], singleBranchId: first.id }
        : { branchIds: null, singleBranchId: null };
    }

    const assigned = await this.prisma.userBranch.findFirst({
      where: { tenantId: filter.tenantId, userId: filter.userId },
      orderBy: { createdAt: "asc" },
      select: { branchId: true },
    });
    if (!assigned) throw new ForbiddenException("Usuario sin sede asignada");
    return { branchIds: [assigned.branchId], singleBranchId: assigned.branchId };
  }

  async overview(filter: ReportFilter) {
    const { fromStr, toStr, start, end } = this.resolveDateRange(filter.from, filter.to);
    const { branchIds } = await this.resolveBranchScope(filter);
    const branchWhere = branchIds ? { branchId: { in: branchIds } } : {};
    const registerShiftWhere = filter.cashRegisterId
      ? { cashShift: { cashRegisterId: filter.cashRegisterId } }
      : {};

    const [payments, paidOrders, expenses, voids, orderItems] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          ...registerShiftWhere,
          createdAt: { gte: start, lte: end },
        },
      }),
      this.prisma.order.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          ...registerShiftWhere,
          status: "PAID",
          closedAt: { gte: start, lte: end },
        },
        select: {
          id: true,
          tipCop: true,
          discountCop: true,
          totalCop: true,
          closedAt: true,
        },
      }),
      this.prisma.cashMovement.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          ...registerShiftWhere,
          type: "EXPENSE",
          createdAt: { gte: start, lte: end },
        },
      }),
      this.prisma.voidLog.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          createdAt: { gte: start, lte: end },
        },
      }),
      this.prisma.orderItem.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          status: { not: "VOIDED" },
          order: {
            status: "PAID",
            closedAt: { gte: start, lte: end },
            ...(filter.cashRegisterId
              ? { cashShift: { cashRegisterId: filter.cashRegisterId } }
              : {}),
          },
        },
        include: {
          product: {
            include: { category: { select: { id: true, name: true } } },
          },
        },
      }),
    ]);

    const byMethod = { CASH: 0, NEQUI: 0, CARD: 0, OTHER: 0 };
    const dailyCollected = new Map<string, number>();
    let grossCollectedCop = 0;

    for (const p of payments) {
      byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amountCop;
      grossCollectedCop += p.amountCop;
      const key = this.bogotaDateKey(new Date(p.createdAt));
      dailyCollected.set(key, (dailyCollected.get(key) ?? 0) + p.amountCop);
    }

    const dailyTips = new Map<string, number>();
    let tipsCop = 0;
    let discountsCop = 0;
    for (const o of paidOrders) {
      tipsCop += o.tipCop;
      discountsCop += o.discountCop;
      if (o.closedAt) {
        const key = this.bogotaDateKey(new Date(o.closedAt));
        dailyTips.set(key, (dailyTips.get(key) ?? 0) + o.tipCop);
      }
    }

    const netSalesCop = Math.max(0, grossCollectedCop - tipsCop);
    const ordersCount = paidOrders.length;
    const avgTicketCop = ordersCount > 0 ? Math.round(netSalesCop / ordersCount) : 0;
    const expensesCop = expenses.reduce((s, e) => s + e.amountCop, 0);
    const voidsCount = voids.length;
    const voidsTotalCop = voids.reduce((s, v) => s + v.amountCop, 0);

    const allDates = new Set<string>([
      ...dailyCollected.keys(),
      ...dailyTips.keys(),
    ]);
    const dailySeries = Array.from(allDates)
      .sort((a, b) => a.localeCompare(b))
      .map((date) => {
        const collected = dailyCollected.get(date) ?? 0;
        const tips = dailyTips.get(date) ?? 0;
        return {
          date,
          grossCollectedCop: collected,
          tipsCop: tips,
          netSalesCop: Math.max(0, collected - tips),
        };
      });

    const catMap = new Map<string, { categoryName: string; quantity: number; totalCop: number }>();
    const prodMap = new Map<
      string,
      {
        productName: string;
        categoryName: string;
        quantity: number;
        totalCop: number;
        costCop: number;
        marginPct: number;
      }
    >();

    let cogsCop = 0;

    for (const it of orderItems) {
      const unitCost =
        (it.unitCostCop && it.unitCostCop > 0 ? it.unitCostCop : it.product.costCop) ?? 0;
      const itemCostCop = unitCost * it.quantity;
      cogsCop += itemCostCop;

      const catName = it.product.category?.name ?? "Sin categoría";
      const catCur = catMap.get(catName) ?? {
        categoryName: catName,
        quantity: 0,
        totalCop: 0,
      };
      catCur.quantity += it.quantity;
      catCur.totalCop += it.totalPriceCop;
      catMap.set(catName, catCur);

      const prodCur = prodMap.get(it.productId) ?? {
        productName: it.product.name,
        categoryName: catName,
        quantity: 0,
        totalCop: 0,
        costCop: 0,
        marginPct: 0,
      };
      prodCur.quantity += it.quantity;
      prodCur.totalCop += it.totalPriceCop;
      prodCur.costCop += itemCostCop;
      prodCur.marginPct =
        prodCur.totalCop > 0
          ? Number((((prodCur.totalCop - prodCur.costCop) / prodCur.totalCop) * 100).toFixed(1))
          : 0;
      prodMap.set(it.productId, prodCur);
    }

    const grossProfitCop = netSalesCop - cogsCop;
    const grossMarginPct =
      netSalesCop > 0 ? Number(((grossProfitCop / netSalesCop) * 100).toFixed(1)) : 0;

    const byCategory = Array.from(catMap.values()).sort(
      (a, b) => b.totalCop - a.totalCop,
    );
    const topProducts = Array.from(prodMap.values())
      .sort((a, b) => b.totalCop - a.totalCop)
      .slice(0, 15);

    return {
      range: { from: fromStr, to: toStr },
      kpis: {
        netSalesCop,
        cogsCop,
        grossProfitCop,
        grossMarginPct,
        grossCollectedCop,
        tipsCop,
        discountsCop,
        expensesCop,
        voidsCount,
        voidsTotalCop,
        ordersCount,
        avgTicketCop,
      },
      dailySeries,
      byMethod,
      byCategory,
      topProducts,
    };
  }

  async staff(filter: ReportFilter) {
    const { start, end } = this.resolveDateRange(filter.from, filter.to);
    const { branchIds } = await this.resolveBranchScope(filter);
    const branchWhere = branchIds ? { branchId: { in: branchIds } } : {};

    const [paidOrders, voids] = await Promise.all([
      this.prisma.order.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          status: "PAID",
          closedAt: { gte: start, lte: end },
        },
        include: {
          waiter: { select: { id: true, name: true, role: true } },
        },
      }),
      this.prisma.voidLog.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          createdAt: { gte: start, lte: end },
        },
        include: {
          requestedBy: { select: { id: true, name: true, role: true } },
        },
      }),
    ]);

    const staffMap = new Map<
      string,
      {
        userId: string;
        name: string;
        role: string;
        ordersCount: number;
        netSalesCop: number;
        tipsCop: number;
        voidsRequestedCount: number;
        voidsAmountCop: number;
      }
    >();

    for (const o of paidOrders) {
      const cur = staffMap.get(o.waiterId) ?? {
        userId: o.waiterId,
        name: o.waiter.name,
        role: o.waiter.role,
        ordersCount: 0,
        netSalesCop: 0,
        tipsCop: 0,
        voidsRequestedCount: 0,
        voidsAmountCop: 0,
      };
      cur.ordersCount += 1;
      cur.netSalesCop += Math.max(0, o.totalCop - o.tipCop);
      cur.tipsCop += o.tipCop;
      staffMap.set(o.waiterId, cur);
    }

    for (const v of voids) {
      const cur = staffMap.get(v.requestedById) ?? {
        userId: v.requestedById,
        name: v.requestedBy.name,
        role: v.requestedBy.role,
        ordersCount: 0,
        netSalesCop: 0,
        tipsCop: 0,
        voidsRequestedCount: 0,
        voidsAmountCop: 0,
      };
      cur.voidsRequestedCount += 1;
      cur.voidsAmountCop += v.amountCop;
      staffMap.set(v.requestedById, cur);
    }

    return Array.from(staffMap.values())
      .map((row) => {
        const avgTicketCop =
          row.ordersCount > 0 ? Math.round(row.netSalesCop / row.ordersCount) : 0;
        const denom = row.netSalesCop + row.voidsAmountCop;
        const voidRatePct =
          denom > 0 ? Number(((row.voidsAmountCop / denom) * 100).toFixed(1)) : 0;
        return {
          ...row,
          avgTicketCop,
          voidRatePct,
        };
      })
      .sort((a, b) => b.netSalesCop - a.netSalesCop);
  }

  async promoters(filter: ReportFilter) {
    const { start, end } = this.resolveDateRange(filter.from, filter.to);
    const { branchIds } = await this.resolveBranchScope(filter);
    const branchWhere = branchIds ? { branchId: { in: branchIds } } : {};

    const [promotersList, covers, orders] = await Promise.all([
      this.prisma.promoter.findMany({
        where: {
          tenantId: filter.tenantId,
          ...(branchIds
            ? { OR: [{ branchId: null }, { branchId: { in: branchIds } }] }
            : {}),
        },
        orderBy: { name: "asc" },
      }),
      this.prisma.coverTicket.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          promoterId: { not: null },
          status: { not: "CANCELLED" },
          createdAt: { gte: start, lte: end },
        },
        select: { promoterId: true, faceValueCop: true },
      }),
      this.prisma.order.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          promoterId: { not: null },
          status: "PAID",
          closedAt: { gte: start, lte: end },
        },
        select: {
          promoterId: true,
          subtotalCop: true,
          discountCop: true,
        },
      }),
    ]);

    const aggMap = new Map<
      string,
      {
        promoterId: string;
        name: string;
        phone: string | null;
        isActive: boolean;
        commissionCoverPct: number;
        commissionVipPct: number;
        coversCount: number;
        coversSalesCop: number;
        vipOrdersCount: number;
        vipConsumptionCop: number;
      }
    >();

    for (const p of promotersList) {
      aggMap.set(p.id, {
        promoterId: p.id,
        name: p.name,
        phone: p.phone,
        isActive: p.isActive,
        commissionCoverPct: p.commissionCoverPct,
        commissionVipPct: p.commissionVipPct,
        coversCount: 0,
        coversSalesCop: 0,
        vipOrdersCount: 0,
        vipConsumptionCop: 0,
      });
    }

    for (const c of covers) {
      if (!c.promoterId) continue;
      const cur = aggMap.get(c.promoterId);
      if (!cur) continue;
      cur.coversCount += 1;
      cur.coversSalesCop += c.faceValueCop;
    }

    for (const o of orders) {
      if (!o.promoterId) continue;
      const cur = aggMap.get(o.promoterId);
      if (!cur) continue;
      cur.vipOrdersCount += 1;
      cur.vipConsumptionCop += Math.max(0, o.subtotalCop - o.discountCop);
    }

    return Array.from(aggMap.values())
      .map((row) => {
        const coverCommissionCop = Math.round(
          (row.coversSalesCop * row.commissionCoverPct) / 100,
        );
        const vipCommissionCop = Math.round(
          (row.vipConsumptionCop * row.commissionVipPct) / 100,
        );
        return {
          ...row,
          coverCommissionCop,
          vipCommissionCop,
          totalCommissionCop: coverCommissionCop + vipCommissionCop,
        };
      })
      .filter(
        (r) => r.coversCount > 0 || r.vipOrdersCount > 0 || r.isActive,
      )
      .sort((a, b) => b.totalCommissionCop - a.totalCommissionCop);
  }

  private sanitizeSpreadsheetCell(value: string | number): string | number {
    if (typeof value !== "string") return value;
    return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  }

  private csvCell(value: string | number): string {
    const safe = this.sanitizeSpreadsheetCell(value);
    const str = String(safe);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  private addStyledSheet(
    workbook: ExcelJS.Workbook,
    sheetName: string,
    title: string,
    periodLabel: string,
    headers: string[],
    rows: (string | number)[][],
  ) {
    const sheet = workbook.addWorksheet(sheetName);
    const colCount = Math.max(headers.length, 1);

    const titleRow = sheet.addRow([title]);
    if (colCount > 1) {
      sheet.mergeCells(1, 1, 1, colCount);
    }
    titleRow.height = 26;
    const titleCell = titleRow.getCell(1);
    titleCell.font = { bold: true, size: 13, color: { argb: "FFF59E0B" } };
    titleCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0F172A" },
    };
    titleCell.alignment = { vertical: "middle", horizontal: "left" };

    const metaRow = sheet.addRow([periodLabel]);
    if (colCount > 1) {
      sheet.mergeCells(2, 1, 2, colCount);
    }
    metaRow.getCell(1).font = { italic: true, size: 10, color: { argb: "FF475569" } };

    sheet.addRow([]);

    const headerRow = sheet.addRow(headers);
    headerRow.height = 22;
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF59E0B" },
      };
      cell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
      cell.alignment = { vertical: "middle" };
      cell.border = {
        top: { style: "thin", color: { argb: "FFD97706" } },
        bottom: { style: "thin", color: { argb: "FFD97706" } },
      };
    });

    sheet.views = [{ state: "frozen", ySplit: 4 }];
    sheet.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: 4, column: colCount },
    };

    rows.forEach((rowVals, idx) => {
      const safeVals = rowVals.map((val) => this.sanitizeSpreadsheetCell(val));
      const row = sheet.addRow(safeVals);
      const isAlt = idx % 2 === 1;
      row.eachCell((cell) => {
        if (isAlt) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" },
          };
        }
        cell.border = {
          bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        };
      });
    });

    if (rows.length > 0) {
      const summableCols = headers.map((h) => {
        const lower = h.toLowerCase();
        return (
          h.includes("(COP)") ||
          lower === "comandas" ||
          lower === "unidades" ||
          lower === "cantidad" ||
          lower === "anulaciones"
        );
      });
      if (summableCols.some(Boolean)) {
        const totalsRowValues: (string | number)[] = headers.map((_, colIdx) => {
          if (colIdx === 0) return "TOTAL";
          if (!summableCols[colIdx]) return "";
          return rows.reduce((sum, r) => {
            const v = r[colIdx];
            return sum + (typeof v === "number" ? v : 0);
          }, 0);
        });
        const totalRow = sheet.addRow(totalsRowValues);
        totalRow.height = 22;
        totalRow.eachCell((cell) => {
          cell.font = { bold: true, color: { argb: "FF0F172A" } };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFFEF3C7" },
          };
          cell.border = {
            top: { style: "medium", color: { argb: "FFF59E0B" } },
            bottom: { style: "double", color: { argb: "FFF59E0B" } },
          };
        });
      }
    }

    headers.forEach((header, idx) => {
      const col = sheet.getColumn(idx + 1);
      if (header.includes("(COP)")) {
        col.numFmt = '"$ "#,##0';
      } else if (
        ["comandas", "unidades", "cantidad", "anulaciones"].includes(
          header.toLowerCase(),
        )
      ) {
        col.numFmt = "#,##0";
      } else if (header.includes("%")) {
        col.numFmt = '0.0"%"';
      }
      const maxLen = Math.max(
        header.length,
        ...rows.map((r) => String(r[idx] ?? "").length),
      );
      col.width = Math.min(Math.max(maxLen + 5, 13), 42);
    });
  }

  async exportReport(
    format: "xlsx" | "csv",
    dataset: "sales" | "shifts" | "staff" | "voids" | "promoters",
    filter: ReportFilter,
  ): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
    const { fromStr, toStr, start, end } = this.resolveDateRange(filter.from, filter.to);
    const { branchIds } = await this.resolveBranchScope(filter);
    const branchWhere = branchIds ? { branchId: { in: branchIds } } : {};

    let headers: string[] = [];
    let rows: (string | number)[][] = [];
    let sheetName = "Reporte";
    let salesOverview: Awaited<ReturnType<ReportsService["overview"]>> | null = null;

    if (dataset === "sales") {
      sheetName = "Ventas Diarias";
      const data = await this.overview(filter);
      salesOverview = data;
      headers = [
        "Fecha",
        "Ventas Netas (COP)",
        "Propinas (COP)",
        "Total Recaudado (COP)",
      ];
      rows = data.dailySeries.map((d) => [
        d.date,
        d.netSalesCop,
        d.tipsCop,
        d.grossCollectedCop,
      ]);
    } else if (dataset === "staff") {
      sheetName = "Desempeño Equipo";
      const staff = await this.staff(filter);
      headers = [
        "Empleado",
        "Rol",
        "Comandas",
        "Ventas Netas (COP)",
        "Ticket Promedio (COP)",
        "Propinas (COP)",
        "Anulaciones",
        "Monto Anulado (COP)",
        "% Anulación",
      ];
      rows = staff.map((s) => [
        s.name,
        ROLE_LABELS_ES[s.role] ?? s.role,
        s.ordersCount,
        s.netSalesCop,
        s.avgTicketCop,
        s.tipsCop,
        s.voidsRequestedCount,
        s.voidsAmountCop,
        s.voidRatePct,
      ]);
    } else if (dataset === "shifts") {
      sheetName = "Turnos Cerrados";
      const shifts = await this.prisma.cashShift.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          ...(filter.cashRegisterId
            ? { cashRegisterId: filter.cashRegisterId }
            : {}),
          status: "CLOSED",
          closedAt: { gte: start, lte: end },
        },
        include: {
          branch: { select: { name: true } },
          cashRegister: { select: { name: true } },
          closedBy: { select: { name: true } },
        },
        orderBy: { closedAt: "desc" },
      });
      headers = [
        "Cierre",
        "Sede",
        "Caja",
        "Responsable",
        "Base (COP)",
        "Recaudado (COP)",
        "Propinas (COP)",
        "Esperado Total (COP)",
        "Contado Total (COP)",
        "Descuadre (COP)",
      ];
      rows = shifts.map((s) => {
        const expected =
          (s.expectedCashCop ?? 0) +
          (s.expectedNequiCop ?? 0) +
          (s.expectedCardCop ?? 0);
        const counted =
          (s.countedCashCop ?? 0) +
          (s.countedNequiCop ?? 0) +
          (s.countedCardCop ?? 0);
        const diff =
          (s.discrepancyCashCop ?? 0) +
          (s.discrepancyNequiCop ?? 0) +
          (s.discrepancyCardCop ?? 0);
        return [
          s.closedAt
            ? new Date(s.closedAt).toLocaleString("es-CO", {
                timeZone: "America/Bogota",
              })
            : "",
          s.branch.name,
          s.cashRegister.name,
          s.closedBy?.name ?? "—",
          s.baseCashCop,
          s.grossPaymentsCop,
          s.tipsCop,
          expected,
          counted,
          diff,
        ];
      });
    } else if (dataset === "voids") {
      sheetName = "Anulaciones";
      const voids = await this.prisma.voidLog.findMany({
        where: {
          tenantId: filter.tenantId,
          ...branchWhere,
          createdAt: { gte: start, lte: end },
        },
        include: {
          branch: { select: { name: true } },
          order: { include: { table: { select: { name: true } } } },
          orderItem: { include: { product: { select: { name: true } } } },
          requestedBy: { select: { name: true } },
          authorizedBy: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      headers = [
        "Fecha",
        "Sede",
        "Mesa",
        "Producto",
        "Cantidad",
        "Monto (COP)",
        "Motivo",
        "Solicitó",
        "Autorizó",
      ];
      rows = voids.map((v) => [
        new Date(v.createdAt).toLocaleString("es-CO", {
          timeZone: "America/Bogota",
        }),
        v.branch.name,
        v.order.table?.name ?? "Barra",
        v.orderItem.product.name,
        v.quantity,
        v.amountCop,
        v.reason,
        v.requestedBy.name,
        v.authorizedBy.name,
      ]);
    } else {
      sheetName = "Liquidación RRPP";
      const rowsPromoters = await this.promoters(filter);
      headers = [
        "Promotor",
        "Covers Vendidos",
        "Venta Covers (COP)",
        "% Com. Cover",
        "Comisión Covers (COP)",
        "Mesas / Palcos",
        "Consumo Palcos (COP)",
        "% Com. VIP",
        "Comisión Palcos (COP)",
        "Total a Liquidar (COP)",
      ];
      rows = rowsPromoters.map((p) => [
        p.name,
        p.coversCount,
        p.coversSalesCop,
        p.commissionCoverPct,
        p.coverCommissionCop,
        p.vipOrdersCount,
        p.vipConsumptionCop,
        p.commissionVipPct,
        p.vipCommissionCop,
        p.totalCommissionCop,
      ]);
    }

    const filename = `reporte-${dataset}-${fromStr}-${toStr}.${format}`;

    if (format === "csv") {
      const lines = [headers, ...rows].map((row) =>
        row.map((cell) => this.csvCell(cell)).join(","),
      );
      const csvContent = `\uFEFF${lines.join("\r\n")}`;
      return {
        buffer: Buffer.from(csvContent, "utf8"),
        filename,
        contentType: "text/csv; charset=utf-8",
      };
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Bar Tomadero";
    workbook.created = new Date();
    const generatedAt = new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date());
    const periodLabel = `Periodo: ${fromStr} al ${toStr} · Generado: ${generatedAt}`;

    this.addStyledSheet(
      workbook,
      sheetName,
      `Bar Tomadero · ${sheetName}`,
      periodLabel,
      headers,
      rows,
    );

    if (salesOverview) {
      this.addStyledSheet(
        workbook,
        "Top Productos",
        "Bar Tomadero · Productos Más Vendidos",
        periodLabel,
        ["Producto", "Categoría", "Unidades", "Total (COP)", "Costo (COP)", "% Margen"],
        salesOverview.topProducts.map((p) => [
          p.productName,
          p.categoryName,
          p.quantity,
          p.totalCop,
          p.costCop,
          p.marginPct,
        ]),
      );

      this.addStyledSheet(
        workbook,
        "Rentabilidad",
        "Bar Tomadero · Rentabilidad Real",
        periodLabel,
        ["Indicador", "Valor (COP) / %"],
        [
          ["Ventas Netas", salesOverview.kpis.netSalesCop],
          ["Costo de Ventas (COGS)", salesOverview.kpis.cogsCop],
          ["Utilidad Bruta", salesOverview.kpis.grossProfitCop],
          ["Margen Bruto %", `${salesOverview.kpis.grossMarginPct}%`],
          ["Propinas Recaudadas", salesOverview.kpis.tipsCop],
          ["Gastos Caja Menor", salesOverview.kpis.expensesCop],
        ],
      );

      const methodLabels: Record<string, string> = {
        CASH: "Efectivo",
        NEQUI: "Nequi",
        CARD: "Datáfono",
        OTHER: "Otro",
      };
      const breakdownRows: (string | number)[][] = [
        ...Object.entries(salesOverview.byMethod).map(([m, val]) => [
          "Método de pago",
          methodLabels[m] ?? m,
          0,
          val,
        ]),
        ...salesOverview.byCategory.map((c) => [
          "Categoría",
          c.categoryName,
          c.quantity,
          c.totalCop,
        ]),
      ];
      this.addStyledSheet(
        workbook,
        "Métodos y Categorías",
        "Bar Tomadero · Desglose de Ventas",
        periodLabel,
        ["Tipo", "Concepto", "Unidades", "Total (COP)"],
        breakdownRows,
      );
    }

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      filename,
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
  }
}
