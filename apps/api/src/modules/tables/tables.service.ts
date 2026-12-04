import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";
import { lockOrdersOrdered, lockTableRow, lockTablesOrdered } from "../../core/prisma/tx-lock.util";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { AuditService } from "../../core/audit/audit.service";
import { SOCKET_EVENTS } from "@app/shared";
import { computeOrderTotals, sumActiveOrderItemsCop } from "../orders/orders-totals.helper";
import {
  CreateTableDto,
  DetachTableFromGroupDto,
  JoinTablesGroupDto,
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

  private async resolveZoneRecord(
    tenantId: string,
    branchId: string,
    zoneId?: string | null,
    zoneName?: string,
  ): Promise<{ id: string; name: string } | null> {
    if (zoneId) {
      const found = await this.prisma.zone.findFirst({
        where: { id: zoneId, tenantId, branchId },
        select: { id: true, name: true },
      });
      if (!found) throw new BadRequestException("Zona o piso inválido para esta sede");
      return found;
    }
    const cleanName = zoneName?.trim();
    if (!cleanName) return null;
    const upserted = await this.prisma.zone.upsert({
      where: { branchId_name: { branchId, name: cleanName } },
      create: { tenantId, branchId, name: cleanName, floorNumber: 1 },
      update: {},
      select: { id: true, name: true },
    });
    return upserted;
  }

  async findAll(
    tenantId: string,
    branchId: string,
    actor?: { id: string; role: string; allZones?: boolean },
    includeAll = false,
  ) {
    let allowedZoneIds: string[] | null = null;
    if (actor?.role === "WAITER" && actor.allZones === false && !includeAll) {
      const assigned = await this.prisma.userZone.findMany({
        where: { tenantId, branchId, userId: actor.id },
        select: { zoneId: true },
      });
      allowedZoneIds = assigned.map((z) => z.zoneId);
    }

    const tables = await this.prisma.table.findMany({
      where: {
        tenantId,
        branchId,
        isActive: true,
        ...(allowedZoneIds !== null ? { zoneId: { in: allowedZoneIds } } : {}),
      },
      orderBy: [{ zone: "asc" }, { number: "asc" }],
      include: {
        zoneRef: { select: { id: true, name: true, floorNumber: true, color: true } },
        tableGroup: {
          include: {
            tables: {
              select: { id: true, name: true, number: true },
              orderBy: { number: "asc" },
            },
            orders: {
              where: { status: "OPEN" },
              include: { waiter: true, items: true },
              orderBy: [{ isSubTab: "asc" }, { openedAt: "asc" }],
            },
          },
        },
        orders: {
          where: { status: "OPEN" },
          include: { waiter: true, items: true },
          orderBy: [{ isSubTab: "asc" }, { openedAt: "asc" }],
        },
      },
    });

    return tables.map((t) => {
      const activeOrders =
        t.tableGroup && t.tableGroup.status === "ACTIVE"
          ? t.tableGroup.orders
          : t.orders;
      const primaryOrder = activeOrders.find((o) => !o.isSubTab) ?? activeOrders[0];
      const allItems = activeOrders.flatMap((o) => o.items);
      const activeItems = allItems.filter((i) => i.status !== "VOIDED");
      const itemsCount = activeItems.reduce((s, i) => s + i.quantity, 0);
      const pendingKdsCount = activeItems.filter((i) => i.status === "PENDING").length;

      let lastItemAddedAt: Date | null = primaryOrder?.openedAt ?? null;
      for (const it of activeItems) {
        if (!lastItemAddedAt || it.createdAt > lastItemAddedAt) {
          lastItemAddedAt = it.createdAt;
        }
      }

      const combinedTotalCop = activeOrders.reduce((s, o) => s + o.totalCop, 0);
      const combinedPaidCop = activeOrders.reduce((s, o) => s + o.paidCop, 0);
      const combinedNetCop = activeOrders.reduce(
        (s, o) => s + Math.max(0, o.subtotalCop - o.discountCop),
        0,
      );

      return {
        id: t.id,
        name: t.name,
        number: t.number,
        capacity: t.capacity,
        status: t.status,
        zone: t.zoneRef?.name ?? t.zone,
        zoneId: t.zoneId,
        floorNumber: t.zoneRef?.floorNumber ?? 1,
        zoneColor: t.zoneRef?.color ?? "#F59E0B",
        posX: t.posX,
        posY: t.posY,
        width: t.width,
        height: t.height,
        shape: t.shape,
        tableGroupId: t.tableGroup?.status === "ACTIVE" ? t.tableGroup.id : null,
        tableGroupName: t.tableGroup?.status === "ACTIVE" ? t.tableGroup.name : null,
        tableGroupPrimaryId:
          t.tableGroup?.status === "ACTIVE" ? t.tableGroup.primaryTableId : null,
        tableGroupTables:
          t.tableGroup?.status === "ACTIVE" ? t.tableGroup.tables : [],
        isVip: t.isVip,
        minConsumptionCop: t.minConsumptionCop,
        depositCop: t.depositCop,
        orderId: primaryOrder?.id ?? null,
        openedAt: primaryOrder?.openedAt ?? null,
        lastItemAddedAt,
        totalCop: combinedTotalCop,
        paidCop: combinedPaidCop,
        openTabsCount: activeOrders.length,
        openTabs: activeOrders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          tabName: o.tabName,
          isSubTab: o.isSubTab,
          totalCop: o.totalCop,
          paidCop: o.paidCop,
        })),
        orderMinConsumptionCop: primaryOrder?.minConsumptionCop ?? t.minConsumptionCop,
        netConsumptionCop: combinedNetCop,
        waiterName: primaryOrder?.waiter?.name ?? null,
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
        zoneRef: { select: { id: true, name: true, floorNumber: true, color: true } },
        orders: {
          where: { status: "OPEN" },
          select: { id: true, totalCop: true, paidCop: true },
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
        zone: t.zoneRef?.name ?? t.zone,
        zoneId: t.zoneId,
        floorNumber: t.zoneRef?.floorNumber ?? 1,
        posX: t.posX,
        posY: t.posY,
        width: t.width,
        height: t.height,
        shape: t.shape,
        tableGroupId: t.tableGroupId,
        isVip: t.isVip,
        minConsumptionCop: t.minConsumptionCop,
        depositCop: t.depositCop,
        isActive: t.isActive,
        status: t.status,
        hasOpenOrder: t.orders.length > 0,
        orderId: order?.id ?? null,
        totalCop: t.orders.reduce((s, o) => s + o.totalCop, 0),
        paidCop: t.orders.reduce((s, o) => s + o.paidCop, 0),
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

    const resolvedZone = await this.resolveZoneRecord(
      tenantId,
      branchId,
      dto.zoneId,
      dto.zone,
    );

    const table = await this.prisma.table.create({
      data: {
        tenantId,
        branchId,
        name: dto.name,
        number: dto.number,
        capacity: dto.capacity,
        zone: resolvedZone?.name ?? dto.zone,
        zoneId: resolvedZone?.id ?? null,
        posX: dto.posX ?? null,
        posY: dto.posY ?? null,
        width: dto.width ?? 1,
        height: dto.height ?? 1,
        shape: dto.shape ?? "SQUARE",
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
    const resolvedZone =
      dto.zoneId !== undefined || dto.zone !== undefined
        ? await this.resolveZoneRecord(tenantId, branchId, dto.zoneId, dto.zone)
        : null;

    const { existing, updated, openOrder } = await this.prisma.$transaction(
      async (tx) => {
        await lockTableRow(tx, id);
        const cur = await tx.table.findFirst({
          where: { id, tenantId, branchId },
        });
        if (!cur) throw new NotFoundException("Mesa no encontrada");

        if (dto.number !== undefined && dto.number !== cur.number) {
          const duplicate = await tx.table.findUnique({
            where: { branchId_number: { branchId, number: dto.number } },
          });
          if (duplicate) {
            throw new ConflictException(
              "Ya existe una mesa con ese número en esta sede",
            );
          }
        }

        const activeOrder = await tx.order.findFirst({
          where: { tenantId, branchId, tableId: id, status: "OPEN" },
        });

        if (dto.isActive === false && activeOrder) {
          throw new ConflictException(
            "No puedes desactivar una mesa con comanda abierta",
          );
        }

        const nextIsVip = dto.isVip !== undefined ? dto.isVip : cur.isVip;
        const saved = await tx.table.update({
          where: { id },
          data: {
            name: dto.name,
            number: dto.number,
            capacity: dto.capacity,
            ...(resolvedZone
              ? { zone: resolvedZone.name, zoneId: resolvedZone.id }
              : dto.zone !== undefined
                ? { zone: dto.zone }
                : {}),
            ...(dto.posX !== undefined ? { posX: dto.posX } : {}),
            ...(dto.posY !== undefined ? { posY: dto.posY } : {}),
            ...(dto.width !== undefined ? { width: dto.width } : {}),
            ...(dto.height !== undefined ? { height: dto.height } : {}),
            ...(dto.shape !== undefined ? { shape: dto.shape } : {}),
            isVip: dto.isVip,
            minConsumptionCop: nextIsVip ? dto.minConsumptionCop : 0,
            depositCop: nextIsVip ? dto.depositCop : 0,
            isActive: dto.isActive,
          },
        });

        return { existing: cur, updated: saved, openOrder: activeOrder };
      },
    );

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

  async joinGroup(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: JoinTablesGroupDto,
  ) {
    const memberIds = Array.from(new Set([dto.primaryTableId, ...dto.tableIds]));
    if (memberIds.length < 2) {
      throw new BadRequestException("Selecciona al menos 2 mesas para unir físicamente");
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await lockTablesOrdered(tx, memberIds);
      const tables = await tx.table.findMany({
        where: { id: { in: memberIds }, tenantId, branchId, isActive: true },
        orderBy: { number: "asc" },
      });
      if (tables.length !== memberIds.length) {
        throw new BadRequestException("Una o más mesas no están activas en esta sede");
      }

      const primaryTable = tables.find((t) => t.id === dto.primaryTableId);
      if (!primaryTable) throw new NotFoundException("Mesa principal no encontrada");

      const foreignGroup = tables.find(
        (t) =>
          t.tableGroupId &&
          t.tableGroupId !== primaryTable.tableGroupId,
      );
      if (foreignGroup) {
        throw new ConflictException(
          `La mesa ${foreignGroup.name} ya pertenece a otro grupo físico`,
        );
      }

      const openOrders = await tx.order.findMany({
        where: {
          tenantId,
          branchId,
          status: "OPEN",
          tableId: { in: memberIds },
        },
        orderBy: [{ isSubTab: "asc" }, { openedAt: "asc" }],
      });

      if (openOrders.length > 0) {
        await lockOrdersOrdered(
          tx,
          openOrders.map((o) => o.id),
        );
      }

      let primaryOrder =
        openOrders.find((o) => o.tableId === primaryTable.id && !o.isSubTab) ??
        openOrders.find((o) => !o.isSubTab) ??
        openOrders[0] ??
        null;

      if (!primaryOrder) {
        const shift = await tx.cashShift.findFirst({
          where: { tenantId, branchId, status: "OPEN" },
          orderBy: { openedAt: "asc" },
        });
        if (!shift) throw new BadRequestException("No hay turno abierto");
        const count = await tx.order.count({
          where: { tenantId, branchId, cashShiftId: shift.id },
        });
        const totalMin =
          dto.minConsumptionCop !== undefined
            ? dto.minConsumptionCop
            : tables.reduce((s, t) => s + (t.isVip ? t.minConsumptionCop : 0), 0);

        primaryOrder = await tx.order.create({
          data: {
            tenantId,
            branchId,
            tableId: primaryTable.id,
            cashShiftId: shift.id,
            waiterId: userId,
            orderNumber: count + 1,
            type: "TABLE",
            status: "OPEN",
            minConsumptionCop: totalMin,
          },
        });
      } else if (primaryOrder.tableId !== primaryTable.id) {
        await tx.order.update({
          where: { id: primaryOrder.id },
          data: { tableId: primaryTable.id },
        });
      }

      const groupName =
        dto.name?.trim() || `Grupo ${tables.map((t) => t.number).join("+")}`;

      let group;
      if (primaryTable.tableGroupId) {
        group = await tx.tableGroup.update({
          where: { id: primaryTable.tableGroupId },
          data: { name: groupName },
        });
      } else {
        group = await tx.tableGroup.create({
          data: {
            tenantId,
            branchId,
            name: groupName,
            primaryTableId: primaryTable.id,
            status: "ACTIVE",
          },
        });
      }

      // EN: Fold primary orders of joined tables into primaryOrder so the physical group bills together,
      //     while keeping personal sub-tabs linked to the group via tableGroupId.
      // ES: Consolida las comandas principales de las mesas unidas en la cuenta del grupo y mantiene las sub-cuentas personales activas.
      let mergedDiscount = primaryOrder.discountCop;
      let mergedTip = primaryOrder.tipCop;
      let mergedMin =
        dto.minConsumptionCop !== undefined
          ? dto.minConsumptionCop
          : primaryOrder.minConsumptionCop;

      for (const other of openOrders) {
        if (other.id === primaryOrder.id) continue;
        if (other.isSubTab) {
          await tx.order.update({
            where: { id: other.id },
            data: { tableGroupId: group.id },
          });
          continue;
        }
        await tx.orderItem.updateMany({
          where: { tenantId, orderId: other.id },
          data: { orderId: primaryOrder.id },
        });
        await tx.payment.updateMany({
          where: { tenantId, orderId: other.id },
          data: { orderId: primaryOrder.id },
        });
        await tx.coverRedemption.updateMany({
          where: { tenantId, orderId: other.id },
          data: { orderId: primaryOrder.id },
        });
        await tx.voidLog.updateMany({
          where: { tenantId, orderId: other.id },
          data: { orderId: primaryOrder.id },
        });
        mergedDiscount += other.discountCop;
        mergedTip += other.tipCop;
        if (dto.minConsumptionCop === undefined) {
          mergedMin += other.minConsumptionCop;
        }
        await tx.order.update({
          where: { id: other.id },
          data: { status: "CANCELLED", closedAt: new Date() },
        });
      }

      const items = await tx.orderItem.findMany({
        where: { tenantId, orderId: primaryOrder.id },
      });
      const subtotalCop = sumActiveOrderItemsCop(items);
      const paidAgg = await tx.payment.aggregate({
        where: { tenantId, orderId: primaryOrder.id },
        _sum: { amountCop: true },
      });
      const paidCop = paidAgg._sum.amountCop ?? 0;
      const totals = computeOrderTotals(subtotalCop, mergedDiscount, mergedTip);

      const finalOrder = await tx.order.update({
        where: { id: primaryOrder.id },
        data: {
          tableId: primaryTable.id,
          tableGroupId: group.id,
          subtotalCop,
          discountCop: totals.effectiveDiscount,
          tipCop: totals.effectiveTip,
          totalCop: totals.totalCop,
          paidCop,
          minConsumptionCop: mergedMin,
        },
      });

      await tx.table.updateMany({
        where: { id: { in: memberIds }, tenantId, branchId },
        data: { status: "OCCUPIED", tableGroupId: group.id },
      });

      return { group, order: finalOrder, tables };
    });

    for (const t of result.tables) {
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: t.id,
        status: "OCCUPIED",
        orderId: result.order.id,
        totalCop: result.order.totalCop,
      });
    }
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId: result.order.id,
      tableId: result.order.tableId,
      totalCop: result.order.totalCop,
      paidCop: result.order.paidCop,
      status: result.order.status,
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "TABLE_GROUP_JOINED",
      entity: "TableGroup",
      entityId: result.group.id,
      metadata: {
        name: result.group.name,
        tableNames: result.tables.map((t) => t.name),
        orderId: result.order.id,
      },
    });

    return { group: result.group, order: result.order };
  }

  async detachFromGroup(
    tenantId: string,
    branchId: string,
    userId: string,
    groupId: string,
    dto: DetachTableFromGroupDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const group = await tx.tableGroup.findFirst({
        where: { id: groupId, tenantId, branchId, status: "ACTIVE" },
        include: { tables: { orderBy: { number: "asc" } } },
      });
      if (!group) throw new NotFoundException("Grupo de mesas no encontrado");

      const target = group.tables.find((t) => t.id === dto.tableId);
      if (!target) throw new BadRequestException("La mesa no pertenece a este grupo");

      if (dto.tableId === group.primaryTableId && group.tables.length > 2) {
        throw new ConflictException(
          "Mueve o cobra la cuenta principal antes de separar la mesa ancla del grupo",
        );
      }

      await lockTablesOrdered(
        tx,
        group.tables.map((t) => t.id),
      );

      const remainingTables = group.tables.filter((t) => t.id !== dto.tableId);
      await tx.table.update({
        where: { id: dto.tableId },
        data: { status: "FREE", tableGroupId: null },
      });

      let dissolved = false;
      if (remainingTables.length <= 1) {
        dissolved = true;
        const survivor = remainingTables[0];
        if (survivor) {
          await tx.table.update({
            where: { id: survivor.id },
            data: { tableGroupId: null },
          });
          await tx.order.updateMany({
            where: { tenantId, branchId, tableGroupId: group.id, status: "OPEN" },
            data: { tableId: survivor.id, tableGroupId: null },
          });
        }
        await tx.tableGroup.update({
          where: { id: group.id },
          data: { status: "CLOSED", closedAt: new Date() },
        });
      }

      return { group, detachedId: dto.tableId, remainingTables, dissolved };
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
      tableId: result.detachedId,
      status: "FREE",
      orderId: null,
      totalCop: 0,
    });
    for (const rem of result.remainingTables) {
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: rem.id,
        status: rem.status,
      });
    }

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "TABLE_GROUP_DETACHED",
      entity: "TableGroup",
      entityId: result.group.id,
      metadata: {
        detachedTableId: result.detachedId,
        dissolved: result.dissolved,
      },
    });

    return { success: true, dissolved: result.dissolved };
  }

  async updateStatus(
    tenantId: string,
    branchId: string,
    id: string,
    dto: UpdateTableStatusDto,
  ) {
    const { updated, order } = await this.prisma.$transaction(async (tx) => {
      await lockTableRow(tx, id);
      const table = await tx.table.findFirst({
        where: { id, tenantId, branchId },
      });
      if (!table) throw new NotFoundException("Mesa no encontrada");

      if (dto.status !== "OCCUPIED" && dto.status !== "PAYING") {
        const activeOrder = await tx.order.findFirst({
          where: { tenantId, branchId, tableId: id, status: "OPEN" },
        });
        if (activeOrder) throw new ConflictException("La mesa tiene una comanda abierta");
      }

      const saved = await tx.table.update({
        where: { id },
        data: { status: dto.status },
      });
      const activeOrder = await tx.order.findFirst({
        where: { tenantId, branchId, tableId: id, status: "OPEN" },
      });
      return { updated: saved, order: activeOrder };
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
