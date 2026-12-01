import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { SOCKET_EVENTS } from "@app/shared";
import { CreatePaymentsDto } from "./payments.dto";
import { PaymentMethod } from "@app/shared";

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async create(tenantId: string, userId: string, orderId: string, dto: CreatePaymentsDto) {
    const result = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, tenantId } });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") throw new BadRequestException("La comanda no está abierta");

      const remaining = order.totalCop - order.paidCop;

      const sorted = [...dto.payments].sort((a, b) => {
        const aCash = a.method === "CASH" ? 1 : 0;
        const bCash = b.method === "CASH" ? 1 : 0;
        return aCash - bCash;
      });

      const nonCashTotal = sorted
        .filter((p) => p.method !== "CASH")
        .reduce((s, p) => s + p.amountCop, 0);
      if (nonCashTotal > remaining) {
        throw new BadRequestException("Los pagos digitales/tarjeta superan el saldo pendiente");
      }

      let runningRemaining = remaining;
      let changeCop = 0;
      const applied: { method: string; amountCop: number; reference?: string }[] = [];
      for (const p of sorted) {
        if (runningRemaining <= 0) {
          if (p.method === "CASH") changeCop += p.amountCop;
          continue;
        }
        const appliedAmount = Math.min(p.amountCop, runningRemaining);
        if (p.method === "CASH" && p.amountCop > appliedAmount) {
          changeCop += p.amountCop - appliedAmount;
        }
        if (appliedAmount > 0) {
          applied.push({ method: p.method, amountCop: appliedAmount, reference: p.reference });
        }
        runningRemaining -= appliedAmount;
      }

      const totalPaid = applied.reduce((s, p) => s + p.amountCop, 0);

      for (const p of applied) {
        await tx.payment.create({
          data: {
            tenantId,
            orderId,
            cashShiftId: order.cashShiftId,
            receivedById: userId,
            method: p.method as PaymentMethod,
            amountCop: p.amountCop,
            reference: p.reference,
          },
        });
      }
      const newPaid = order.paidCop + totalPaid;
      const close = newPaid >= order.totalCop;
      await tx.order.update({
        where: { id: orderId },
        data: {
          paidCop: newPaid,
          status: close ? "PAID" : "OPEN",
          closedAt: close ? new Date() : null,
        },
      });
      if (close && order.tableId) {
        await tx.table.update({ where: { id: order.tableId }, data: { status: "FREE" } });
      }

      return { order, newPaid, close, totalPaid, changeCop, applied };
    });

    const { order, newPaid, close } = result;

    this.realtime.emitToTenant(tenantId, "order:updated", {
      orderId,
      tableId: order.tableId,
      totalCop: order.totalCop,
      paidCop: newPaid,
      status: close ? "PAID" : "OPEN",
    });

    if (close && order.tableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: order.tableId,
        status: "FREE",
        orderId: null,
        totalCop: 0,
      });
    }

    const updatedOrder = await this.prisma.order.findUnique({ where: { id: orderId } });
    return { ...updatedOrder, changeCop: result.changeCop };
  }
}