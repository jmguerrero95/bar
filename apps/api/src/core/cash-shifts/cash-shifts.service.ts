import {
  Injectable,
  ConflictException,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { SOCKET_EVENTS } from "@app/shared";
import {
  OpenShiftDto,
  CreateMovementDto,
  CloseShiftDto,
} from "./cash-shifts.dto";

@Injectable()
export class CashShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private stripSensitive<
    T extends {
      expectedCashCop?: unknown;
      expectedNequiCop?: unknown;
      expectedCardCop?: unknown;
      discrepancyCashCop?: unknown;
      discrepancyNequiCop?: unknown;
      discrepancyCardCop?: unknown;
      countedCashCop?: unknown;
      countedNequiCop?: unknown;
      countedCardCop?: unknown;
    },
  >(shift: T) {
    const {
      expectedCashCop: _ec,
      expectedNequiCop: _en,
      expectedCardCop: _ecd,
      discrepancyCashCop: _dc,
      discrepancyNequiCop: _dn,
      discrepancyCardCop: _dcd,
      countedCashCop: _cc,
      countedNequiCop: _cn,
      countedCardCop: _ccd,
      ...rest
    } = shift;
    return rest;
  }

  private async resolveRegister(
    client: Prisma.TransactionClient | PrismaService,
    tenantId: string,
    branchId: string,
    cashRegisterId?: string,
  ) {
    if (cashRegisterId) {
      const reg = await client.cashRegister.findFirst({
        where: { id: cashRegisterId, tenantId, branchId, isActive: true },
      });
      if (!reg) throw new NotFoundException("Caja no encontrada en esta sede");
      return reg;
    }

    const registers = await client.cashRegister.findMany({
      where: { tenantId, branchId, isActive: true },
      orderBy: { createdAt: "asc" },
    });
    if (registers.length === 0) {
      throw new BadRequestException("No hay cajas activas en esta sede");
    }
    if (registers.length > 1) {
      throw new BadRequestException("Selecciona la caja para esta operación");
    }
    return registers[0];
  }

  async current(tenantId: string, branchId: string, cashRegisterId?: string) {
    const shift = await this.prisma.cashShift.findFirst({
      where: {
        tenantId,
        branchId,
        status: "OPEN",
        ...(cashRegisterId ? { cashRegisterId } : {}),
      },
      orderBy: { openedAt: "desc" },
      include: {
        cashRegister: { select: { id: true, name: true } },
        openedBy: { select: { id: true, name: true } },
        cashMovements: {
          orderBy: { createdAt: "desc" },
          include: { user: { select: { name: true } } },
        },
      },
    });
    if (!shift) return null;
    return this.stripSensitive(shift);
  }

  async active(tenantId: string, branchId: string) {
    const [shifts, registers] = await Promise.all([
      this.prisma.cashShift.findMany({
        where: { tenantId, branchId, status: "OPEN" },
        orderBy: { openedAt: "asc" },
        include: {
          cashRegister: { select: { id: true, name: true } },
          openedBy: { select: { id: true, name: true } },
          cashMovements: {
            orderBy: { createdAt: "desc" },
            include: { user: { select: { name: true } } },
          },
        },
      }),
      this.prisma.cashRegister.findMany({
        where: { tenantId, branchId, isActive: true },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, isActive: true },
      }),
    ]);

    return {
      shifts: shifts.map((s) => this.stripSensitive(s)),
      registers,
    };
  }

  async open(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: OpenShiftDto,
  ) {
    const shift = await this.prisma.$transaction(async (tx) => {
      const register = await this.resolveRegister(
        tx,
        tenantId,
        branchId,
        dto.cashRegisterId,
      );

      const existing = await tx.cashShift.findFirst({
        where: {
          tenantId,
          branchId,
          cashRegisterId: register.id,
          status: "OPEN",
        },
      });
      if (existing) {
        throw new ConflictException("Ya existe un turno abierto en esta caja");
      }

      return tx.cashShift.create({
        data: {
          tenantId,
          branchId,
          cashRegisterId: register.id,
          openedById: userId,
          baseCashCop: dto.baseCashCop,
          status: "OPEN",
        },
        include: {
          cashRegister: { select: { id: true, name: true } },
        },
      });
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.SHIFT_UPDATED, {
      shiftId: shift.id,
      cashRegisterId: shift.cashRegisterId,
      status: shift.status,
    });
    return this.stripSensitive(shift);
  }

  private async findTargetOpenShift(
    client: Prisma.TransactionClient | PrismaService,
    tenantId: string,
    branchId: string,
    cashRegisterId?: string,
  ) {
    if (cashRegisterId) {
      const shift = await client.cashShift.findFirst({
        where: { tenantId, branchId, cashRegisterId, status: "OPEN" },
      });
      if (!shift) throw new BadRequestException("No hay turno abierto en esa caja");
      return shift;
    }

    const openShifts = await client.cashShift.findMany({
      where: { tenantId, branchId, status: "OPEN" },
      orderBy: { openedAt: "desc" },
    });
    if (openShifts.length === 0) {
      throw new BadRequestException("No hay turno abierto");
    }
    if (openShifts.length > 1) {
      throw new BadRequestException("Selecciona la caja para esta operación");
    }
    return openShifts[0];
  }

  async movement(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateMovementDto,
  ) {
    const shift = await this.findTargetOpenShift(
      this.prisma,
      tenantId,
      branchId,
      dto.cashRegisterId,
    );

    const movement = await this.prisma.cashMovement.create({
      data: {
        tenantId,
        branchId,
        cashShiftId: shift.id,
        userId,
        type: dto.type,
        amountCop: dto.amountCop,
        reason: dto.reason,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.SHIFT_UPDATED, {
      shiftId: shift.id,
      cashRegisterId: shift.cashRegisterId,
      status: shift.status,
    });
    return movement;
  }

  async close(
    tenantId: string,
    branchId: string,
    userId: string,
    role: string,
    dto: CloseShiftDto,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const shift = await this.findTargetOpenShift(
        tx,
        tenantId,
        branchId,
        dto.cashRegisterId,
      );

      const otherOpenShifts = await tx.cashShift.count({
        where: {
          tenantId,
          branchId,
          status: "OPEN",
          id: { not: shift.id },
        },
      });

      if (otherOpenShifts === 0) {
        const openOrders = await tx.order.count({
          where: { tenantId, branchId, status: "OPEN" },
        });
        if (openOrders > 0) {
          throw new ConflictException(
            "Hay comandas abiertas; ciérralas antes de cerrar el turno",
          );
        }
      }

      const [payments, movements, paidOrders] = await Promise.all([
        tx.payment.findMany({
          where: { tenantId, cashShiftId: shift.id },
        }),
        tx.cashMovement.findMany({
          where: { tenantId, cashShiftId: shift.id },
        }),
        tx.order.findMany({
          where: { tenantId, cashShiftId: shift.id, status: "PAID" },
          select: { tipCop: true },
        }),
      ]);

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

      const grossPaymentsCop =
        cashPayments + nequiPayments + cardPayments + otherPayments;
      const expectedCashCop =
        shift.baseCashCop + cashPayments + incomeTotal - expenseTotal;
      const expectedNequiCop = nequiPayments;
      const expectedCardCop = cardPayments;

      const discrepancyCashCop = dto.countedCashCop - expectedCashCop;
      const discrepancyNequiCop = dto.countedNequiCop - expectedNequiCop;
      const discrepancyCardCop = dto.countedCardCop - expectedCardCop;

      const tipsCop = paidOrders.reduce((sum, order) => sum + order.tipCop, 0);

      return tx.cashShift.update({
        where: { id: shift.id },
        data: {
          status: "CLOSED",
          closedById: userId,
          closedAt: new Date(),
          grossPaymentsCop,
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
          notes:
            otherPayments > 0
              ? `${dto.notes ?? ""} (Pagos OTHER: ${otherPayments} COP)`.trim()
              : dto.notes,
        },
        include: {
          cashRegister: { select: { id: true, name: true } },
        },
      });
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.SHIFT_UPDATED, {
      shiftId: updated.id,
      cashRegisterId: updated.cashRegisterId,
      status: updated.status,
    });

    const totalDiscrepancy =
      (updated.discrepancyCashCop ?? 0) +
      (updated.discrepancyNequiCop ?? 0) +
      (updated.discrepancyCardCop ?? 0);
    if (totalDiscrepancy < 0) {
      this.realtime.emitToHq(tenantId, SOCKET_EVENTS.HQ_ALERT, {
        type: "SHIFT_SHORTAGE",
        branchId,
        shiftId: updated.id,
        discrepancyCop: totalDiscrepancy,
        createdAt: new Date().toISOString(),
      });
    }

    if (role === "CASHIER") {
      return {
        id: updated.id,
        status: "CLOSED" as const,
        closedAt: updated.closedAt,
      };
    }
    return updated;
  }

  async history(tenantId: string, branchId: string, limit = 20) {
    return this.prisma.cashShift.findMany({
      where: { tenantId, branchId, status: "CLOSED" },
      orderBy: { closedAt: "desc" },
      take: limit,
      include: {
        cashRegister: { select: { id: true, name: true } },
        openedBy: { select: { id: true, name: true } },
        closedBy: { select: { id: true, name: true } },
      },
    });
  }
}
