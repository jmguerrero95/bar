import {
  Injectable,
  ConflictException,
  BadRequestException,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { lockCashRegisterRow, lockCashShiftRow } from "../prisma/tx-lock.util";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { TelegramService } from "../telegram/telegram.service";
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
    @Optional() private readonly telegram?: TelegramService,
  ) {}

  /**
   * EN: Blind cash drawer anti-fraud protection: strip expected/counted/discrepancy totals before returning
   *     open or newly-opened shift payloads so cashiers cannot read expected cash ahead of closing.
   * ES: Protección antifraude de caja ciega: oculta esperados, contados y descuadres al consultar o abrir
   *     turnos para que el cajero ingrese el conteo real sin conocer la meta previa.
   */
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

      await lockCashRegisterRow(tx, register.id);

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

      try {
        return await tx.cashShift.create({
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
      } catch (err) {
        if ((err as { code?: string })?.code === "P2002") {
          throw new ConflictException("Ya existe un turno abierto en esta caja");
        }
        throw err;
      }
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
    const { shift, movement } = await this.prisma.$transaction(async (tx) => {
      const target = await this.findTargetOpenShift(
        tx,
        tenantId,
        branchId,
        dto.cashRegisterId,
      );
      await lockCashShiftRow(tx, target.id);
      if (typeof tx.cashShift.findUnique === "function") {
        const fresh = await tx.cashShift.findUnique({
          where: { id: target.id },
          select: { status: true },
        });
        if (!fresh || fresh.status !== "OPEN") {
          throw new ConflictException("El turno seleccionado ya fue cerrado");
        }
      }

      const created = await tx.cashMovement.create({
        data: {
          tenantId,
          branchId,
          cashShiftId: target.id,
          userId,
          type: dto.type,
          amountCop: dto.amountCop,
          reason: dto.reason,
        },
      });
      return { shift: target, movement: created };
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.SHIFT_UPDATED, {
      shiftId: shift.id,
      cashRegisterId: shift.cashRegisterId,
      status: shift.status,
    });
    return movement;
  }

  async bottleTargets(tenantId: string, branchId: string) {
    const products = await this.prisma.product.findMany({
      where: {
        tenantId,
        isActive: true,
        trackBottleCount: true,
        isCombo: false,
        isPortion: false,
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        category: { select: { name: true } },
        branchProducts: {
          where: { branchId },
          select: { isActive: true },
          take: 1,
        },
      },
    });

    return products
      .filter((p) => (p.branchProducts[0] ? p.branchProducts[0].isActive : true))
      .map((p) => ({
        productId: p.id,
        name: p.name,
        categoryName: p.category.name,
      }));
  }

  async close(
    tenantId: string,
    branchId: string,
    userId: string,
    role: string,
    dto: CloseShiftDto,
  ) {
    let bottleAlertDetails: {
      productName: string;
      expected: number;
      counted: number;
      discrepancyUnits: number;
      discrepancyCostCop: number;
      discrepancySaleCop: number;
    }[] = [];

    const updated = await this.prisma.$transaction(async (tx) => {
      const shift = await this.findTargetOpenShift(
        tx,
        tenantId,
        branchId,
        dto.cashRegisterId,
      );
      await lockCashShiftRow(tx, shift.id);
      if (typeof tx.cashShift.findUnique === "function") {
        const fresh = await tx.cashShift.findUnique({
          where: { id: shift.id },
          select: { status: true },
        });
        if (!fresh || fresh.status !== "OPEN") {
          throw new ConflictException("Este turno ya fue cerrado");
        }
      }

      const otherOpenShifts = await tx.cashShift.count({
        where: {
          tenantId,
          branchId,
          status: "OPEN",
          id: { not: shift.id },
        },
      });

      // EN: Multi-register rule: open orders block closing ONLY when shutting down the last open shift in the branch.
      // ES: Regla multicaja: las comandas abiertas solo bloquean el cierre cuando se cierra el último turno activo de la sede.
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

      const [payments, movements, paidOrders, covers] = await Promise.all([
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
        typeof (tx as unknown as { coverTicket?: { findMany: (args: unknown) => Promise<{ faceValueCop: number; paymentMethod: string }[]> } }).coverTicket?.findMany === "function"
          ? tx.coverTicket.findMany({
              where: {
                tenantId,
                cashShiftId: shift.id,
                status: { not: "CANCELLED" },
              },
              select: { faceValueCop: true, paymentMethod: true },
            })
          : Promise.resolve([]),
      ]);

      let cashPayments = 0;
      let nequiPayments = 0;
      let cardPayments = 0;
      let otherPayments = 0;
      for (const p of payments) {
        if (p.method === "CASH") cashPayments += p.amountCop;
        else if (p.method === "NEQUI") nequiPayments += p.amountCop;
        else if (p.method === "CARD") cardPayments += p.amountCop;
        else if (p.method === "OTHER") {
          // EN: Cover redemptions record OTHER payments on the order, but the cash/Nequi/card collected at box office
          //     is already summed from CoverTicket below — exclude them here to prevent double-counting grossPaymentsCop.
          // ES: Redimir un cover registra un pago OTHER en la comanda, pero el dinero recaudado en taquilla
          //     ya se suma desde CoverTicket abajo — se excluye aquí para evitar doble conteo en grossPaymentsCop.
          if (p.reference?.startsWith("Cover ")) continue;
          otherPayments += p.amountCop;
        }
      }

      let coverCash = 0;
      let coverNequi = 0;
      let coverCard = 0;
      for (const c of covers) {
        if (c.paymentMethod === "CASH") coverCash += c.faceValueCop;
        else if (c.paymentMethod === "NEQUI") coverNequi += c.faceValueCop;
        else if (c.paymentMethod === "CARD") coverCard += c.faceValueCop;
      }

      let expenseTotal = 0;
      let incomeTotal = 0;
      for (const m of movements) {
        if (m.type === "EXPENSE") expenseTotal += m.amountCop;
        else incomeTotal += m.amountCop;
      }

      const grossPaymentsCop =
        cashPayments +
        nequiPayments +
        cardPayments +
        otherPayments +
        coverCash +
        coverNequi +
        coverCard;
      const expectedCashCop =
        shift.baseCashCop + cashPayments + coverCash + incomeTotal - expenseTotal;
      const expectedNequiCop = nequiPayments + coverNequi;
      const expectedCardCop = cardPayments + coverCard;

      const discrepancyCashCop = dto.countedCashCop - expectedCashCop;
      const discrepancyNequiCop = dto.countedNequiCop - expectedNequiCop;
      const discrepancyCardCop = dto.countedCardCop - expectedCardCop;

      const tipsCop = paidOrders.reduce((sum, order) => sum + order.tipCop, 0);

      if (dto.bottleCounts && dto.bottleCounts.length > 0) {
        const prodIds = Array.from(new Set(dto.bottleCounts.map((b) => b.productId)));
        const products = await tx.product.findMany({
          where: { tenantId, id: { in: prodIds } },
          include: {
            branchProducts: { where: { branchId }, take: 1 },
          },
        });
        const prodMap = new Map(products.map((p) => [p.id, p]));

        for (const countItem of dto.bottleCounts) {
          const prod = prodMap.get(countItem.productId);
          if (!prod) continue;
          const bp = prod.branchProducts[0];
          const expectedStock = bp?.stock ?? prod.stock;
          const discrepancyUnits = countItem.countedStock - expectedStock;
          const discrepancyCostCop = discrepancyUnits * prod.costCop;
          const salePrice = bp?.priceCopOverride ?? prod.priceCop;
          const discrepancySaleCop = discrepancyUnits * salePrice;

          await tx.shiftBottleCount.create({
            data: {
              tenantId,
              branchId,
              cashShiftId: shift.id,
              productId: prod.id,
              expectedStock,
              countedStock: countItem.countedStock,
              discrepancyUnits,
              discrepancyCostCop,
              discrepancySaleCop,
            },
          });

          if (discrepancyUnits < 0) {
            bottleAlertDetails.push({
              productName: prod.name,
              expected: expectedStock,
              counted: countItem.countedStock,
              discrepancyUnits,
              discrepancyCostCop,
              discrepancySaleCop,
            });
          }
        }
      }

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
      if (this.telegram) {
        const expectedTotalCop =
          (updated.expectedCashCop ?? 0) +
          (updated.expectedNequiCop ?? 0) +
          (updated.expectedCardCop ?? 0);
        const countedTotalCop =
          (updated.countedCashCop ?? 0) +
          (updated.countedNequiCop ?? 0) +
          (updated.countedCardCop ?? 0);
        const updatedWithMeta = updated as unknown as {
          cashRegister?: { name: string } | null;
        };
        const userClient = this.prisma as unknown as {
          user?: {
            findUnique: (args: {
              where: { id: string };
              select: { name: true };
            }) => Promise<{ name: string } | null>;
          };
        };
        const closer =
          typeof userClient.user?.findUnique === "function"
            ? await userClient.user.findUnique({
                where: { id: userId },
                select: { name: true },
              })
            : null;
        this.telegram.notifyCashShortage(tenantId, branchId, {
          registerName: updatedWithMeta.cashRegister?.name ?? "Caja",
          cashierName: closer?.name ?? "Cajero",
          expectedCop: expectedTotalCop,
          countedCop: countedTotalCop,
          differenceCop: totalDiscrepancy,
        });
      }
    }

    if (bottleAlertDetails.length > 0) {
      const totalMissingUnits = bottleAlertDetails.reduce(
        (s, d) => s + Math.abs(d.discrepancyUnits),
        0,
      );
      const totalLossCostCop = bottleAlertDetails.reduce(
        (s, d) => s + Math.abs(d.discrepancyCostCop),
        0,
      );
      const totalLossSaleCop = bottleAlertDetails.reduce(
        (s, d) => s + Math.abs(d.discrepancySaleCop),
        0,
      );
      this.realtime.emitToHq(tenantId, SOCKET_EVENTS.HQ_ALERT, {
        type: "BOTTLE_SHORTAGE",
        branchId,
        shiftId: updated.id,
        totalMissingUnits,
        totalLossCostCop,
        totalLossSaleCop,
        details: bottleAlertDetails,
        createdAt: new Date().toISOString(),
      });
      this.telegram?.notifyBottleShortage(tenantId, branchId, {
        shiftId: updated.id,
        items: bottleAlertDetails.map((d) => ({
          productName: d.productName,
          expected: d.expected,
          counted: d.counted,
          lossCostCop: Math.abs(d.discrepancyCostCop),
          lossSaleCop: Math.abs(d.discrepancySaleCop),
        })),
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
        bottleCounts: {
          orderBy: { discrepancyUnits: "asc" },
          include: {
            product: { select: { id: true, name: true } },
          },
        },
      },
    });
  }
}
