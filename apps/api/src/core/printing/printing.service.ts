import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as crypto from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { PrintAgentGateway } from "../realtime/print-agent.gateway";
import type { CreatePrinterDto, UpdatePrinterDto } from "./printing.dto";

export interface StationTicketInput {
  orderId: string;
  orderNumber: number;
  tableName: string;
  waiterName: string;
  roundNumber: number;
  items: {
    stationId: string | null;
    productName: string;
    quantity: number;
    notes: string | null;
  }[];
}

export interface CoverTicketPrintInput {
  code: string;
  faceValueCop: number;
  expiresAt: string;
  promoterName?: string | null;
}

@Injectable()
export class PrintingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly printAgent: PrintAgentGateway,
  ) {}

  private clampLimit(limit: number | undefined, fallback: number): number {
    const parsed = Math.trunc(Number(limit));
    const safe = Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
    return Math.min(Math.max(safe, 1), 50);
  }

  async listPrinters(
    tenantId: string,
    branchId: string,
    limit = 10,
    options?: { isOwner?: boolean },
  ) {
    const isOwner = options?.isOwner ?? true;
    const take = this.clampLimit(limit, 10);
    const [printers, recentJobs] = await Promise.all([
      this.prisma.printer.findMany({
        where: { tenantId, branchId },
        orderBy: { createdAt: "asc" },
        include: {
          station: { select: { id: true, name: true, key: true } },
        },
      }),
      isOwner
        ? this.prisma.printJob.findMany({
            where: { tenantId, branchId },
            orderBy: { createdAt: "desc" },
            take,
            select: {
              id: true,
              kind: true,
              status: true,
              error: true,
              createdAt: true,
              printer: { select: { id: true, name: true } },
            },
          })
        : Promise.resolve([]),
    ]);

    return {
      agentOnline: this.printAgent.isAgentOnline(branchId),
      printers: isOwner
        ? printers
        : printers.map(({ host: _h, port: _p, ...rest }) => rest),
      recentJobs,
    };
  }

  async listPrintJobs(tenantId: string, branchId: string, limit = 30) {
    const take = this.clampLimit(limit, 30);
    return this.prisma.printJob.findMany({
      where: { tenantId, branchId },
      orderBy: { createdAt: "desc" },
      take,
      include: {
        printer: { select: { id: true, name: true } },
      },
    });
  }

  async createPrinter(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreatePrinterDto,
  ) {
    if (dto.type === "NETWORK" && !dto.host?.trim()) {
      throw new BadRequestException("Ingresa la IP o host de la impresora de red");
    }
    if (dto.role === "STATION" && dto.stationId) {
      const station = await this.prisma.station.findFirst({
        where: { id: dto.stationId, tenantId, branchId },
      });
      if (!station) throw new BadRequestException("Estación inválida");
    }

    const printer = await this.prisma.printer.create({
      data: {
        tenantId,
        branchId,
        name: dto.name.trim(),
        type: dto.type,
        host: dto.host?.trim() || null,
        port: dto.port ?? 9100,
        widthMm: dto.widthMm ?? 80,
        role: dto.role,
        stationId: dto.role === "STATION" ? dto.stationId ?? null : null,
        openCashDrawer: dto.role === "CASHIER" ? Boolean(dto.openCashDrawer) : false,
        isActive: true,
      },
      include: {
        station: { select: { id: true, name: true, key: true } },
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "PRINTER_CREATED",
      entity: "Printer",
      entityId: printer.id,
      metadata: { name: printer.name, type: printer.type, role: printer.role },
    });

    return printer;
  }

  async updatePrinter(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdatePrinterDto,
  ) {
    const existing = await this.prisma.printer.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Impresora no encontrada");

    const nextType = dto.type ?? existing.type;
    const nextHost =
      dto.host !== undefined ? dto.host?.trim() || null : existing.host;
    if (nextType === "NETWORK" && !nextHost) {
      throw new BadRequestException("Ingresa la IP o host de la impresora de red");
    }

    const nextRole = dto.role ?? existing.role;
    const nextStationId =
      nextRole === "STATION"
        ? dto.stationId !== undefined
          ? dto.stationId
          : existing.stationId
        : null;

    if (nextRole === "STATION" && nextStationId) {
      const station = await this.prisma.station.findFirst({
        where: { id: nextStationId, tenantId, branchId },
      });
      if (!station) throw new BadRequestException("Estación inválida");
    }

    const updated = await this.prisma.printer.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        type: dto.type,
        host: dto.host !== undefined ? dto.host?.trim() || null : undefined,
        port: dto.port,
        widthMm: dto.widthMm,
        role: dto.role,
        stationId: nextStationId,
        openCashDrawer:
          dto.openCashDrawer !== undefined
            ? nextRole === "CASHIER" && dto.openCashDrawer
            : undefined,
        isActive: dto.isActive,
      },
      include: {
        station: { select: { id: true, name: true, key: true } },
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "PRINTER_UPDATED",
      entity: "Printer",
      entityId: updated.id,
      metadata: { name: updated.name, isActive: updated.isActive },
    });

    return updated;
  }

  async deletePrinter(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
  ) {
    const existing = await this.prisma.printer.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Impresora no encontrada");

    await this.prisma.printer.delete({ where: { id } });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "PRINTER_DELETED",
      entity: "Printer",
      entityId: id,
      metadata: { name: existing.name },
    });

    return { success: true };
  }

  async generateAgentToken(
    tenantId: string,
    branchId: string,
    userId: string,
    actorAllBranches = true,
  ) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
    });
    if (!branch) throw new NotFoundException("Sede no encontrada");

    if (!actorAllBranches) {
      const assignment = await this.prisma.userBranch.findFirst({
        where: { tenantId, userId, branchId },
        select: { id: true },
      });
      if (!assignment) {
        throw new ForbiddenException(
          "No tienes permiso para generar el token de otra sede",
        );
      }
    }

    const token = crypto.randomBytes(24).toString("hex");
    const hash = crypto.createHash("sha256").update(token).digest("hex");

    await this.prisma.branch.update({
      where: { id: branchId },
      data: { printAgentTokenHash: hash },
    });

    this.printAgent.disconnectBranch?.(branchId);

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "PRINT_AGENT_TOKEN_GENERATED",
      entity: "Branch",
      entityId: branchId,
      metadata: { branchName: branch.name },
    });

    return { branchId, branchName: branch.name, token };
  }

  private async createAndDispatch(
    tenantId: string,
    branchId: string,
    printer: {
      id: string;
      name: string;
      type: string;
      host: string | null;
      port: number;
      widthMm: number;
      openCashDrawer: boolean;
    },
    kind: "STATION_TICKET" | "PRECHECK" | "RECEIPT" | "Z_REPORT" | "TEST" | "COVER_TICKET",
    payload: Prisma.InputJsonValue,
  ) {
    const job = await this.prisma.printJob.create({
      data: {
        tenantId,
        branchId,
        printerId: printer.id,
        kind,
        status: "PENDING",
        payload,
      },
    });

    const dispatched = this.printAgent.dispatchPrintJob(branchId, {
      jobId: job.id,
      kind,
      printer,
      payload,
    });

    if (typeof this.prisma.printJob.updateMany === "function") {
      await this.prisma.printJob.updateMany({
        where: { id: job.id, status: "PENDING" },
        data: {
          status: dispatched ? "SENT" : "PENDING",
          error: dispatched ? null : "Agente de impresión local desconectado (en cola)",
        },
      });
      const latest = await this.prisma.printJob.findUnique({ where: { id: job.id } });
      return latest ?? job;
    }

    return this.prisma.printJob.update({
      where: { id: job.id },
      data: {
        status: dispatched ? "SENT" : "PENDING",
        error: dispatched ? null : "Agente de impresión local desconectado (en cola)",
      },
    });
  }

  private async getCashierPrinterOrThrow(tenantId: string, branchId: string) {
    const printer = await this.prisma.printer.findFirst({
      where: {
        tenantId,
        branchId,
        role: "CASHIER",
        isActive: true,
        type: { not: "BROWSER" },
      },
      orderBy: { createdAt: "asc" },
    });
    if (!printer) {
      throw new BadRequestException(
        "No hay impresora térmica de caja configurada en esta sede",
      );
    }
    if (!this.printAgent.isAgentOnline(branchId)) {
      throw new BadRequestException(
        "El agente de impresión local de esta sede está desconectado",
      );
    }
    return printer;
  }

  async testPrinter(tenantId: string, branchId: string, printerId: string) {
    const [printer, branch] = await Promise.all([
      this.prisma.printer.findFirst({
        where: { id: printerId, tenantId, branchId, isActive: true },
      }),
      this.prisma.branch.findFirst({
        where: { id: branchId, tenantId },
        include: { tenant: { select: { name: true } } },
      }),
    ]);
    if (!printer) throw new NotFoundException("Impresora no encontrada");
    if (printer.type === "BROWSER") {
      throw new BadRequestException(
        "Las impresoras de navegador se imprimen directamente desde Pre-cuenta",
      );
    }
    if (!this.printAgent.isAgentOnline(branchId)) {
      throw new BadRequestException(
        "El agente de impresión local de esta sede está desconectado",
      );
    }

    return this.createAndDispatch(tenantId, branchId, printer, "TEST", {
      tenantName: branch?.tenant.name ?? "Bar Tomadero",
      branchName: branch?.name ?? "Sede Principal",
      printerName: printer.name,
      widthMm: printer.widthMm,
      timestamp: new Date().toISOString(),
    });
  }

  async printOrderTicket(
    tenantId: string,
    branchId: string,
    orderId: string,
    kind: "PRECHECK" | "RECEIPT",
  ) {
    const printer = await this.getCashierPrinterOrThrow(tenantId, branchId);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId, branchId },
      include: {
        tenant: {
          select: {
            name: true,
            dianEnabled: true,
            dianLegalName: true,
            dianNit: true,
            dianTaxType: true,
            dianTaxRate: true,
            dianResolution: true,
            dianResolutionDate: true,
            dianRangeFrom: true,
            dianRangeTo: true,
          },
        },
        branch: {
          select: {
            name: true,
            city: true,
            address: true,
            phone: true,
            dianEnabled: true,
            dianLegalName: true,
            dianNit: true,
            dianTaxType: true,
            dianTaxRate: true,
            dianResolution: true,
            dianResolutionDate: true,
            dianRangeFrom: true,
            dianRangeTo: true,
          },
        },
        table: { select: { name: true } },
        waiter: { select: { name: true } },
        customer: {
          select: { docType: true, docNumber: true, name: true },
        },
        items: {
          where: { status: { not: "VOIDED" } },
          include: { product: { select: { name: true } } },
          orderBy: { createdAt: "asc" },
        },
        payments: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!order) throw new NotFoundException("Comanda no encontrada");

    const netTotal = Math.max(0, order.subtotalCop - order.discountCop);
    const suggestedTipCop = order.tipCop === 0 ? Math.round(netTotal * 0.1) : 0;
    const useBranchFiscal = order.branch.dianEnabled;
    const dianTaxType = useBranchFiscal ? order.branch.dianTaxType : order.tenant.dianTaxType;
    const dianTaxRate =
      dianTaxType === "EXEMPT"
        ? 0
        : useBranchFiscal
          ? order.branch.dianTaxRate
          : order.tenant.dianTaxRate;

    return this.createAndDispatch(tenantId, branchId, printer, kind, {
      tenantName: order.tenant.name,
      branchName: order.branch.name,
      branchAddress: order.branch.address,
      branchPhone: order.branch.phone,
      orderNumber: order.orderNumber,
      tableName: order.table?.name ?? "Barra Rápida",
      waiterName: order.waiter.name,
      subtotalCop: order.subtotalCop,
      discountCop: order.discountCop,
      discountReason: order.discountReason,
      tipCop: order.tipCop,
      suggestedTipCop,
      totalCop: order.totalCop,
      paidCop: order.paidCop,
      dianStatus: order.dianStatus,
      dianNumber: order.dianNumber,
      dianCude: order.dianCude,
      dianQrCode: order.dianQrCode,
      dianIssuedAt: order.dianIssuedAt?.toISOString() ?? null,
      dianLegalName:
        order.branch.dianLegalName || order.tenant.dianLegalName || order.tenant.name,
      dianNit: order.branch.dianNit || order.tenant.dianNit || null,
      dianTaxType,
      dianTaxRate,
      dianResolution: order.branch.dianResolution || order.tenant.dianResolution || null,
      dianResolutionDate:
        (order.branch.dianResolutionDate ?? order.tenant.dianResolutionDate)?.toISOString() ??
        null,
      dianRangeFrom: order.branch.dianRangeFrom ?? order.tenant.dianRangeFrom ?? null,
      dianRangeTo: order.branch.dianRangeTo ?? order.tenant.dianRangeTo ?? null,
      customerName: order.customer?.name ?? "Consumidor Final",
      customerDocType: order.customer?.docType ?? "CC",
      customerDocNumber: order.customer?.docNumber ?? "222222222222",
      items: order.items.map((item) => ({
        name: item.product.name,
        quantity: item.quantity,
        unitPriceCop: item.unitPriceCop,
        totalPriceCop: item.totalPriceCop,
      })),
      payments: order.payments.map((p) => ({
        method: p.method,
        amountCop: p.amountCop,
      })),
      timestamp: new Date().toISOString(),
    });
  }

  async printZReport(tenantId: string, branchId: string, shiftId: string) {
    const printer = await this.getCashierPrinterOrThrow(tenantId, branchId);
    const shift = await this.prisma.cashShift.findFirst({
      where: { id: shiftId, tenantId, branchId, status: "CLOSED" },
      include: {
        tenant: { select: { name: true } },
        branch: { select: { name: true } },
        cashRegister: { select: { name: true } },
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
      },
    });
    if (!shift) throw new NotFoundException("Turno cerrado no encontrado");

    return this.createAndDispatch(tenantId, branchId, printer, "Z_REPORT", {
      tenantName: shift.tenant.name,
      branchName: shift.branch.name,
      registerName: shift.cashRegister.name,
      openedBy: shift.openedBy.name,
      closedBy: shift.closedBy?.name ?? "—",
      openedAt: shift.openedAt.toISOString(),
      closedAt: shift.closedAt?.toISOString() ?? new Date().toISOString(),
      baseCashCop: shift.baseCashCop,
      grossPaymentsCop: shift.grossPaymentsCop,
      tipsCop: shift.tipsCop,
      expectedCashCop: shift.expectedCashCop ?? 0,
      expectedNequiCop: shift.expectedNequiCop ?? 0,
      expectedCardCop: shift.expectedCardCop ?? 0,
      countedCashCop: shift.countedCashCop ?? 0,
      countedNequiCop: shift.countedNequiCop ?? 0,
      countedCardCop: shift.countedCardCop ?? 0,
      discrepancyCashCop: shift.discrepancyCashCop ?? 0,
      discrepancyNequiCop: shift.discrepancyNequiCop ?? 0,
      discrepancyCardCop: shift.discrepancyCardCop ?? 0,
      notes: shift.notes ?? null,
    });
  }

  async enqueueStationTickets(
    tenantId: string,
    branchId: string,
    input: StationTicketInput,
  ): Promise<void> {
    try {
      const byStation = new Map<string, StationTicketInput["items"]>();
      for (const item of input.items) {
        if (!item.stationId) continue;
        if (!byStation.has(item.stationId)) byStation.set(item.stationId, []);
        byStation.get(item.stationId)!.push(item);
      }
      if (byStation.size === 0) return;

      const printers = await this.prisma.printer.findMany({
        where: {
          tenantId,
          branchId,
          role: "STATION",
          isActive: true,
          type: { not: "BROWSER" },
          stationId: { in: Array.from(byStation.keys()) },
        },
        include: { station: { select: { id: true, name: true } } },
      });

      for (const printer of printers) {
        if (!printer.stationId) continue;
        const stationItems = byStation.get(printer.stationId);
        if (!stationItems || stationItems.length === 0) continue;

        await this.createAndDispatch(tenantId, branchId, printer, "STATION_TICKET", {
          stationName: printer.station?.name ?? "Estación",
          orderNumber: input.orderNumber,
          tableName: input.tableName,
          waiterName: input.waiterName,
          roundNumber: input.roundNumber,
          items: stationItems.map((it) => ({
            name: it.productName,
            quantity: it.quantity,
            notes: it.notes,
          })),
          timestamp: new Date().toISOString(),
        });
      }
    } catch (error) {
      console.error("[PrintingService] Error enviando comanda a impresora de estación", error);
    }
  }

  async enqueueCoverTickets(
    tenantId: string,
    branchId: string,
    tickets: CoverTicketPrintInput[],
  ): Promise<void> {
    try {
      if (tickets.length === 0) return;

      const [printer, branch] = await Promise.all([
        this.prisma.printer.findFirst({
          where: {
            tenantId,
            branchId,
            role: "CASHIER",
            isActive: true,
            type: { not: "BROWSER" },
          },
          orderBy: { createdAt: "asc" },
        }),
        this.prisma.branch.findFirst({
          where: { id: branchId, tenantId },
          include: { tenant: { select: { name: true } } },
        }),
      ]);
      if (!printer || !branch) return;

      for (const ticket of tickets) {
        await this.createAndDispatch(tenantId, branchId, printer, "COVER_TICKET", {
          tenantName: branch.tenant.name,
          branchName: branch.name,
          code: ticket.code,
          faceValueCop: ticket.faceValueCop,
          expiresAt: ticket.expiresAt,
          promoterName: ticket.promoterName ?? null,
          timestamp: new Date().toISOString(),
        });
      }
    } catch (error) {
      console.error("[PrintingService] Error enviando tirillas de cover", error);
    }
  }
}
