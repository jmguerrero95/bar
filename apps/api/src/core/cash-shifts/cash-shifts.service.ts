import { Injectable, ConflictException, BadRequestException, ForbiddenException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { SOCKET_EVENTS } from "@app/shared";
import { OpenShiftDto, CreateMovementDto, CloseShiftDto } from "./cash-shifts.dto";

@Injectable()
export class CashShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async current(tenantId: string) {
    const shift = await this.prisma.cashShift.findFirst({
      where: { tenantId, status: "OPEN" },
      orderBy: { openedAt: "desc" },
      include: {
        openedBy: { select: { id: true, name: true } },
        cashMovements: { orderBy: { createdAt: "desc" }, include: { user: { select: { name: true } } } },
      },
    });
    if (!shift) return null;
    // Never expose expected* totals
    const { expectedCashCop, expectedNequiCop, expectedCardCop, discrepancyCashCop, discrepancyNequiCop, discrepancyCardCop, countedCashCop, countedNequiCop, countedCardCop, ...rest } = shift;
    return rest;
  }

  async open(tenantId: string, userId: string, dto: OpenShiftDto) {
    const shift = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.cashShift.findFirst({
        where: { tenantId, status: "OPEN" },
      });
      if (existing) throw new ConflictException("Ya existe un turno abierto");
      return tx.cashShift.create({
        data: {
          tenantId,
          openedById: userId,
          baseCashCop: dto.baseCashCop,
          status: "OPEN",
        },
      });
    });
    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.SHIFT_UPDATED, {
      shiftId: shift.id,
      status: shift.status,
    });
    return shift;
  }

  async movement(tenantId: string, userId: string, dto: CreateMovementDto) {
    const shift = await this.prisma.cashShift.findFirst({
      where: { tenantId, status: "OPEN" },
    });
    if (!shift) throw new BadRequestException("No hay turno abierto");
    const movement = await this.prisma.cashMovement.create({
      data: {
        tenantId,
        cashShiftId: shift.id,
        userId,
        type: dto.type,
        amountCop: dto.amountCop,
        reason: dto.reason,
      },
    });
    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.SHIFT_UPDATED, {
      shiftId: shift.id,
      status: shift.status,
    });
    return movement;
  }

  async close(tenantId: string, userId: string, role: string, dto: CloseShiftDto) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const shift = await tx.cashShift.findFirst({
        where: { tenantId, status: "OPEN" },
      });
      if (!shift) throw new BadRequestException("No hay turno abierto");

      const openOrders = await tx.order.count({
        where: { tenantId, cashShiftId: shift.id, status: "OPEN" },
      });
      if (openOrders > 0) {
        throw new ConflictException("Hay comandas abiertas; ciérralas antes de cerrar el turno");
      }

      const payments = await tx.payment.findMany({
        where: { tenantId, cashShiftId: shift.id },
      });
      const movements = await tx.cashMovement.findMany({
        where: { tenantId, cashShiftId: shift.id },
      });

      let cashPayments = 0;
      let nequiPayments = 0;
      let cardPayments = 0;
      let otherPayments = 0;
      for (const p of payments) {
        if (p.method === "CASH") cashPayments += p.amountCop;
        else if (p.method === "NEQUI") nequiPayments += p.amountCop;
        else if (p.method === "CARD") cardPayments += p.amountCop;
        else if (p.method === "OTHER") otherPayments += p.amountCop;
      }
      let expenseTotal = 0;
      let incomeTotal = 0;
      for (const m of movements) {
        if (m.type === "EXPENSE") expenseTotal += m.amountCop;
        else incomeTotal += m.amountCop;
      }

      const expectedCashCop = shift.baseCashCop + cashPayments + incomeTotal - expenseTotal;
      const expectedNequiCop = nequiPayments;
      const expectedCardCop = cardPayments;

      const discrepancyCashCop = dto.countedCashCop - expectedCashCop;
      const discrepancyNequiCop = dto.countedNequiCop - expectedNequiCop;
      const discrepancyCardCop = dto.countedCardCop - expectedCardCop;

      // Voluntary tips collected on paid orders of this shift.
      const paidOrders = await tx.order.findMany({
        where: { tenantId, cashShiftId: shift.id, status: "PAID" },
        select: { tipCop: true },
      });
      const tipsCop = paidOrders.reduce((sum, order) => sum + order.tipCop, 0);

      return tx.cashShift.update({
        where: { id: shift.id },
        data: {
          status: "CLOSED",
          closedById: userId,
          closedAt: new Date(),
          expectedCashCop,
          expectedNequiCop,
          expectedCardCop,
          tipsCop,
          countedCashCop: dto.countedCashCop,
          countedNequiCop: dto.countedNequiCop,
          countedCardCop: dto.countedCardCop,
          discrepancyCashCop,
          discrepancyNequiCop,
          discrepancyCardCop,
          notes: otherPayments > 0
            ? `${dto.notes ?? ""} (Pagos OTHER: ${otherPayments} COP)`.trim()
            : dto.notes,
        },
      });
    });

    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.SHIFT_UPDATED, {
      shiftId: updated.id,
      status: updated.status,
    });

    if (role === "CASHIER") {
      return { id: updated.id, status: "CLOSED" as const, closedAt: updated.closedAt };
    }
    return updated;
  }

  async history(tenantId: string, limit = 20) {
    return this.prisma.cashShift.findMany({
      where: { tenantId, status: "CLOSED" },
      orderBy: { closedAt: "desc" },
      take: limit,
      include: {
        openedBy: { select: { id: true, name: true } },
        closedBy: { select: { id: true, name: true } },
      },
    });
  }
}