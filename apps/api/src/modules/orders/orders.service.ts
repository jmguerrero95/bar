import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { SOCKET_EVENTS } from "@app/shared";
import { CreateOrderDto, AddOrderItemsDto, MoveTableDto, MergeOrderDto, VoidItemDto } from "./orders.dto";
import * as bcrypt from "bcrypt";

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private async getActiveShift(tenantId: string) {
    const shift = await this.prisma.cashShift.findFirst({
      where: { tenantId, status: "OPEN" },
    });
    if (!shift) throw new BadRequestException("No hay turno abierto");
    return shift;
  }

  async findOpenOrders(tenantId: string) {
    const shift = await this.prisma.cashShift.findFirst({ where: { tenantId, status: "OPEN" } });
    if (!shift) return [];
    const orders = await this.prisma.order.findMany({
      where: { tenantId, cashShiftId: shift.id, status: "OPEN" },
      include: { table: true, waiter: true },
      orderBy: { openedAt: "desc" },
    });
    return orders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      type: o.type,
      tableId: o.tableId,
      tableName: o.table?.name ?? null,
      status: o.status,
      totalCop: o.totalCop,
      paidCop: o.paidCop,
      openedAt: o.openedAt,
      waiterName: o.waiter.name,
    }));
  }

  async findOne(tenantId: string, id: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, tenantId },
      include: {
        table: true,
        waiter: true,
        items: { include: { product: true, addedBy: true } },
        payments: true,
      },
    });
    if (!order) throw new NotFoundException("Comanda no encontrada");
    return order;
  }

  async create(tenantId: string, userId: string, dto: CreateOrderDto) {
    const shift = await this.getActiveShift(tenantId);

    const order = await this.prisma.$transaction(async (tx) => {
      let table = null;
      if (dto.type === "TABLE") {
        if (!dto.tableId) throw new BadRequestException("tableId requerido");
        table = await tx.table.findFirst({ where: { id: dto.tableId, tenantId } });
        if (!table) throw new NotFoundException("Mesa no encontrada");
        if (!table.isActive) throw new BadRequestException("La mesa está desactivada");
        if (table.status !== "FREE") throw new ConflictException("La mesa no está libre");
      }

      const count = await tx.order.count({ where: { tenantId, cashShiftId: shift.id } });
      const orderNumber = count + 1;

      const o = await tx.order.create({
        data: {
          tenantId,
          tableId: dto.type === "TABLE" ? dto.tableId : null,
          cashShiftId: shift.id,
          waiterId: userId,
          orderNumber,
          type: dto.type,
          status: "OPEN",
          notes: dto.notes,
        },
      });
      if (table) {
        await tx.table.update({ where: { id: table.id }, data: { status: "OCCUPIED" } });
      }
      return { order: o, table };
    });

    const table = order.table;
    if (table) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: table.id,
        status: "OCCUPIED",
        orderId: order.order.id,
        totalCop: 0,
      });
    }
    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId: order.order.id,
      tableId: order.order.tableId,
      totalCop: 0,
      paidCop: 0,
      status: "OPEN",
    });
    return order.order;
  }

  async addItems(tenantId: string, userId: string, orderId: string, dto: AddOrderItemsDto) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, tenantId } });
    if (!order) throw new NotFoundException("Comanda no encontrada");
    if (order.status !== "OPEN") throw new BadRequestException("La comanda no está abierta");

    const shift = await this.getActiveShift(tenantId);

    let nextRound = 1;
    type ProductType = Awaited<ReturnType<typeof this.prisma.product.findMany>>[number];
    let products: ProductType[] = [];
    const productMap = new Map<string, ProductType>();

    const createdItems: { id: string; productId: string; quantity: number; unitPriceCop: number; totalPriceCop: number; notes?: string | null; roundNumber: number }[] = [];

    await this.prisma.$transaction(async (tx) => {
      const agg = await tx.orderItem.aggregate({
        where: { tenantId, orderId },
        _max: { roundNumber: true },
      });
      nextRound = (agg._max.roundNumber ?? 0) + 1;

      const fetchedProducts = await tx.product.findMany({
        where: { tenantId, id: { in: dto.items.map((i) => i.productId) } },
      });
      products = fetchedProducts;
      for (const p of fetchedProducts) productMap.set(p.id, p);

      for (const input of dto.items) {
        const product = productMap.get(input.productId);
        if (!product || !product.isActive) throw new BadRequestException("Producto inválido");
        const qty = input.quantity ?? 1;
        const unitPriceCop = product.priceCop;
        const totalPriceCop = qty * unitPriceCop;
        const item = await tx.orderItem.create({
          data: {
            tenantId,
            orderId,
            productId: product.id,
            addedById: userId,
            roundNumber: nextRound,
            quantity: qty,
            unitPriceCop,
            totalPriceCop,
            notes: input.notes,
            status: "PENDING",
          },
        });
        createdItems.push({
          id: item.id,
          productId: product.id,
          quantity: qty,
          unitPriceCop,
          totalPriceCop,
          notes: input.notes,
          roundNumber: nextRound,
        });
        if (product.trackInventory) {
          await tx.product.update({
            where: { id: product.id },
            data: { stock: { decrement: qty } },
          });
        }
      }

      // recalculate totals
      const allItems = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const subtotal = allItems
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalPriceCop, 0);
      await tx.order.update({
        where: { id: orderId },
        data: { subtotalCop: subtotal, totalCop: subtotal - order.discountCop },
      });
    });

    // fetch updated order
    const updatedOrder = await this.prisma.order.findUnique({ where: { id: orderId } });

    // emit order:updated
    this.realtime.emitToTenant(tenantId, "order:updated", {
      orderId,
      tableId: order.tableId,
      totalCop: updatedOrder?.totalCop ?? 0,
      paidCop: updatedOrder?.paidCop ?? 0,
      status: updatedOrder?.status ?? "OPEN",
    });

    // kds round created
    const kdsItems = createdItems.filter((ci) => {
      const p = productMap.get(ci.productId);
      return p?.sendToKds;
    });
    if (kdsItems.length > 0) {
      const table = order.tableId
        ? await this.prisma.table.findUnique({ where: { id: order.tableId } })
        : null;
      const waiter = await this.prisma.user.findUnique({ where: { id: userId } });
      const kdsPayload = {
        orderId,
        orderNumber: order.orderNumber,
        tableName: table?.name ?? "Barra",
        waiterName: waiter?.name ?? "",
        roundNumber: nextRound,
        items: kdsItems.map((ci) => ({
          id: ci.id,
          productName: productMap.get(ci.productId)?.name ?? "",
          quantity: ci.quantity,
          notes: ci.notes ?? null,
          status: "PENDING",
          roundNumber: nextRound,
        })),
        sentAt: new Date().toISOString(),
      };
      this.realtime.emitToTenant(tenantId, "kds:round_created", kdsPayload);
    }

    // table updated total
    if (order.tableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: order.tableId,
        status: "OCCUPIED",
        orderId,
        totalCop: updatedOrder?.totalCop ?? 0,
      });
    }

    return { orderId, roundNumber: nextRound, items: createdItems };
  }

  async move(tenantId: string, orderId: string, dto: MoveTableDto) {
    const result = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, tenantId } });
      if (!order || order.status !== "OPEN") throw new BadRequestException("Comanda no disponible");
      const target = await tx.table.findFirst({ where: { id: dto.targetTableId, tenantId } });
      if (!target) throw new NotFoundException("Mesa no encontrada");
      if (!target.isActive) throw new BadRequestException("La mesa está desactivada");
      if (target.status !== "FREE") throw new ConflictException("Mesa destino no disponible");

      const sourceTableId = order.tableId;
      await tx.order.update({ where: { id: orderId }, data: { tableId: target.id } });
      await tx.table.update({ where: { id: target.id }, data: { status: "OCCUPIED" } });
      if (sourceTableId) {
        await tx.table.update({ where: { id: sourceTableId }, data: { status: "FREE" } });
      }
      return { order, target, sourceTableId };
    });

    const { order, target, sourceTableId } = result;

    this.realtime.emitToTenant(tenantId, "table:updated", {
      tableId: target.id,
      status: "OCCUPIED",
      orderId,
      totalCop: order.totalCop,
    });
    if (sourceTableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: sourceTableId,
        status: "FREE",
        orderId: null,
        totalCop: 0,
      });
    }
    this.realtime.emitToTenant(tenantId, "order:updated", {
      orderId,
      tableId: target.id,
      totalCop: order.totalCop,
      paidCop: order.paidCop,
      status: order.status,
    });
    return this.prisma.order.findUnique({ where: { id: orderId } });
  }

  async merge(tenantId: string, sourceOrderId: string, dto: MergeOrderDto) {
    const result = await this.prisma.$transaction(async (tx) => {
      const source = await tx.order.findFirst({ where: { id: sourceOrderId, tenantId } });
      const target = await tx.order.findFirst({ where: { id: dto.targetOrderId, tenantId } });
      if (!source || source.status !== "OPEN") throw new BadRequestException("Comanda origen no disponible");
      if (!target || target.status !== "OPEN") throw new BadRequestException("Comanda destino no disponible");
      if (source.id === target.id) throw new BadRequestException("No se puede fusionar la misma comanda");

      // move items
      await tx.orderItem.updateMany({ where: { tenantId, orderId: source.id }, data: { orderId: target.id } });
      // move payments
      await tx.payment.updateMany({ where: { tenantId, orderId: source.id }, data: { orderId: target.id } });
      // recalc target totals
      const allItems = await tx.orderItem.findMany({ where: { tenantId, orderId: target.id } });
      const subtotal = allItems.filter((i) => i.status !== "VOIDED").reduce((s, i) => s + i.totalPriceCop, 0);
      const paid = await tx.payment.aggregate({ where: { tenantId, orderId: target.id }, _sum: { amountCop: true } });
      const newTotal = Math.max(0, subtotal - target.discountCop);
      const newPaid = paid._sum.amountCop ?? 0;
      const autoClose = newPaid > 0 && newPaid >= newTotal;

      await tx.order.update({
        where: { id: target.id },
        data: {
          subtotalCop: subtotal,
          totalCop: newTotal,
          paidCop: newPaid,
          ...(autoClose ? { status: "PAID", closedAt: new Date() } : {}),
        },
      });
      // cancel source
      await tx.order.update({ where: { id: source.id }, data: { status: "CANCELLED", closedAt: new Date() } });
      if (source.tableId) {
        await tx.table.update({ where: { id: source.tableId }, data: { status: "FREE" } });
      }
      if (autoClose && target.tableId) {
        await tx.table.update({ where: { id: target.tableId }, data: { status: "FREE" } });
      }

      return { source, target, autoClose };
    });

    const { source, target, autoClose } = result;

    if (source.tableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: source.tableId,
        status: "FREE",
        orderId: null,
        totalCop: 0,
      });
    }
    const updatedTarget = await this.prisma.order.findUnique({ where: { id: target.id } });
    this.realtime.emitToTenant(tenantId, "order:updated", {
      orderId: target.id,
      tableId: target.tableId,
      totalCop: updatedTarget?.totalCop ?? 0,
      paidCop: updatedTarget?.paidCop ?? 0,
      status: updatedTarget?.status ?? "OPEN",
    });
    if (target.tableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: target.tableId,
        status: autoClose ? "FREE" : "OCCUPIED",
        orderId: autoClose ? null : target.id,
        totalCop: autoClose ? 0 : (updatedTarget?.totalCop ?? 0),
      });
    }
    return updatedTarget;
  }

  async voidItem(tenantId: string, userId: string, orderId: string, itemId: string, dto: VoidItemDto) {
    // verify admin PIN
    const owners = await this.prisma.user.findMany({
      where: { tenantId, role: "OWNER", isActive: true, pinHash: { not: null } },
    });
    let authorized: { id: string; name: string } | null = null;
    for (const o of owners) {
      if (o.pinHash && (await bcrypt.compare(dto.adminPin, o.pinHash))) {
        authorized = { id: o.id, name: o.name };
        break;
      }
    }
    if (!authorized) throw new ForbiddenException("PIN de administrador inválido");

    const requester = await this.prisma.user.findUnique({ where: { id: userId } });

    const result = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, tenantId } });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") throw new BadRequestException("No se puede anular un ítem de una comanda cerrada");
      const item = await tx.orderItem.findFirst({
        where: { id: itemId, tenantId, orderId },
        include: { product: true, addedBy: true },
      });
      if (!item) throw new NotFoundException("Item no encontrado");
      if (item.status === "VOIDED") throw new BadRequestException("El item ya fue anulado");

      // Recalculate totals before mutating: a blocked void must not leave any trace.
      const allItems = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const subtotal = allItems
        .filter((i) => i.status !== "VOIDED" && i.id !== itemId)
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const orderRec = await tx.order.findUnique({ where: { id: orderId } });
      const paidCop = orderRec?.paidCop ?? 0;
      const newTotal = Math.max(0, subtotal - (orderRec?.discountCop ?? 0));

      if (newTotal < paidCop) {
        throw new ConflictException("No puedes anular un ítem que ya fue cubierto por pagos registrados");
      }

      const autoClose = paidCop > 0 && newTotal <= paidCop;

      await tx.orderItem.update({ where: { id: itemId }, data: { status: "VOIDED" } });
      const voidLog = await tx.voidLog.create({
        data: {
          tenantId,
          orderId,
          orderItemId: itemId,
          requestedById: userId,
          authorizedById: authorized!.id,
          quantity: item.quantity,
          amountCop: item.totalPriceCop,
          reason: dto.reason,
        },
      });
      const restoresStock = dto.reason === "Error de digitación" || dto.reason === "Cliente canceló";
      if (item.product.trackInventory && restoresStock) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
      }

      await tx.order.update({
        where: { id: orderId },
        data: {
          subtotalCop: subtotal,
          totalCop: newTotal,
          ...(autoClose ? { status: "PAID", closedAt: new Date() } : {}),
        },
      });

      if (autoClose && order.tableId) {
        await tx.table.update({ where: { id: order.tableId }, data: { status: "FREE" } });
      }

      return { item, order, voidLogId: voidLog.id, newTotal, paidCop, autoClose };
    });

    const { item, order, voidLogId, newTotal, paidCop, autoClose } = result;

    const table = order.tableId ? await this.prisma.table.findUnique({ where: { id: order.tableId } }) : null;

    this.realtime.emitToTenant(tenantId, "void:created", {
      voidLogId,
      tableName: table?.name ?? "Barra",
      productName: item.product.name,
      amountCop: item.totalPriceCop,
      reason: dto.reason,
      requestedByName: requester?.name ?? "",
      authorizedByName: authorized.name,
      createdAt: new Date().toISOString(),
    });

    this.realtime.emitToTenant(tenantId, "order:updated", {
      orderId,
      tableId: order.tableId,
      totalCop: newTotal,
      paidCop,
      status: autoClose ? "PAID" : order.status,
    });

    if (order.tableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: order.tableId,
        status: autoClose ? "FREE" : "OCCUPIED",
        orderId: autoClose ? null : orderId,
        totalCop: autoClose ? 0 : newTotal,
      });
    }

    return { success: true };
  }

  async cancel(tenantId: string, orderId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, tenantId } });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") throw new BadRequestException("La comanda no está abierta");

      const items = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const hasActive = items.some((i) => i.status !== "VOIDED");
      if (hasActive || order.paidCop !== 0) {
        throw new ConflictException("No se puede liberar una comanda con productos activos o abonos. Anula o cobra primero.");
      }

      await tx.order.update({
        where: { id: orderId },
        data: { status: "CANCELLED", closedAt: new Date() },
      });
      if (order.tableId) {
        await tx.table.update({ where: { id: order.tableId }, data: { status: "FREE" } });
      }
      return order;
    });

    const order = result;
    this.realtime.emitToTenant(tenantId, "order:updated", {
      orderId,
      tableId: order.tableId,
      totalCop: 0,
      paidCop: 0,
      status: "CANCELLED",
    });
    if (order.tableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: order.tableId,
        status: "FREE",
        orderId: null,
        totalCop: 0,
      });
    }
    return { success: true };
  }
}