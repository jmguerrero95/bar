import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { SOCKET_EVENTS } from "@app/shared";
import { CreatePaymentsDto } from "./payments.dto";

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async create(tenantId: string, userId: string, orderId: string, dto: CreatePaymentsDto) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, tenantId } });
    if (!order) throw new NotFoundException("Comanda no encontrada");
    if (order.status !== "OPEN") throw new BadRequestException("La comanda no está abierta");

    const totalPaid = dto.payments.reduce((s, p) => s + p.amountCop, 0);

    await this.prisma.$transaction(async (tx) => {
      for (const p of dto.payments) {
        await tx.payment.create({
          data: {
            tenantId,
            orderId,
            cashShiftId: order.cashShiftId,
            receivedById: userId,
            method: p.method,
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
    });

    const updatedOrder = await this.prisma.order.findUnique({ where: { id: orderId } });

    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId,
      tableId: order.tableId,
      totalCop: updatedOrder?.totalCop ?? order.totalCop,
      paidCop: updatedOrder?.paidCop ?? 0,
      status: updatedOrder?.status ?? "OPEN",
    });

    if (updatedOrder?.status === "PAID" && order.tableId) {
      this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: order.tableId,
        status: "FREE",
        orderId: null,
        totalCop: 0,
      });
    }

    return updatedOrder;
  }
}