import { Injectable, NotFoundException, ConflictException } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { AuditService } from "../../core/audit/audit.service";
import { SOCKET_EVENTS } from "@app/shared";
import {
  CreateTableDto,
  UpdateTableDto,
  UpdateTableStatusDto,
} from "./tables.dto";

@Injectable()
export class TablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  async findAll(tenantId: string, branchId: string) {
    const tables = await this.prisma.table.findMany({
      where: { tenantId, branchId, isActive: true },
      orderBy: [{ zone: "asc" }, { number: "asc" }],
      include: {
        orders: {
          where: { status: "OPEN" },
          include: { waiter: true, items: true },
          take: 1,
        },
      },
    });
    return tables.map((t) => {
      const order = t.orders[0];
      const items = order?.items ?? [];
      const itemsCount = items
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.quantity, 0);
      const pendingKdsCount = items.filter((i) => i.status === "PENDING").length;
      return {
        id: t.id,
        name: t.name,
        number: t.number,
        capacity: t.capacity,
        status: t.status,
        zone: t.zone,
        isVip: t.isVip,
        minConsumptionCop: t.minConsumptionCop,
        depositCop: t.depositCop,
        orderId: order?.id ?? null,
        openedAt: order?.openedAt ?? null,
        totalCop: order?.totalCop ?? 0,
        paidCop: order?.paidCop ?? 0,
        orderMinConsumptionCop: order?.minConsumptionCop ?? t.minConsumptionCop,
        netConsumptionCop: order
          ? Math.max(0, order.subtotalCop - order.discountCop)
          : 0,
        waiterName: order?.waiter?.name ?? null,
        itemsCount,
        pendingKdsCount,
      };
    });
  }

  async manage(tenantId: string, branchId: string) {
    const tables = await this.prisma.table.findMany({
      where: { tenantId, branchId },
      orderBy: [{ zone: "asc" }, { number: "asc" }],
      include: {
        orders: {
          where: { status: "OPEN" },
          select: { id: true, totalCop: true, paidCop: true },
          take: 1,
        },
      },
    });
    return tables.map((t) => {
      const order = t.orders[0];
      return {
        id: t.id,
        name: t.name,
        number: t.number,
        capacity: t.capacity,
        zone: t.zone,
        isVip: t.isVip,
        minConsumptionCop: t.minConsumptionCop,
        depositCop: t.depositCop,
        isActive: t.isActive,
        status: t.status,
        hasOpenOrder: Boolean(order),
        orderId: order?.id ?? null,
        totalCop: order?.totalCop ?? 0,
        paidCop: order?.paidCop ?? 0,
      };
    });
  }

  async create(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateTableDto,
  ) {
    const existing = await this.prisma.table.findUnique({
      where: { branchId_number: { branchId, number: dto.number } },
    });
    if (existing) {
      throw new ConflictException("Ya existe una mesa con ese número en esta sede");
    }

    const table = await this.prisma.table.create({
      data: {
        tenantId,
        branchId,
        name: dto.name,
        number: dto.number,
        capacity: dto.capacity,
        zone: dto.zone,
        isVip: Boolean(dto.isVip),
        minConsumptionCop: dto.isVip ? (dto.minConsumptionCop ?? 0) : 0,
        depositCop: dto.isVip ? (dto.depositCop ?? 0) : 0,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
      tableId: table.id,
      status: table.status,
      orderId: null,
      totalCop: 0,
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "TABLE_CREATED",
      entity: "Table",
      entityId: table.id,
      metadata: {
        name: table.name,
        number: table.number,
        zone: table.zone,
        capacity: table.capacity,
      },
    });

    return table;
  }

  async update(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateTableDto,
  ) {
    const existing = await this.prisma.table.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Mesa no encontrada");

    if (dto.number !== undefined && dto.number !== existing.number) {
      const duplicate = await this.prisma.table.findUnique({
        where: { branchId_number: { branchId, number: dto.number } },
      });
      if (duplicate) {
        throw new ConflictException("Ya existe una mesa con ese número en esta sede");
      }
    }

    if (dto.isActive === false) {
      const openOrder = await this.prisma.order.findFirst({
        where: { tenantId, branchId, tableId: id, status: "OPEN" },
      });
      if (openOrder) {
        throw new ConflictException(
          "No puedes desactivar una mesa con comanda abierta",
        );
      }
    }

    const nextIsVip = dto.isVip !== undefined ? dto.isVip : existing.isVip;
    const updated = await this.prisma.table.update({
      where: { id },
      data: {
        name: dto.name,
        number: dto.number,
        capacity: dto.capacity,
        zone: dto.zone,
        isVip: dto.isVip,
        minConsumptionCop: nextIsVip ? dto.minConsumptionCop : 0,
        depositCop: nextIsVip ? dto.depositCop : 0,
        isActive: dto.isActive,
      },
    });

    const openOrder = await this.prisma.order.findFirst({
      where: { tenantId, branchId, tableId: updated.id, status: "OPEN" },
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
      tableId: updated.id,
      status: updated.status,
      orderId: openOrder?.id ?? null,
      totalCop: openOrder?.totalCop ?? 0,
    });

    const action =
      dto.isActive === false
        ? "TABLE_DEACTIVATED"
        : dto.isActive === true && !existing.isActive
          ? "TABLE_ACTIVATED"
          : "TABLE_UPDATED";

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action,
      entity: "Table",
      entityId: updated.id,
      metadata: {
        name: updated.name,
        number: updated.number,
        zone: updated.zone,
        capacity: updated.capacity,
        isActive: updated.isActive,
      },
    });

    return updated;
  }

  async updateStatus(
    tenantId: string,
    branchId: string,
    id: string,
    dto: UpdateTableStatusDto,
  ) {
    const table = await this.prisma.table.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!table) throw new NotFoundException("Mesa no encontrada");

    if ((dto.status as string) === "FREE") {
      const openOrder = await this.prisma.order.findFirst({
        where: { tenantId, branchId, tableId: id, status: "OPEN" },
      });
      if (openOrder) throw new ConflictException("La mesa tiene una comanda abierta");
    }

    const updated = await this.prisma.table.update({
      where: { id },
      data: { status: dto.status },
    });
    const order = await this.prisma.order.findFirst({
      where: { tenantId, branchId, tableId: id, status: "OPEN" },
    });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
      tableId: updated.id,
      status: updated.status,
      orderId: order?.id ?? null,
      totalCop: order?.totalCop ?? 0,
    });
    return updated;
  }
}
