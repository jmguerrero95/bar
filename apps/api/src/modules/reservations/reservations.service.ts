import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { SOCKET_EVENTS } from "@app/shared";
import { PrismaService } from "../../core/prisma/prisma.service";
import {
  lockReservationRow,
  lockTableRow,
} from "../../core/prisma/tx-lock.util";
import { AuditService } from "../../core/audit/audit.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { resolveBogotaDateRange } from "../../core/utils/bogota-date.util";
import type {
  CheckInReservationDto,
  CreateReservationDto,
  UpdateReservationDto,
} from "./reservations.dto";

@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  async list(
    tenantId: string,
    branchId: string,
    query: { date?: string; status?: string; eventId?: string },
  ) {
    let dateRange: { start: Date; end: Date } | null = null;
    if (query.date) {
      const resolved = resolveBogotaDateRange(query.date, query.date);
      dateRange = { start: resolved.start, end: resolved.end };
    }

    return this.prisma.tableReservation.findMany({
      where: {
        tenantId,
        branchId,
        ...(dateRange
          ? { reservedFor: { gte: dateRange.start, lte: dateRange.end } }
          : {}),
        ...(query.status
          ? {
              status: query.status as
                | "PENDING"
                | "CONFIRMED"
                | "SEATED"
                | "NO_SHOW"
                | "CANCELLED",
            }
          : {}),
        ...(query.eventId ? { eventId: query.eventId } : {}),
      },
      orderBy: [{ reservedFor: "asc" }, { createdAt: "desc" }],
      include: {
        table: { select: { id: true, name: true, number: true, zone: true, isVip: true } },
        event: { select: { id: true, name: true, status: true } },
        promoter: { select: { id: true, name: true } },
        order: { select: { id: true, orderNumber: true, status: true } },
      },
    });
  }

  async create(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateReservationDto,
  ) {
    if (dto.tableId) {
      const tbl = await this.prisma.table.findFirst({
        where: { id: dto.tableId, tenantId, branchId, isActive: true },
        select: { id: true },
      });
      if (!tbl) throw new BadRequestException("Mesa o palco inválido");
    }
    if (dto.eventId) {
      const ev = await this.prisma.venueEvent.findFirst({
        where: { id: dto.eventId, tenantId, branchId },
        select: { id: true },
      });
      if (!ev) throw new BadRequestException("Evento inválido");
    }
    if (dto.promoterId) {
      const prom = await this.prisma.promoter.findFirst({
        where: { id: dto.promoterId, tenantId, isActive: true },
        select: { id: true },
      });
      if (!prom) throw new BadRequestException("Promotor RRPP inválido");
    }

    const created = await this.prisma.tableReservation.create({
      data: {
        tenantId,
        branchId,
        eventId: dto.eventId ?? null,
        tableId: dto.tableId ?? null,
        promoterId: dto.promoterId ?? null,
        customerName: dto.customerName,
        customerPhone: dto.customerPhone,
        customerDoc: dto.customerDoc ?? null,
        partySize: dto.partySize ?? 4,
        reservedFor: new Date(dto.reservedFor),
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        depositCop: dto.depositCop ?? 0,
        depositMethod: dto.depositMethod ?? null,
        depositPaid: dto.depositPaid ?? false,
        status: dto.depositPaid ? "CONFIRMED" : "PENDING",
        notes: dto.notes ?? null,
        createdById: userId,
      },
      include: {
        table: { select: { id: true, name: true, number: true, zone: true, isVip: true } },
        event: { select: { id: true, name: true, status: true } },
        promoter: { select: { id: true, name: true } },
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "RESERVATION_CREATED",
      entity: "TableReservation",
      entityId: created.id,
      metadata: {
        customerName: created.customerName,
        partySize: created.partySize,
        depositCop: created.depositCop,
        depositPaid: created.depositPaid,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.RESERVATION_UPDATED, {
      reservationId: created.id,
      status: created.status,
    });
    return created;
  }

  async update(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateReservationDto,
  ) {
    const existing = await this.prisma.tableReservation.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Reserva no encontrada");
    if (existing.status === "SEATED") {
      throw new ConflictException(
        "Esta reserva ya hizo check-in en mesa; gestiona la comanda directamente",
      );
    }

    const updated = await this.prisma.tableReservation.update({
      where: { id: existing.id },
      data: {
        ...(dto.customerName !== undefined ? { customerName: dto.customerName } : {}),
        ...(dto.customerPhone !== undefined ? { customerPhone: dto.customerPhone } : {}),
        ...(dto.customerDoc !== undefined ? { customerDoc: dto.customerDoc } : {}),
        ...(dto.partySize !== undefined ? { partySize: dto.partySize } : {}),
        ...(dto.reservedFor !== undefined ? { reservedFor: new Date(dto.reservedFor) } : {}),
        ...(dto.expiresAt !== undefined
          ? { expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null }
          : {}),
        ...(dto.tableId !== undefined ? { tableId: dto.tableId } : {}),
        ...(dto.eventId !== undefined ? { eventId: dto.eventId } : {}),
        ...(dto.promoterId !== undefined ? { promoterId: dto.promoterId } : {}),
        ...(dto.depositCop !== undefined ? { depositCop: dto.depositCop } : {}),
        ...(dto.depositMethod !== undefined ? { depositMethod: dto.depositMethod } : {}),
        ...(dto.depositPaid !== undefined ? { depositPaid: dto.depositPaid } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
      },
      include: {
        table: { select: { id: true, name: true, number: true, zone: true, isVip: true } },
        event: { select: { id: true, name: true, status: true } },
        promoter: { select: { id: true, name: true } },
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "RESERVATION_UPDATED",
      entity: "TableReservation",
      entityId: updated.id,
      metadata: { status: updated.status, depositPaid: updated.depositPaid },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.RESERVATION_UPDATED, {
      reservationId: updated.id,
      status: updated.status,
    });
    return updated;
  }

  async checkIn(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: CheckInReservationDto,
  ) {
    const activeShift = await this.prisma.cashShift.findFirst({
      where: { tenantId, branchId, status: "OPEN" },
      orderBy: { openedAt: "asc" },
    });
    if (!activeShift) {
      throw new BadRequestException(
        "Debes abrir un turno de caja antes de hacer check-in en mesa",
      );
    }

    const { reservation, order, table } = await this.prisma.$transaction(async (tx) => {
      await lockReservationRow(tx, id);
      const resv = await tx.tableReservation.findFirst({
        where: { id, tenantId, branchId },
      });
      if (!resv) throw new NotFoundException("Reserva no encontrada");
      if (resv.status !== "PENDING" && resv.status !== "CONFIRMED") {
        throw new ConflictException(
          `La reserva no está disponible para check-in (estado actual: ${resv.status})`,
        );
      }

      const targetTableId = dto.tableId ?? resv.tableId;
      if (!targetTableId) {
        throw new BadRequestException(
          "Selecciona una mesa o palco libre para realizar el check-in",
        );
      }

      await lockTableRow(tx, targetTableId);
      const tbl = await tx.table.findFirst({
        where: { id: targetTableId, tenantId, branchId },
      });
      if (!tbl || !tbl.isActive) throw new NotFoundException("Mesa no encontrada o inactiva");
      if (tbl.status !== "FREE") {
        throw new ConflictException(`La mesa ${tbl.name} ya está ocupada`);
      }

      const activeEvent = resv.eventId
        ? await tx.venueEvent.findFirst({
            where: { id: resv.eventId, tenantId, branchId },
            select: {
              id: true,
              vipMinConsumptionOverrideCop: true,
              vipDepositOverrideCop: true,
            },
          })
        : await tx.venueEvent.findFirst({
            where: { tenantId, branchId, status: "ACTIVE" },
            select: {
              id: true,
              vipMinConsumptionOverrideCop: true,
              vipDepositOverrideCop: true,
            },
          });

      const minConsumptionCop = tbl.isVip
        ? Math.max(
            0,
            activeEvent?.vipMinConsumptionOverrideCop ?? tbl.minConsumptionCop ?? 0,
          )
        : 0;

      const depositCreditCop =
        resv.depositPaid && resv.depositCop > 0 ? resv.depositCop : 0;

      const orderCount = await tx.order.count({
        where: { tenantId, branchId, cashShiftId: activeShift.id },
      });

      const createdOrder = await tx.order.create({
        data: {
          tenantId,
          branchId,
          tableId: tbl.id,
          tableGroupId: tbl.tableGroupId ?? null,
          cashShiftId: activeShift.id,
          waiterId: userId,
          promoterId: resv.promoterId ?? null,
          eventId: activeEvent?.id ?? resv.eventId ?? null,
          orderNumber: orderCount + 1,
          type: "TABLE",
          status: "OPEN",
          tabName: resv.customerName,
          minConsumptionCop,
          paidCop: depositCreditCop,
          notes:
            dto.notes?.trim() ||
            resv.notes ||
            `Check-in reserva (${resv.partySize} pers.)`,
        },
      });

      if (depositCreditCop > 0) {
        // EN: Reservation deposits collected prior to check-in are credited using OTHER so they apply
        //     toward the customer's tab without distorting expected drawer CASH/NEQUI/CARD totals.
        // ES: El abono previo de reserva se acredita como OTHER para descontarse de la cuenta sin alterar el efectivo esperado en caja.
        await tx.payment.create({
          data: {
            tenantId,
            branchId,
            orderId: createdOrder.id,
            cashShiftId: activeShift.id,
            receivedById: userId,
            method: "OTHER",
            amountCop: depositCreditCop,
            reference: `Abono Reserva ${resv.customerName.slice(0, 32)}`,
          },
        });
      }

      await tx.table.update({
        where: { id: tbl.id },
        data: { status: "OCCUPIED" },
      });

      const updatedResv = await tx.tableReservation.update({
        where: { id: resv.id },
        data: {
          status: "SEATED",
          tableId: tbl.id,
          orderId: createdOrder.id,
        },
      });

      return { reservation: updatedResv, order: createdOrder, table: tbl };
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "RESERVATION_CHECKED_IN",
      entity: "TableReservation",
      entityId: reservation.id,
      metadata: {
        tableId: table.id,
        tableName: table.name,
        orderId: order.id,
        depositCreditedCop: order.paidCop,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
      tableId: table.id,
      status: "OCCUPIED",
      orderId: order.id,
      totalCop: order.totalCop,
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId: order.id,
      tableId: table.id,
      totalCop: order.totalCop,
      paidCop: order.paidCop,
      status: order.status,
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.RESERVATION_UPDATED, {
      reservationId: reservation.id,
      status: reservation.status,
      orderId: order.id,
    });

    return { reservation, order };
  }
}
