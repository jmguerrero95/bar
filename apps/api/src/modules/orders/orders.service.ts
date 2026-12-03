import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { AuditService } from "../../core/audit/audit.service";
import { SOCKET_EVENTS } from "@app/shared";
import {
  CreateOrderDto,
  AddOrderItemsDto,
  MoveTableDto,
  MergeOrderDto,
  VoidItemDto,
  ApplyDiscountDto,
  UpdateTipDto,
  SplitOrderDto,
} from "./orders.dto";
import * as bcrypt from "bcrypt";

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  /**
   * Single source of truth for order totals.
   * totalCop = (subtotal - discount) + voluntary tip, never below zero.
   */
  private computeTotals(subtotalCop: number, discountCop: number, tipCop: number) {
    const effectiveDiscount = Math.min(discountCop, subtotalCop);
    const effectiveTip = subtotalCop === 0 ? 0 : tipCop;
    const totalCop = Math.max(0, subtotalCop - effectiveDiscount) + effectiveTip;
    return { effectiveDiscount, effectiveTip, totalCop };
  }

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
    const shift = await this.getActiveShift(tenantId);

    let nextRound = 1;
    type ProductType = Awaited<ReturnType<typeof this.prisma.product.findMany>>[number];
    let products: ProductType[] = [];
    const productMap = new Map<string, ProductType>();

    const createdItems: { id: string; productId: string; quantity: number; unitPriceCop: number; totalPriceCop: number; notes?: string | null; roundNumber: number }[] = [];

    const order = await this.prisma.$transaction(async (tx) => {
      const current = await tx.order.findFirst({ where: { id: orderId, tenantId } });
      if (!current) throw new NotFoundException("Comanda no encontrada");
      if (current.status !== "OPEN") throw new BadRequestException("La comanda no está abierta");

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

      // recalculate totals with the shared formula
      const allItems = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const subtotal = allItems
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const { totalCop } = this.computeTotals(subtotal, current.discountCop, current.tipCop);
      await tx.order.update({
        where: { id: orderId },
        data: { subtotalCop: subtotal, totalCop },
      });

      return current;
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
      const combinedDiscount = source.discountCop + target.discountCop;
      const combinedTip = source.tipCop + target.tipCop;
      const { effectiveDiscount, effectiveTip, totalCop: newTotal } = this.computeTotals(
        subtotal,
        combinedDiscount,
        combinedTip,
      );
      const newPaid = paid._sum.amountCop ?? 0;
      const autoClose = newPaid > 0 && newPaid >= newTotal;

      await tx.order.update({
        where: { id: target.id },
        data: {
          subtotalCop: subtotal,
          discountCop: effectiveDiscount,
          tipCop: effectiveTip,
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
      // A fully voided order must not keep a discount or a voluntary tip.
      const discount = subtotal === 0 ? 0 : (orderRec?.discountCop ?? 0);
      const tip = subtotal === 0 ? 0 : (orderRec?.tipCop ?? 0);
      const { effectiveDiscount, effectiveTip, totalCop: newTotal } = this.computeTotals(
        subtotal,
        discount,
        tip,
      );

      if (newTotal < paidCop) {
        throw new ConflictException("No puedes anular un ítem que ya fue cubierto por pagos registrados");
      }

      const autoClose =
        (subtotal > 0 && newTotal === 0) || (paidCop > 0 && newTotal <= paidCop);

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
          discountCop: effectiveDiscount,
          tipCop: effectiveTip,
          totalCop: newTotal,
          ...(subtotal === 0 ? { discountReason: null } : {}),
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

  async updateTip(tenantId: string, orderId: string, dto: UpdateTipDto) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, tenantId } });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") throw new BadRequestException("La comanda no está abierta");
      if (order.subtotalCop === 0 && dto.tipCop > 0) {
        throw new BadRequestException("Agrega productos antes de incluir propina");
      }

      const { totalCop } = this.computeTotals(
        order.subtotalCop,
        order.discountCop,
        dto.tipCop,
      );
      if (totalCop < order.paidCop) {
        throw new ConflictException("La propina no puede reducir el total por debajo de lo ya pagado");
      }

      const autoClose = order.paidCop > 0 && totalCop <= order.paidCop;

      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          tipCop: dto.tipCop,
          totalCop,
          ...(autoClose ? { status: "PAID", closedAt: new Date() } : {}),
        },
      });

      if (autoClose && order.tableId) {
        await tx.table.update({
          where: { id: order.tableId },
          data: { status: "FREE" },
        });
      }

      return updated;
    });

    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId,
      tableId: updated.tableId,
      totalCop: updated.totalCop,
      paidCop: updated.paidCop,
      status: updated.status,
    });
    if (updated.tableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: updated.tableId,
        status: updated.status === "PAID" ? "FREE" : "OCCUPIED",
        orderId: updated.status === "PAID" ? null : orderId,
        totalCop: updated.status === "PAID" ? 0 : updated.totalCop,
      });
    }

    return updated;
  }

  async applyDiscount(
    tenantId: string,
    userId: string,
    orderId: string,
    dto: ApplyDiscountDto,
  ) {
    const owners = await this.prisma.user.findMany({
      where: { tenantId, role: "OWNER", isActive: true, pinHash: { not: null } },
    });
    let authorized: { id: string; name: string } | null = null;
    for (const owner of owners) {
      if (owner.pinHash && (await bcrypt.compare(dto.adminPin, owner.pinHash))) {
        authorized = { id: owner.id, name: owner.name };
        break;
      }
    }
    if (!authorized) throw new ForbiddenException("PIN de administrador inválido");

    const requester = await this.prisma.user.findUnique({ where: { id: userId } });

    const result = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({ where: { id: orderId, tenantId } });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") throw new BadRequestException("La comanda no está abierta");
      if (order.subtotalCop <= 0) {
        throw new BadRequestException("No se puede aplicar descuento a una comanda sin productos");
      }

      let discountCop: number;
      if (dto.type === "PERCENT") {
        if (dto.value > 100) {
          throw new BadRequestException("El porcentaje de descuento no puede superar 100%");
        }
        discountCop = Math.round((order.subtotalCop * dto.value) / 100);
      } else {
        if (dto.value > order.subtotalCop) {
          throw new BadRequestException("El descuento no puede superar el subtotal de la comanda");
        }
        discountCop = dto.value;
      }

      // A full courtesy does not charge a voluntary tip.
      const effectiveTip = discountCop === order.subtotalCop ? 0 : order.tipCop;
      const { totalCop: newTotal } = this.computeTotals(
        order.subtotalCop,
        discountCop,
        effectiveTip,
      );

      if (newTotal < order.paidCop) {
        throw new ConflictException("El descuento dejaría el total por debajo de lo ya pagado");
      }

      const autoClose =
        (newTotal === 0 && order.subtotalCop > 0) ||
        (order.paidCop > 0 && newTotal <= order.paidCop);

      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          discountCop,
          discountReason: discountCop === 0 ? null : dto.reason,
          tipCop: effectiveTip,
          totalCop: newTotal,
          ...(autoClose ? { status: "PAID", closedAt: new Date() } : {}),
        },
      });

      if (autoClose && order.tableId) {
        await tx.table.update({ where: { id: order.tableId }, data: { status: "FREE" } });
      }

      return { order, updated, discountCop, newTotal, autoClose };
    });

    await this.audit.log({
      tenantId,
      userId,
      action: "ORDER_DISCOUNT_APPLIED",
      entity: "Order",
      entityId: orderId,
      metadata: {
        orderNumber: result.order.orderNumber,
        discountCop: result.discountCop,
        reason: dto.reason,
        authorizedByName: authorized.name,
        requestedByName: requester?.name ?? "",
      },
    });

    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId,
      tableId: result.order.tableId,
      totalCop: result.updated.totalCop,
      paidCop: result.updated.paidCop,
      status: result.updated.status,
    });
    if (result.order.tableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: result.order.tableId,
        status: result.autoClose ? "FREE" : "OCCUPIED",
        orderId: result.autoClose ? null : orderId,
        totalCop: result.autoClose ? 0 : result.updated.totalCop,
      });
    }

    return result.updated;
  }

  async split(tenantId: string, orderId: string, dto: SplitOrderDto) {
    const result = await this.prisma.$transaction(async (tx) => {
      const source = await tx.order.findFirst({
        where: { id: orderId, tenantId },
        include: { table: true },
      });
      if (!source) throw new NotFoundException("Comanda no encontrada");
      if (source.status !== "OPEN") throw new BadRequestException("La comanda no está abierta");
      if (source.discountCop !== 0) {
        throw new ConflictException("Retira el descuento antes de dividir la comanda");
      }

      const items = await tx.orderItem.findMany({
        where: { tenantId, orderId, status: { not: "VOIDED" } },
      });

      // Accumulate quantities when the same item is sent twice.
      const requested = new Map<string, number>();
      for (const req of dto.items) {
        requested.set(req.orderItemId, (requested.get(req.orderItemId) ?? 0) + req.quantity);
      }

      for (const [itemId, qty] of requested.entries()) {
        const item = items.find((i) => i.id === itemId);
        if (!item) throw new BadRequestException("El ítem seleccionado no pertenece a la comanda");
        if (qty > item.quantity) {
          throw new BadRequestException("La cantidad a separar supera la cantidad del ítem");
        }
      }

      const remainingUnits = items.reduce(
        (sum, item) => sum + item.quantity - (requested.get(item.id) ?? 0),
        0,
      );
      if (remainingUnits <= 0) {
        throw new BadRequestException("No puedes separar todos los productos; cobra la comanda completa");
      }

      const orderCount = await tx.order.count({
        where: { tenantId, cashShiftId: source.cashShiftId },
      });

      const splitOrder = await tx.order.create({
        data: {
          tenantId,
          tableId: null,
          cashShiftId: source.cashShiftId,
          waiterId: source.waiterId,
          orderNumber: orderCount + 1,
          type: "QUICK_BAR",
          status: "OPEN",
          notes: "División de " + (source.table?.name ?? "Comanda #" + source.orderNumber),
        },
      });

      for (const item of items) {
        const qty = requested.get(item.id) ?? 0;
        if (qty <= 0) continue;

        if (qty === item.quantity) {
          await tx.orderItem.update({
            where: { id: item.id },
            data: { orderId: splitOrder.id },
          });
        } else {
          const remainingQty = item.quantity - qty;
          await tx.orderItem.update({
            where: { id: item.id },
            data: {
              quantity: remainingQty,
              totalPriceCop: item.unitPriceCop * remainingQty,
            },
          });
          // Same round/status; no stock movement and no KDS event on a split.
          await tx.orderItem.create({
            data: {
              tenantId,
              orderId: splitOrder.id,
              productId: item.productId,
              addedById: item.addedById,
              roundNumber: item.roundNumber,
              quantity: qty,
              unitPriceCop: item.unitPriceCop,
              totalPriceCop: item.unitPriceCop * qty,
              notes: item.notes,
              status: item.status,
              sentToKdsAt: item.sentToKdsAt,
              readyAt: item.readyAt,
            },
          });
        }
      }

      const sourceItems = await tx.orderItem.findMany({ where: { tenantId, orderId: source.id } });
      const sourceSubtotal = sourceItems
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const sourceTotals = this.computeTotals(sourceSubtotal, 0, source.tipCop);
      if (sourceTotals.totalCop < source.paidCop) {
        throw new ConflictException("La división dejaría la comanda original por debajo de lo ya pagado");
      }
      const sourceAutoClose =
        source.paidCop > 0 && sourceTotals.totalCop <= source.paidCop;

      await tx.order.update({
        where: { id: source.id },
        data: {
          subtotalCop: sourceSubtotal,
          discountCop: sourceTotals.effectiveDiscount,
          tipCop: sourceTotals.effectiveTip,
          totalCop: sourceTotals.totalCop,
          ...(sourceAutoClose ? { status: "PAID", closedAt: new Date() } : {}),
        },
      });

      if (sourceAutoClose && source.tableId) {
        await tx.table.update({
          where: { id: source.tableId },
          data: { status: "FREE" },
        });
      }

      const splitItems = await tx.orderItem.findMany({ where: { tenantId, orderId: splitOrder.id } });
      const splitSubtotal = splitItems
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const splitTotals = this.computeTotals(splitSubtotal, 0, 0);
      const updatedSplit = await tx.order.update({
        where: { id: splitOrder.id },
        data: { subtotalCop: splitSubtotal, totalCop: splitTotals.totalCop },
      });

      const updatedSource = await tx.order.findUnique({ where: { id: source.id } });

      return { source: updatedSource ?? source, splitOrder: updatedSplit, sourceAutoClose };
    });

    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId: result.source.id,
      tableId: result.source.tableId,
      totalCop: result.source.totalCop,
      paidCop: result.source.paidCop,
      status: result.source.status,
    });
    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId: result.splitOrder.id,
      tableId: null,
      totalCop: result.splitOrder.totalCop,
      paidCop: result.splitOrder.paidCop,
      status: result.splitOrder.status,
    });
    if (result.source.tableId) {
      this.realtime.emitToTenant(tenantId, "table:updated", {
        tableId: result.source.tableId,
        status: result.sourceAutoClose ? "FREE" : "OCCUPIED",
        orderId: result.sourceAutoClose ? null : result.source.id,
        totalCop: result.sourceAutoClose ? 0 : result.source.totalCop,
      });
    }

    return { sourceOrder: result.source, splitOrder: result.splitOrder };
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