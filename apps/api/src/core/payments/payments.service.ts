import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { lockCashShiftRow, lockOrderRow } from "../prisma/tx-lock.util";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { DianService } from "../dian/dian.service";
import { PaymentMethod, SOCKET_EVENTS } from "@app/shared";
import { releaseTableOrGroupIfIdle } from "../../modules/orders/orders-totals.helper";
import { CreatePaymentsDto } from "./payments.dto";

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    @Optional() private readonly dian?: DianService,
  ) {}

  async create(
    tenantId: string,
    branchId: string,
    userId: string,
    orderId: string,
    dto: CreatePaymentsDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);

      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
      });
      if (!order) throw new NotFoundException("Comanda no encontrada");

      // EN: Idempotency guard for offline-synced payments: if this clientUuid was already committed, return the current order untouched.
      // ES: Guardia de idempotencia para pagos sincronizados offline: si el clientUuid ya fue aplicado, retorna la comanda sin duplicar el cobro.
      if (dto.clientUuid && typeof tx.payment.findFirst === "function") {
        const existingPayment = await tx.payment.findFirst({
          where: { tenantId, branchId, clientUuid: dto.clientUuid },
          select: { id: true },
        });
        if (existingPayment) {
          return {
            order,
            newPaid: order.paidCop,
            close: order.status === "PAID",
            changeCop: 0,
            idempotent: true,
          };
        }
      }

      if (order.status !== "OPEN") {
        throw new BadRequestException("La comanda no está abierta");
      }

      let targetCashShiftId: string;
      if (dto.cashRegisterId) {
        const shift = await tx.cashShift.findFirst({
          where: {
            tenantId,
            branchId,
            cashRegisterId: dto.cashRegisterId,
            status: "OPEN",
          },
        });
        if (!shift) {
          throw new BadRequestException("La caja seleccionada no tiene turno abierto");
        }
        targetCashShiftId = shift.id;
      } else {
        const openShifts = await tx.cashShift.findMany({
          where: { tenantId, branchId, status: "OPEN" },
          select: { id: true },
        });
        if (openShifts.length === 0) {
          throw new BadRequestException("No hay turno abierto");
        }
        if (openShifts.length === 1) {
          targetCashShiftId = openShifts[0].id;
        } else if (openShifts.some((s) => s.id === order.cashShiftId)) {
          targetCashShiftId = order.cashShiftId;
        } else {
          throw new BadRequestException(
            "Hay varias cajas abiertas; selecciona la caja donde ingresa el pago",
          );
        }
      }

      await lockCashShiftRow(tx, targetCashShiftId);
      if (typeof tx.cashShift.findUnique === "function") {
        const freshShift = await tx.cashShift.findUnique({
          where: { id: targetCashShiftId },
          select: { status: true },
        });
        if (!freshShift || freshShift.status !== "OPEN") {
          throw new ConflictException(
            "El turno de caja seleccionado ya fue cerrado; abre un nuevo turno",
          );
        }
      }

      const remaining = order.totalCop - order.paidCop;

      // EN: Settle non-cash methods first so only CASH over-tenders generate customer changeCop (vueltas);
      //     digital/card payments cannot exceed remaining balance since they cannot yield physical change.
      // ES: Aplicamos primero medios no-efectivo para que solo el exceso en EFECTIVO genere vueltas (changeCop);
      //     Nequi/Datáfono no pueden superar el saldo pendiente porque no devuelven cambio físico.
      const sorted = [...dto.payments].sort((a, b) => {
        const aCash = a.method === "CASH" ? 1 : 0;
        const bCash = b.method === "CASH" ? 1 : 0;
        return aCash - bCash;
      });

      const nonCashTotal = sorted
        .filter((p) => p.method !== "CASH")
        .reduce((s, p) => s + p.amountCop, 0);
      if (nonCashTotal > remaining) {
        throw new BadRequestException(
          "Los pagos digitales/tarjeta superan el saldo pendiente",
        );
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
          applied.push({
            method: p.method,
            amountCop: appliedAmount,
            reference: p.reference,
          });
        }
        runningRemaining -= appliedAmount;
      }

      const totalPaid = applied.reduce((s, p) => s + p.amountCop, 0);

      for (const [idx, p] of applied.entries()) {
        await tx.payment.create({
          data: {
            tenantId,
            branchId,
            orderId,
            cashShiftId: targetCashShiftId,
            receivedById: userId,
            method: p.method as PaymentMethod,
            amountCop: p.amountCop,
            reference: p.reference,
            ...(dto.clientUuid && idx === 0 ? { clientUuid: dto.clientUuid } : {}),
          },
        });
      }

      let targetCustomerId = order.customerId;
      if (dto.customerId) {
        const existingCustomer = await tx.customer.findFirst({
          where: { id: dto.customerId, tenantId },
          select: { id: true },
        });
        if (!existingCustomer) {
          throw new BadRequestException("Cliente seleccionado no existe en este local");
        }
        targetCustomerId = existingCustomer.id;
      } else if (dto.customer) {
        const docType = dto.customer.docType ?? "CC";
        const docNumber = dto.customer.docNumber.trim();
        const upsertedCustomer = await tx.customer.upsert({
          where: {
            tenantId_docType_docNumber: {
              tenantId,
              docType,
              docNumber,
            },
          },
          create: {
            tenantId,
            docType,
            docNumber,
            name: dto.customer.name.trim(),
            email: dto.customer.email?.trim() || null,
            phone: dto.customer.phone?.trim() || null,
            address: dto.customer.address?.trim() || null,
          },
          update: {
            name: dto.customer.name.trim(),
            email: dto.customer.email !== undefined ? dto.customer.email.trim() || null : undefined,
            phone: dto.customer.phone !== undefined ? dto.customer.phone.trim() || null : undefined,
            address: dto.customer.address !== undefined ? dto.customer.address.trim() || null : undefined,
          },
        });
        targetCustomerId = upsertedCustomer.id;
      }

      const newPaid = order.paidCop + totalPaid;
      const close = newPaid >= order.totalCop;
      await tx.order.update({
        where: { id: orderId },
        data: {
          paidCop: newPaid,
          customerId: targetCustomerId,
          status: close ? "PAID" : "OPEN",
          closedAt: close ? new Date() : null,
        },
      });
      const freedTableIds = await releaseTableOrGroupIfIdle(tx, tenantId, order, close);

      return { order, newPaid, close, changeCop, freedTableIds, idempotent: false };
    });

    if (result.idempotent) {
      return { ...result.order, changeCop: 0 };
    }

    const { order, newPaid, close, freedTableIds } = result;

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId,
      tableId: order.tableId,
      totalCop: order.totalCop,
      paidCop: newPaid,
      status: close ? "PAID" : "OPEN",
    });

    for (const freedId of freedTableIds ?? []) {
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: freedId,
        status: "FREE",
        orderId: null,
        totalCop: 0,
      });
    }

    if (close && this.dian) {
      void this.dian.syncOrderToDian(orderId).catch((err) => {
        console.error("[PaymentsService] Error en emisión asíncrona DIAN", err);
      });
    }

    const updatedOrder = await this.prisma.order.findUnique({ where: { id: orderId } });
    return { ...updatedOrder, changeCop: result.changeCop };
  }
}
