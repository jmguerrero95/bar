import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { CoverStatus, PaymentMethod, SOCKET_EVENTS } from "@app/shared";
import * as crypto from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { lockCashShiftRow, lockCoverTicketRow, lockOrderRow } from "../prisma/tx-lock.util";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { AuditService } from "../audit/audit.service";
import { PrintingService } from "../printing/printing.service";
import { DianService } from "../dian/dian.service";
import { releaseTableOrGroupIfIdle } from "../../modules/orders/orders-totals.helper";
import { CreateCoverDto, RedeemCoverDto } from "./covers.dto";

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function generateShortCoverCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `C-${suffix}`;
}

@Injectable()
export class CoversService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
    @Optional() private readonly printing?: PrintingService,
    @Optional() private readonly dian?: DianService,
  ) {}

  async createBatch(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateCoverDto,
  ) {
    const qty = dto.quantity ?? 1;
    const totalCollectedCop = dto.faceValueCop * qty;

    const { tickets, promoterName, shift } = await this.prisma.$transaction(
      async (tx) => {
        let targetShift = null;
        if (dto.cashRegisterId) {
          targetShift = await tx.cashShift.findFirst({
            where: {
              tenantId,
              branchId,
              cashRegisterId: dto.cashRegisterId,
              status: "OPEN",
            },
          });
          if (!targetShift) {
            throw new BadRequestException("La caja seleccionada no tiene turno abierto");
          }
        } else {
          const openShifts = await tx.cashShift.findMany({
            where: { tenantId, branchId, status: "OPEN" },
            orderBy: { openedAt: "asc" },
          });
          if (openShifts.length === 0) {
            throw new BadRequestException("No hay turno abierto en esta sede");
          }
          if (openShifts.length > 1) {
            throw new BadRequestException(
              "Hay varias cajas abiertas; selecciona la caja de taquilla",
            );
          }
          targetShift = openShifts[0];
        }

        await lockCashShiftRow(tx, targetShift.id);
        if (typeof tx.cashShift.findUnique === "function") {
          const freshShift = await tx.cashShift.findUnique({
            where: { id: targetShift.id },
            select: { status: true },
          });
          if (!freshShift || freshShift.status !== "OPEN") {
            throw new ConflictException("El turno seleccionado ya fue cerrado");
          }
        }

        let promoter: { id: string; name: string } | null = null;
        if (dto.promoterId) {
          promoter = await tx.promoter.findFirst({
            where: { id: dto.promoterId, tenantId, isActive: true },
            select: { id: true, name: true },
          });
          if (!promoter) {
            throw new BadRequestException("Promotor RRPP inválido o inactivo");
          }
        }

        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        const createdTickets = [];

        for (let i = 0; i < qty; i++) {
          let createdTicket = null;
          for (let attempt = 0; attempt < 10; attempt++) {
            const code = generateShortCoverCode();
            const exists = await tx.coverTicket.findUnique({
              where: { branchId_code: { branchId, code } },
              select: { id: true },
            });
            if (exists) continue;
            try {
              createdTicket = await tx.coverTicket.create({
                data: {
                  tenantId,
                  branchId,
                  cashShiftId: targetShift.id,
                  code,
                  faceValueCop: dto.faceValueCop,
                  remainingBalanceCop: dto.faceValueCop,
                  paymentMethod: dto.paymentMethod as PaymentMethod,
                  status: "ACTIVE",
                  soldById: userId,
                  promoterId: promoter?.id ?? null,
                  customerDoc: dto.customerDoc?.trim() || null,
                  customerName: dto.customerName?.trim() || null,
                  expiresAt,
                },
              });
              break;
            } catch (err) {
              const codeErr = (err as { code?: string })?.code;
              if (codeErr === "P2002" && attempt < 9) continue;
              throw err;
            }
          }
          if (!createdTicket) {
            throw new ConflictException(
              "No se pudo generar un código de cover único; intenta nuevamente",
            );
          }
          createdTickets.push(createdTicket);
        }

        await tx.cashShift.update({
          where: { id: targetShift.id },
          data: {
            grossPaymentsCop: { increment: totalCollectedCop },
          },
        });

        return {
          tickets: createdTickets,
          promoterName: promoter?.name ?? null,
          shift: targetShift,
        };
      },
    );

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "COVER_EMITTED",
      entity: "CoverTicket",
      entityId: tickets[0]?.id,
      metadata: {
        quantity: qty,
        faceValueCop: dto.faceValueCop,
        totalCollectedCop,
        paymentMethod: dto.paymentMethod,
        codes: tickets.map((t) => t.code),
        promoterName,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.SHIFT_UPDATED, {
      shiftId: shift.id,
      cashRegisterId: shift.cashRegisterId,
      status: shift.status,
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.COVER_UPDATED, {
      action: "EMITTED",
      count: tickets.length,
    });

    void this.printing?.enqueueCoverTickets(
      tenantId,
      branchId,
      tickets.map((t) => ({
        code: t.code,
        faceValueCop: t.faceValueCop,
        expiresAt: t.expiresAt.toISOString(),
        promoterName,
      })),
    );

    return {
      totalCollectedCop,
      tickets: tickets.map((t) => ({
        ...t,
        promoterName,
      })),
    };
  }

  async listRecent(tenantId: string, branchId: string, limit = 15) {
    const take = Math.min(Math.max(Math.trunc(Number(limit) || 15), 1), 50);
    return this.prisma.coverTicket.findMany({
      where: { tenantId, branchId },
      orderBy: { createdAt: "desc" },
      take,
      include: {
        promoter: { select: { id: true, name: true } },
        soldBy: { select: { id: true, name: true } },
      },
    });
  }

  async reprint(tenantId: string, branchId: string, id: string) {
    const ticket = await this.prisma.coverTicket.findFirst({
      where: { id, tenantId, branchId },
      include: { promoter: { select: { name: true } } },
    });
    if (!ticket) throw new NotFoundException("Cover no encontrado");

    await this.printing?.enqueueCoverTickets(tenantId, branchId, [
      {
        code: ticket.code,
        faceValueCop: ticket.faceValueCop,
        expiresAt: ticket.expiresAt.toISOString(),
        promoterName: ticket.promoter?.name ?? null,
      },
    ]);
    return { success: true, code: ticket.code };
  }

  async validateCode(tenantId: string, branchId: string, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    const ticket = await this.prisma.coverTicket.findFirst({
      where: { tenantId, branchId, code },
      include: { promoter: { select: { name: true } } },
    });
    if (!ticket) {
      throw new NotFoundException("Código de cover no encontrado en esta sede");
    }

    const now = new Date();
    let effectiveStatus = ticket.status;
    if (effectiveStatus === "ACTIVE" && ticket.expiresAt < now) {
      await this.prisma.coverTicket.update({
        where: { id: ticket.id },
        data: { status: "EXPIRED" },
      });
      effectiveStatus = "EXPIRED";
    }

    let reason: string | null = null;
    if (effectiveStatus === "EXHAUSTED" || ticket.remainingBalanceCop <= 0) {
      reason = "Este cover ya agotó todo su saldo consumible";
    } else if (effectiveStatus === "EXPIRED") {
      reason = "Este cover está vencido";
    } else if (effectiveStatus === "CANCELLED") {
      reason = "Este cover fue anulado";
    }

    return {
      id: ticket.id,
      code: ticket.code,
      status: effectiveStatus,
      faceValueCop: ticket.faceValueCop,
      remainingBalanceCop: ticket.remainingBalanceCop,
      expiresAt: ticket.expiresAt,
      promoterName: ticket.promoter?.name ?? null,
      customerName: ticket.customerName,
      isValid: effectiveStatus === "ACTIVE" && ticket.remainingBalanceCop > 0,
      reason,
    };
  }

  async redeemOnOrder(
    tenantId: string,
    branchId: string,
    userId: string,
    orderId: string,
    dto: RedeemCoverDto,
  ) {
    const code = dto.code.trim().toUpperCase();

    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      await lockCoverTicketRow(tx, branchId, code);

      const [order, ticket] = await Promise.all([
        tx.order.findFirst({
          where: { id: orderId, tenantId, branchId },
        }),
        tx.coverTicket.findFirst({
          where: { tenantId, branchId, code },
        }),
      ]);

      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") {
        throw new BadRequestException("La comanda no está abierta");
      }
      if (!ticket) {
        throw new NotFoundException("Código de cover no encontrado en esta sede");
      }

      const now = new Date();
      if (ticket.status === "ACTIVE" && ticket.expiresAt < now) {
        return { expired: true as const, expiredTicketId: ticket.id };
      }
      if (ticket.status !== "ACTIVE" || ticket.remainingBalanceCop <= 0) {
        throw new BadRequestException(
          ticket.status === "EXHAUSTED"
            ? "Este cover ya no tiene saldo disponible"
            : "Este cover no está disponible para redimir",
        );
      }

      const orderRemaining = Math.max(0, order.totalCop - order.paidCop);
      if (orderRemaining <= 0) {
        throw new BadRequestException("La comanda no tiene saldo pendiente por cubrir");
      }

      const appliedCop = Math.min(ticket.remainingBalanceCop, orderRemaining);
      const nextCoverBalance = ticket.remainingBalanceCop - appliedCop;
      const nextCoverStatus: CoverStatus = nextCoverBalance === 0 ? "EXHAUSTED" : "ACTIVE";

      let updatedTicket: {
        id: string;
        code: string;
        remainingBalanceCop: number;
        status: CoverStatus | string;
      };
      // EN: Conditional atomic decrement prevents double-spending when two cashiers scan the same QR cover concurrently.
      // ES: El decremento atómico condicional evita doble redención si dos cajeros escanean el mismo cover a la vez.
      if (typeof tx.coverTicket.updateMany === "function") {
        const guard = await tx.coverTicket.updateMany({
          where: {
            id: ticket.id,
            status: "ACTIVE",
            remainingBalanceCop: { gte: appliedCop },
          },
          data: {
            remainingBalanceCop: { decrement: appliedCop },
            ...(nextCoverBalance === 0 ? { status: "EXHAUSTED" } : {}),
          },
        });
        if (guard.count === 0) {
          throw new ConflictException(
            "El saldo del cover cambió concurrentemente; intenta de nuevo",
          );
        }
        updatedTicket = {
          id: ticket.id,
          code: ticket.code,
          remainingBalanceCop: nextCoverBalance,
          status: nextCoverStatus,
        };
      } else {
        updatedTicket = await tx.coverTicket.update({
          where: { id: ticket.id },
          data: {
            remainingBalanceCop: nextCoverBalance,
            status: nextCoverStatus,
          },
        });
      }

      const redemption = await tx.coverRedemption.create({
        data: {
          tenantId,
          branchId,
          coverTicketId: ticket.id,
          orderId: order.id,
          cashShiftId: order.cashShiftId,
          amountCop: appliedCop,
          redeemedById: userId,
        },
      });

      await tx.payment.create({
        data: {
          tenantId,
          branchId,
          orderId: order.id,
          cashShiftId: order.cashShiftId,
          receivedById: userId,
          method: "OTHER",
          amountCop: appliedCop,
          reference: `Cover ${ticket.code}`,
        },
      });

      const newPaidCop = order.paidCop + appliedCop;
      const closeOrder = order.totalCop > 0 && newPaidCop >= order.totalCop;
      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          paidCop: newPaidCop,
          ...(closeOrder ? { status: "PAID", closedAt: new Date() } : {}),
        },
      });

      const freedTableIds = await releaseTableOrGroupIfIdle(tx, tenantId, order, closeOrder);

      return {
        expired: false as const,
        appliedCop,
        updatedTicket,
        redemption,
        updatedOrder,
        closeOrder,
        freedTableIds,
      };
    });

    // EN: Persist EXPIRED state outside the rolled-back transaction before throwing so the expiry survives.
    // ES: Persiste el estado EXPIRED fuera de la transacción revertida para que el vencimiento quede guardado.
    if (result.expired) {
      await this.prisma.coverTicket?.update?.({
        where: { id: result.expiredTicketId },
        data: { status: "EXPIRED" },
      });
      throw new BadRequestException("Este cover se encuentra vencido");
    }

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "COVER_REDEEMED",
      entity: "CoverTicket",
      entityId: result.updatedTicket.id,
      metadata: {
        code: result.updatedTicket.code,
        orderId,
        amountCop: result.appliedCop,
        remainingBalanceCop: result.updatedTicket.remainingBalanceCop,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId: result.updatedOrder.id,
      tableId: result.updatedOrder.tableId,
      totalCop: result.updatedOrder.totalCop,
      paidCop: result.updatedOrder.paidCop,
      status: result.updatedOrder.status,
    });
    for (const freedId of result.freedTableIds) {
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: freedId,
        status: "FREE",
        orderId: null,
        totalCop: 0,
      });
    }
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.COVER_UPDATED, {
      action: "REDEEMED",
      code: result.updatedTicket.code,
      remainingBalanceCop: result.updatedTicket.remainingBalanceCop,
      status: result.updatedTicket.status,
    });

    if (result.closeOrder && this.dian) {
      void this.dian.syncOrderToDian(orderId).catch((err) => {
        console.error("[CoversService] Error en emisión asíncrona DIAN", err);
      });
    }

    return {
      appliedCop: result.appliedCop,
      remainingCoverBalanceCop: result.updatedTicket.remainingBalanceCop,
      coverStatus: result.updatedTicket.status,
      order: result.updatedOrder,
    };
  }
}
