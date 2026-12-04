import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../core/prisma/prisma.service";
import {
  lockBranchProductRow,
  lockOrderRow,
  lockOrdersOrdered,
  lockTableRow,
  lockTablesOrdered,
} from "../../core/prisma/tx-lock.util";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { AuditService } from "../../core/audit/audit.service";
import { PrintingService } from "../../core/printing/printing.service";
import { TelegramService } from "../../core/telegram/telegram.service";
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
  WaiveVipPenaltyDto,
  ApplyVipPenaltyDto,
  AssignPromoterDto,
} from "./orders.dto";
import * as bcrypt from "bcrypt";

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
    @Optional() private readonly printing?: PrintingService,
    @Optional() private readonly telegram?: TelegramService,
  ) {}

  private computeTotals(subtotalCop: number, discountCop: number, tipCop: number) {
    const effectiveDiscount = Math.min(discountCop, subtotalCop);
    const effectiveTip = subtotalCop === 0 ? 0 : tipCop;
    const totalCop = Math.max(0, subtotalCop - effectiveDiscount) + effectiveTip;
    return { effectiveDiscount, effectiveTip, totalCop };
  }

  private resolveProductUnitCostCop(product: {
    costCop?: number;
    isCombo?: boolean;
    isPortion?: boolean;
    portionsPerBottle?: number | null;
    parentProduct?: { costCop: number } | null;
    comboComponents?: { quantity: number; componentProduct: { costCop: number } }[];
  }): number {
    if (product.isCombo && product.comboComponents && product.comboComponents.length > 0) {
      const sum = product.comboComponents.reduce(
        (acc, c) => acc + c.componentProduct.costCop * c.quantity,
        0,
      );
      return sum > 0 ? sum : (product.costCop ?? 0);
    }
    if (
      product.isPortion &&
      product.parentProduct &&
      product.portionsPerBottle &&
      product.portionsPerBottle > 0
    ) {
      const unit = Math.round(product.parentProduct.costCop / product.portionsPerBottle);
      return unit > 0 ? unit : (product.costCop ?? 0);
    }
    return product.costCop ?? 0;
  }

  private async adjustBranchStock(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    productId: string,
    deltaUnits: number,
    fallbackStationId: string | null,
    defaults?: { stock: number; minStock: number; isActive: boolean },
  ): Promise<void> {
    if (deltaUnits === 0) return;
    await lockBranchProductRow(tx, branchId, productId);
    const bp = await tx.branchProduct.findUnique({
      where: { branchId_productId: { branchId, productId } },
    });
    if (bp) {
      await tx.branchProduct.update({
        where: { id: bp.id },
        data: { stock: bp.stock + deltaUnits },
      });
    } else if (defaults) {
      try {
        await tx.branchProduct.create({
          data: {
            tenantId,
            branchId,
            productId,
            stock: defaults.stock + deltaUnits,
            minStock: defaults.minStock,
            isActive: defaults.isActive,
            stationId: fallbackStationId,
          },
        });
      } catch (err) {
        if ((err as { code?: string })?.code !== "P2002") throw err;
        await lockBranchProductRow(tx, branchId, productId);
        const existing = await tx.branchProduct.findUnique({
          where: { branchId_productId: { branchId, productId } },
        });
        if (existing) {
          await tx.branchProduct.update({
            where: { id: existing.id },
            data: { stock: existing.stock + deltaUnits },
          });
        }
      }
    }
  }

  private async applyInventoryDeltaForSale(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    product: {
      id: string;
      stock: number;
      minStock: number;
      isActive: boolean;
      trackInventory: boolean;
      isCombo?: boolean;
      isPortion?: boolean;
      parentProductId?: string | null;
      portionsPerBottle?: number | null;
      parentProduct?: {
        id: string;
        stock: number;
        minStock: number;
        isActive: boolean;
        trackInventory: boolean;
      } | null;
      comboComponents?: {
        componentProductId: string;
        quantity: number;
        componentProduct: {
          id: string;
          stock: number;
          minStock: number;
          isActive: boolean;
          trackInventory: boolean;
        };
      }[];
    },
    qtySoldDelta: number, // positive deducts stock, negative restores stock on void
    fallbackStationId: string | null,
  ): Promise<void> {
    if (qtySoldDelta === 0) return;

    // 1. Combo / Cubeta -> deduct or restore each component product
    if (product.isCombo && product.comboComponents && product.comboComponents.length > 0) {
      for (const comp of product.comboComponents) {
        if (!comp.componentProduct.trackInventory) continue;
        await this.adjustBranchStock(
          tx,
          tenantId,
          branchId,
          comp.componentProductId,
          -comp.quantity * qtySoldDelta,
          fallbackStationId,
          {
            stock: comp.componentProduct.stock,
            minStock: comp.componentProduct.minStock,
            isActive: comp.componentProduct.isActive,
          },
        );
      }
      return;
    }

    // 2. Bottle Portion / Shot -> rollover openPortions & deduct/restore full bottles
    if (
      product.isPortion &&
      product.parentProductId &&
      product.portionsPerBottle &&
      product.portionsPerBottle > 0
    ) {
      const perBottle = product.portionsPerBottle;
      await lockBranchProductRow(tx, branchId, product.parentProductId);
      const parentBp = await tx.branchProduct.findUnique({
        where: { branchId_productId: { branchId, productId: product.parentProductId } },
      });

      const curOpen = parentBp?.openPortions ?? 0;
      const curStock = parentBp?.stock ?? product.parentProduct?.stock ?? 0;

      let nextOpen = curOpen;
      let bottleDelta = 0;

      if (qtySoldDelta > 0) {
        const totalOpen = curOpen + qtySoldDelta;
        bottleDelta = -Math.floor(totalOpen / perBottle);
        nextOpen = totalOpen % perBottle;
      } else {
        const totalOpen = curOpen + qtySoldDelta; // qtySoldDelta is negative
        if (totalOpen >= 0) {
          nextOpen = totalOpen;
          bottleDelta = 0;
        } else {
          const bottlesReturned = Math.ceil(Math.abs(totalOpen) / perBottle);
          bottleDelta = bottlesReturned;
          nextOpen = (totalOpen % perBottle + perBottle) % perBottle;
        }
      }

      if (parentBp) {
        await tx.branchProduct.update({
          where: { id: parentBp.id },
          data: {
            stock: curStock + bottleDelta,
            openPortions: nextOpen,
          },
        });
      } else if (product.parentProduct) {
        await tx.branchProduct.create({
          data: {
            tenantId,
            branchId,
            productId: product.parentProductId,
            stock: curStock + bottleDelta,
            openPortions: nextOpen,
            minStock: product.parentProduct.minStock,
            isActive: product.parentProduct.isActive,
            stationId: fallbackStationId,
          },
        });
      }
      return;
    }

    // 3. Standard single unit product
    if (product.trackInventory) {
      await this.adjustBranchStock(
        tx,
        tenantId,
        branchId,
        product.id,
        -qtySoldDelta,
        fallbackStationId,
        {
          stock: product.stock,
          minStock: product.minStock,
          isActive: product.isActive,
        },
      );
    }
  }

  private async verifyOwnerPin(
    tenantId: string,
    branchId: string,
    adminPin: string,
  ): Promise<{ id: string; name: string }> {
    const owners = await this.prisma.user.findMany({
      where: {
        tenantId,
        role: "OWNER",
        isActive: true,
        pinHash: { not: null },
        OR: [{ allBranches: true }, { branches: { some: { branchId } } }],
      },
    });
    for (const owner of owners) {
      if (owner.pinHash && (await bcrypt.compare(adminPin, owner.pinHash))) {
        return { id: owner.id, name: owner.name };
      }
    }
    throw new ForbiddenException("PIN de administrador inválido");
  }

  private emitOrderAndTable(
    tenantId: string,
    branchId: string,
    params: {
      orderId: string;
      tableId: string | null;
      totalCop: number;
      paidCop: number;
      status: string;
      tableStatus?: "FREE" | "OCCUPIED" | "PAYING";
    },
  ): void {
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId: params.orderId,
      tableId: params.tableId,
      totalCop: params.totalCop,
      paidCop: params.paidCop,
      status: params.status,
    });
    if (params.tableId) {
      const freed =
        params.tableStatus === "FREE" ||
        params.status === "PAID" ||
        params.status === "CANCELLED";
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: params.tableId,
        status: params.tableStatus ?? (freed ? "FREE" : "OCCUPIED"),
        orderId: freed ? null : params.orderId,
        totalCop: freed ? 0 : params.totalCop,
      });
    }
  }

  private async getActiveShift(tenantId: string, branchId: string) {
    const shift = await this.prisma.cashShift.findFirst({
      where: { tenantId, branchId, status: "OPEN" },
      orderBy: { openedAt: "asc" },
    });
    if (!shift) throw new BadRequestException("No hay turno abierto");
    return shift;
  }

  async findOpenOrders(tenantId: string, branchId: string) {
    const orders = await this.prisma.order.findMany({
      where: { tenantId, branchId, status: "OPEN" },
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

  async findOne(tenantId: string, branchId: string, id: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, tenantId, branchId },
      include: {
        table: true,
        waiter: true,
        promoter: { select: { id: true, name: true } },
        items: { include: { product: true, addedBy: true, station: true } },
        payments: true,
        coverRedemptions: {
          include: { coverTicket: { select: { code: true } } },
        },
      },
    });
    if (!order) throw new NotFoundException("Comanda no encontrada");
    return order;
  }

  async create(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateOrderDto,
  ) {
    if (dto.clientUuid) {
      const existing = await this.prisma.order.findFirst({
        where: { tenantId, branchId, clientUuid: dto.clientUuid },
      });
      if (existing) return existing;
    }

    const shift = await this.getActiveShift(tenantId, branchId);

    let order;
    try {
      order = await this.prisma.$transaction(async (tx) => {
        let table = null;
        if (dto.type === "TABLE") {
          if (!dto.tableId) throw new BadRequestException("tableId requerido");
          await lockTableRow(tx, dto.tableId);
          table = await tx.table.findFirst({
            where: { id: dto.tableId, tenantId, branchId },
          });
          if (!table) throw new NotFoundException("Mesa no encontrada");
          if (!table.isActive) throw new BadRequestException("La mesa está desactivada");
          if (table.status !== "FREE") throw new ConflictException("La mesa no está libre");
        }

      if (dto.promoterId) {
        const promo = await tx.promoter.findFirst({
          where: { id: dto.promoterId, tenantId, isActive: true },
          select: { id: true },
        });
        if (!promo) throw new BadRequestException("Promotor RRPP inválido");
      }

      const count = await tx.order.count({
        where: { tenantId, branchId, cashShiftId: shift.id },
      });
      const orderNumber = count + 1;

      const minConsumptionCop =
        table && table.isVip ? Math.max(0, table.minConsumptionCop ?? 0) : 0;
      const depositCop =
        table && table.isVip ? Math.max(0, table.depositCop ?? 0) : 0;

      const offlineCreatedAt =
        dto.offlineCreatedAt && !Number.isNaN(Date.parse(dto.offlineCreatedAt))
          ? new Date(dto.offlineCreatedAt)
          : undefined;

      const o = await tx.order.create({
        data: {
          tenantId,
          branchId,
          tableId: dto.type === "TABLE" ? dto.tableId : null,
          cashShiftId: shift.id,
          waiterId: userId,
          promoterId: dto.promoterId ?? null,
          orderNumber,
          type: dto.type,
          status: "OPEN",
          minConsumptionCop,
          paidCop: depositCop,
          notes: dto.notes,
          ...(dto.clientUuid ? { clientUuid: dto.clientUuid } : {}),
          ...(offlineCreatedAt ? { offlineCreatedAt } : {}),
        },
      });

      if (depositCop > 0) {
        await tx.payment.create({
          data: {
            tenantId,
            branchId,
            orderId: o.id,
            cashShiftId: shift.id,
            receivedById: userId,
            method: "OTHER",
            amountCop: depositCop,
            reference: "Abono Reserva Palco",
          },
        });
      }

        if (table) {
          await tx.table.update({
            where: { id: table.id },
            data: { status: "OCCUPIED" },
          });
        }
        return { order: o, table };
      });
    } catch (err) {
      if ((err as { code?: string })?.code === "P2002") {
        if (dto.clientUuid) {
          const existing = await this.prisma.order.findFirst({
            where: { tenantId, branchId, clientUuid: dto.clientUuid },
          });
          if (existing) return existing;
        }
        throw new ConflictException("La mesa ya tiene una comanda abierta");
      }
      throw err;
    }

    this.emitOrderAndTable(tenantId, branchId, {
      orderId: order.order.id,
      tableId: order.table?.id ?? order.order.tableId,
      totalCop: 0,
      paidCop: order.order.paidCop,
      status: "OPEN",
      tableStatus: order.table ? "OCCUPIED" : undefined,
    });
    return order.order;
  }

  async addItems(
    tenantId: string,
    branchId: string,
    userId: string,
    orderId: string,
    dto: AddOrderItemsDto,
    syncMeta?: { clientUuid?: string; offlineCreatedAt?: Date },
  ) {
    if (syncMeta?.clientUuid) {
      const alreadySynced = await this.prisma.orderItem.findFirst({
        where: {
          tenantId,
          branchId,
          orderId,
          clientUuid: syncMeta.clientUuid,
        },
        select: { id: true },
      });
      if (alreadySynced) {
        return this.prisma.order.findUnique({ where: { id: orderId } });
      }
    }

    await this.getActiveShift(tenantId, branchId);

    let nextRound = 1;
    const productNameMap = new Map<string, string>();
    const sendToKdsMap = new Map<string, boolean>();
    const stationNameMap = new Map<string, string>();

    const createdItems: {
      id: string;
      productId: string;
      stationId: string | null;
      quantity: number;
      unitPriceCop: number;
      totalPriceCop: number;
      notes?: string | null;
      roundNumber: number;
    }[] = [];

    const order = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      const current = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
      });
      if (!current) throw new NotFoundException("Comanda no encontrada");
      if (current.status !== "OPEN") {
        throw new BadRequestException("La comanda no está abierta");
      }

      const agg = await tx.orderItem.aggregate({
        where: { tenantId, orderId },
        _max: { roundNumber: true },
      });
      nextRound = (agg._max.roundNumber ?? 0) + 1;

      const [fetchedProducts, branchStations] = await Promise.all([
        tx.product.findMany({
          where: { tenantId, id: { in: dto.items.map((i) => i.productId) } },
          include: {
            branchProducts: { where: { branchId }, take: 1 },
            parentProduct: {
              select: {
                id: true,
                costCop: true,
                stock: true,
                minStock: true,
                isActive: true,
                trackInventory: true,
              },
            },
            comboComponents: {
              include: {
                componentProduct: {
                  select: {
                    id: true,
                    costCop: true,
                    stock: true,
                    minStock: true,
                    isActive: true,
                    trackInventory: true,
                  },
                },
              },
            },
          },
        }),
        tx.station.findMany({
          where: { tenantId, branchId, isActive: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        }),
      ]);

      const productMap = new Map(fetchedProducts.map((p) => [p.id, p]));
      const stationByKey = new Map(branchStations.map((s) => [s.key, s]));
      const stationById = new Map(branchStations.map((s) => [s.id, s]));
      for (const s of branchStations) stationNameMap.set(s.id, s.name);
      const fallbackStation = branchStations[0] ?? null;

      for (const input of dto.items) {
        const product = productMap.get(input.productId);
        const bp = product?.branchProducts[0];
        const effectiveActive = product
          ? product.isActive && (bp ? bp.isActive : true)
          : false;
        if (!product || !effectiveActive) {
          throw new BadRequestException("Producto inválido");
        }

        productNameMap.set(product.id, product.name);
        sendToKdsMap.set(product.id, product.sendToKds);

        const resolvedStation =
          (bp?.stationId ? stationById.get(bp.stationId) : undefined) ??
          stationByKey.get(product.stationKey) ??
          fallbackStation;

        const qty = input.quantity ?? 1;
        const unitPriceCop = bp?.priceCopOverride ?? product.priceCop;
        const unitCostCop = this.resolveProductUnitCostCop(product);
        const totalPriceCop = qty * unitPriceCop;
        const item = await tx.orderItem.create({
          data: {
            tenantId,
            branchId,
            orderId,
            productId: product.id,
            stationId: resolvedStation?.id ?? null,
            addedById: userId,
            roundNumber: nextRound,
            quantity: qty,
            unitPriceCop,
            unitCostCop,
            totalPriceCop,
            notes: input.notes,
            status: "PENDING",
            ...(syncMeta?.clientUuid ? { clientUuid: syncMeta.clientUuid } : {}),
            ...(syncMeta?.offlineCreatedAt
              ? { offlineCreatedAt: syncMeta.offlineCreatedAt }
              : {}),
          },
        });
        createdItems.push({
          id: item.id,
          productId: product.id,
          stationId: item.stationId,
          quantity: qty,
          unitPriceCop,
          totalPriceCop,
          notes: input.notes,
          roundNumber: nextRound,
        });

        await this.applyInventoryDeltaForSale(
          tx,
          tenantId,
          branchId,
          product,
          qty,
          resolvedStation?.id ?? null,
        );
      }

      const allItems = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const subtotal = allItems
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const { totalCop } = this.computeTotals(
        subtotal,
        current.discountCop,
        current.tipCop,
      );
      await tx.order.update({
        where: { id: orderId },
        data: { subtotalCop: subtotal, totalCop },
      });

      return current;
    });

    const updatedOrder = await this.prisma.order.findUnique({ where: { id: orderId } });

    const kdsItems = createdItems.filter((ci) => sendToKdsMap.get(ci.productId));
    if (kdsItems.length > 0) {
      const [table, waiter] = await Promise.all([
        order.tableId
          ? this.prisma.table.findUnique({ where: { id: order.tableId } })
          : Promise.resolve(null),
        this.prisma.user.findUnique({ where: { id: userId } }),
      ]);
      const tableName = table?.name ?? "Barra";
      const waiterName = waiter?.name ?? "";
      const sentAt = new Date().toISOString();

      const byStation = new Map<string, typeof kdsItems>();
      for (const ci of kdsItems) {
        const key = ci.stationId ?? "__default__";
        if (!byStation.has(key)) byStation.set(key, []);
        byStation.get(key)!.push(ci);
      }

      for (const [stationKey, stationItems] of byStation.entries()) {
        const stationId = stationKey === "__default__" ? null : stationKey;
        this.realtime.emitToBranch(
          tenantId,
          branchId,
          SOCKET_EVENTS.KDS_ROUND_CREATED,
          {
            orderId,
            orderNumber: order.orderNumber,
            tableName,
            waiterName,
            roundNumber: nextRound,
            stationId,
            stationName: stationId ? stationNameMap.get(stationId) ?? "Barra" : "Barra",
            items: stationItems.map((ci) => ({
              id: ci.id,
              productName: productNameMap.get(ci.productId) ?? "",
              quantity: ci.quantity,
              notes: ci.notes ?? null,
              status: "PENDING",
              roundNumber: nextRound,
            })),
            sentAt,
          },
        );
      }

      void this.printing?.enqueueStationTickets(tenantId, branchId, {
        orderId,
        orderNumber: order.orderNumber,
        tableName,
        waiterName,
        roundNumber: nextRound,
        items: kdsItems.map((ci) => ({
          stationId: ci.stationId,
          productName: productNameMap.get(ci.productId) ?? "",
          quantity: ci.quantity,
          notes: ci.notes ?? null,
        })),
      });
    }

    this.emitOrderAndTable(tenantId, branchId, {
      orderId,
      tableId: order.tableId,
      totalCop: updatedOrder?.totalCop ?? 0,
      paidCop: updatedOrder?.paidCop ?? 0,
      status: updatedOrder?.status ?? "OPEN",
      tableStatus: order.tableId ? "OCCUPIED" : undefined,
    });

    return { orderId, roundNumber: nextRound, items: createdItems };
  }

  async move(
    tenantId: string,
    branchId: string,
    orderId: string,
    dto: MoveTableDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
      });
      if (!order || order.status !== "OPEN") {
        throw new BadRequestException("Comanda no disponible");
      }
      const sourceTableId = order.tableId;
      if (sourceTableId && sourceTableId === dto.targetTableId) {
        throw new ConflictException("La comanda ya se encuentra en esta mesa");
      }

      await lockTablesOrdered(tx, [sourceTableId ?? "", dto.targetTableId]);
      const target = await tx.table.findFirst({
        where: { id: dto.targetTableId, tenantId, branchId },
      });
      if (!target) throw new NotFoundException("Mesa no encontrada");
      if (!target.isActive) throw new BadRequestException("La mesa está desactivada");
      if (target.status !== "FREE") {
        throw new ConflictException("Mesa destino no disponible");
      }

      await tx.order.update({ where: { id: orderId }, data: { tableId: target.id } });
      await tx.table.update({ where: { id: target.id }, data: { status: "OCCUPIED" } });
      if (sourceTableId) {
        await tx.table.update({
          where: { id: sourceTableId },
          data: { status: "FREE" },
        });
      }
      return { order, target, sourceTableId };
    });

    const { order, target, sourceTableId } = result;

    if (sourceTableId) {
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: sourceTableId,
        status: "FREE",
        orderId: null,
        totalCop: 0,
      });
    }
    this.emitOrderAndTable(tenantId, branchId, {
      orderId,
      tableId: target.id,
      totalCop: order.totalCop,
      paidCop: order.paidCop,
      status: order.status,
      tableStatus: "OCCUPIED",
    });
    return this.prisma.order.findUnique({ where: { id: orderId } });
  }

  async merge(
    tenantId: string,
    branchId: string,
    sourceOrderId: string,
    dto: MergeOrderDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrdersOrdered(tx, [sourceOrderId, dto.targetOrderId]);
      const source = await tx.order.findFirst({
        where: { id: sourceOrderId, tenantId, branchId },
      });
      const target = await tx.order.findFirst({
        where: { id: dto.targetOrderId, tenantId, branchId },
      });
      if (!source || source.status !== "OPEN") {
        throw new BadRequestException("Comanda origen no disponible");
      }
      if (!target || target.status !== "OPEN") {
        throw new BadRequestException("Comanda destino no disponible");
      }
      if (source.id === target.id) {
        throw new BadRequestException("No se puede fusionar la misma comanda");
      }

      await tx.orderItem.updateMany({
        where: { tenantId, orderId: source.id },
        data: { orderId: target.id },
      });
      await tx.payment.updateMany({
        where: { tenantId, orderId: source.id },
        data: { orderId: target.id },
      });
      if (typeof tx.coverRedemption?.updateMany === "function") {
        await tx.coverRedemption.updateMany({
          where: { tenantId, orderId: source.id },
          data: { orderId: target.id },
        });
      }
      if (typeof tx.voidLog?.updateMany === "function") {
        await tx.voidLog.updateMany({
          where: { tenantId, orderId: source.id },
          data: { orderId: target.id },
        });
      }

      const allItems = await tx.orderItem.findMany({
        where: { tenantId, orderId: target.id },
      });
      const subtotal = allItems
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const paid = await tx.payment.aggregate({
        where: { tenantId, orderId: target.id },
        _sum: { amountCop: true },
      });
      const combinedDiscount = source.discountCop + target.discountCop;
      const combinedTip = source.tipCop + target.tipCop;
      const { effectiveDiscount, effectiveTip, totalCop: newTotal } =
        this.computeTotals(subtotal, combinedDiscount, combinedTip);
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
      await tx.order.update({
        where: { id: source.id },
        data: { status: "CANCELLED", closedAt: new Date() },
      });
      if (source.tableId) {
        await tx.table.update({
          where: { id: source.tableId },
          data: { status: "FREE" },
        });
      }
      if (autoClose && target.tableId) {
        await tx.table.update({
          where: { id: target.tableId },
          data: { status: "FREE" },
        });
      }

      return { source, target, autoClose };
    });

    const { source, target, autoClose } = result;

    if (source.tableId) {
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: source.tableId,
        status: "FREE",
        orderId: null,
        totalCop: 0,
      });
    }
    const updatedTarget = await this.prisma.order.findUnique({ where: { id: target.id } });
    this.emitOrderAndTable(tenantId, branchId, {
      orderId: target.id,
      tableId: target.tableId,
      totalCop: updatedTarget?.totalCop ?? 0,
      paidCop: updatedTarget?.paidCop ?? 0,
      status: autoClose ? "PAID" : (updatedTarget?.status ?? "OPEN"),
      tableStatus: target.tableId ? (autoClose ? "FREE" : "OCCUPIED") : undefined,
    });
    return updatedTarget;
  }

  async voidItem(
    tenantId: string,
    branchId: string,
    userId: string,
    orderId: string,
    itemId: string,
    dto: VoidItemDto,
  ) {
    const authorized = await this.verifyOwnerPin(tenantId, branchId, dto.adminPin);
    const requester = await this.prisma.user.findUnique({ where: { id: userId } });

    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
      });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") {
        throw new BadRequestException("No se puede anular un ítem de una comanda cerrada");
      }
      const item = await tx.orderItem.findFirst({
        where: { id: itemId, tenantId, branchId, orderId },
        include: {
          product: {
            include: {
              parentProduct: {
                select: {
                  id: true,
                  stock: true,
                  minStock: true,
                  isActive: true,
                  trackInventory: true,
                },
              },
              comboComponents: {
                include: {
                  componentProduct: {
                    select: {
                      id: true,
                      stock: true,
                      minStock: true,
                      isActive: true,
                      trackInventory: true,
                    },
                  },
                },
              },
            },
          },
          addedBy: true,
        },
      });
      if (!item) throw new NotFoundException("Item no encontrado");
      if (item.status === "VOIDED") {
        throw new BadRequestException("El item ya fue anulado");
      }

      const allItems = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const subtotal = allItems
        .filter((i) => i.status !== "VOIDED" && i.id !== itemId)
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const orderRec = await tx.order.findUnique({ where: { id: orderId } });
      const paidCop = orderRec?.paidCop ?? 0;
      const discount = subtotal === 0 ? 0 : (orderRec?.discountCop ?? 0);
      const tip = subtotal === 0 ? 0 : (orderRec?.tipCop ?? 0);
      const { effectiveDiscount, effectiveTip, totalCop: newTotal } =
        this.computeTotals(subtotal, discount, tip);

      if (newTotal < paidCop) {
        throw new ConflictException(
          "No puedes anular un ítem que ya fue cubierto por pagos registrados",
        );
      }

      const autoClose =
        (subtotal > 0 && newTotal === 0) || (paidCop > 0 && newTotal <= paidCop);

      if (typeof tx.orderItem.updateMany === "function") {
        const voided = await tx.orderItem.updateMany({
          where: { id: itemId, tenantId, orderId, status: { not: "VOIDED" } },
          data: { status: "VOIDED" },
        });
        if (voided.count === 0) {
          throw new BadRequestException("El item ya fue anulado");
        }
      } else {
        await tx.orderItem.update({
          where: { id: itemId },
          data: { status: "VOIDED" },
        });
      }
      const voidLog = await tx.voidLog.create({
        data: {
          tenantId,
          branchId,
          orderId,
          orderItemId: itemId,
          requestedById: userId,
          authorizedById: authorized.id,
          quantity: item.quantity,
          amountCop: item.totalPriceCop,
          reason: dto.reason,
        },
      });

      const restoresStock =
        dto.reason === "Error de digitación" || dto.reason === "Cliente canceló";
      if (restoresStock) {
        if (item.product.isCombo || item.product.isPortion) {
          await this.applyInventoryDeltaForSale(
            tx,
            tenantId,
            branchId,
            item.product,
            -item.quantity,
            item.stationId,
          );
        } else if (item.product.trackInventory) {
          await lockBranchProductRow(tx, branchId, item.productId);
          const bp = await tx.branchProduct.findUnique({
            where: { branchId_productId: { branchId, productId: item.productId } },
          });
          if (bp) {
            await tx.branchProduct.update({
              where: { id: bp.id },
              data: { stock: { increment: item.quantity } },
            });
          }
        }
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
        await tx.table.update({
          where: { id: order.tableId },
          data: { status: "FREE" },
        });
      }

      return { item, order, voidLogId: voidLog.id, newTotal, paidCop, autoClose };
    });

    const { item, order, voidLogId, newTotal, paidCop, autoClose } = result;
    const table = order.tableId
      ? await this.prisma.table.findUnique({ where: { id: order.tableId } })
      : null;

    const voidPayload = {
      voidLogId,
      branchId,
      tableName: table?.name ?? "Barra",
      productName: item.product.name,
      amountCop: item.totalPriceCop,
      reason: dto.reason,
      requestedByName: requester?.name ?? "",
      authorizedByName: authorized.name,
      createdAt: new Date().toISOString(),
    };

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.VOID_CREATED, voidPayload);
    this.realtime.emitToHq(tenantId, SOCKET_EVENTS.HQ_ALERT, {
      type: "VOID_CREATED",
      ...voidPayload,
    });
    this.telegram?.notifyItemVoided(tenantId, branchId, {
      orderNumber: order.orderNumber,
      tableName: table?.name ?? "Barra",
      productName: item.product.name,
      quantity: item.quantity,
      amountCop: item.totalPriceCop,
      reason: dto.reason,
      authorizedByName: authorized.name,
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId,
      tableId: order.tableId,
      totalCop: newTotal,
      paidCop,
      status: autoClose ? "PAID" : order.status,
      tableStatus: order.tableId ? (autoClose ? "FREE" : "OCCUPIED") : undefined,
    });

    return { success: true };
  }

  async updateTip(
    tenantId: string,
    branchId: string,
    orderId: string,
    dto: UpdateTipDto,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
      });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") {
        throw new BadRequestException("La comanda no está abierta");
      }
      if (order.subtotalCop === 0 && dto.tipCop > 0) {
        throw new BadRequestException("Agrega productos antes de incluir propina");
      }

      const { totalCop } = this.computeTotals(
        order.subtotalCop,
        order.discountCop,
        dto.tipCop,
      );
      if (totalCop < order.paidCop) {
        throw new ConflictException(
          "La propina no puede reducir el total por debajo de lo ya pagado",
        );
      }

      const autoClose = order.paidCop > 0 && totalCop <= order.paidCop;

      const updatedOrder = await tx.order.update({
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

      return updatedOrder;
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId,
      tableId: updated.tableId,
      totalCop: updated.totalCop,
      paidCop: updated.paidCop,
      status: updated.status,
      tableStatus: updated.tableId
        ? updated.status === "PAID"
          ? "FREE"
          : "OCCUPIED"
        : undefined,
    });

    return updated;
  }

  async applyDiscount(
    tenantId: string,
    branchId: string,
    userId: string,
    orderId: string,
    dto: ApplyDiscountDto,
  ) {
    const authorized = await this.verifyOwnerPin(tenantId, branchId, dto.adminPin);
    const requester = await this.prisma.user.findUnique({ where: { id: userId } });

    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
      });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") {
        throw new BadRequestException("La comanda no está abierta");
      }
      if (order.subtotalCop <= 0) {
        throw new BadRequestException(
          "No se puede aplicar descuento a una comanda sin productos",
        );
      }

      let discountCop: number;
      if (dto.type === "PERCENT") {
        if (dto.value > 100) {
          throw new BadRequestException(
            "El porcentaje de descuento no puede superar 100%",
          );
        }
        discountCop = Math.round((order.subtotalCop * dto.value) / 100);
      } else {
        if (dto.value > order.subtotalCop) {
          throw new BadRequestException(
            "El descuento no puede superar el subtotal de la comanda",
          );
        }
        discountCop = dto.value;
      }

      const effectiveTip = discountCop === order.subtotalCop ? 0 : order.tipCop;
      const { totalCop: newTotal } = this.computeTotals(
        order.subtotalCop,
        discountCop,
        effectiveTip,
      );

      if (newTotal < order.paidCop) {
        throw new ConflictException(
          "El descuento dejaría el total por debajo de lo ya pagado",
        );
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
        await tx.table.update({
          where: { id: order.tableId },
          data: { status: "FREE" },
        });
      }

      return { order, updated, discountCop, newTotal, autoClose };
    });

    await this.audit.log({
      tenantId,
      branchId,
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

    const discountTable = result.order.tableId
      ? await this.prisma.table.findUnique({ where: { id: result.order.tableId } })
      : null;
    this.telegram?.notifyDiscountApplied(tenantId, branchId, {
      orderNumber: result.order.orderNumber,
      tableName: discountTable?.name ?? "Barra",
      waiterName: requester?.name ?? "",
      authorizedByName: authorized.name,
      discountCop: result.discountCop,
      subtotalCop: result.order.subtotalCop,
      reason: dto.reason,
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId,
      tableId: result.order.tableId,
      totalCop: result.updated.totalCop,
      paidCop: result.updated.paidCop,
      status: result.updated.status,
      tableStatus: result.order.tableId
        ? result.autoClose
          ? "FREE"
          : "OCCUPIED"
        : undefined,
    });

    return result.updated;
  }

  async split(
    tenantId: string,
    branchId: string,
    orderId: string,
    dto: SplitOrderDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      const source = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
        include: { table: true },
      });
      if (!source) throw new NotFoundException("Comanda no encontrada");
      if (source.status !== "OPEN") {
        throw new BadRequestException("La comanda no está abierta");
      }
      if (source.discountCop !== 0) {
        throw new ConflictException(
          "Retira el descuento antes de dividir la comanda",
        );
      }

      const items = await tx.orderItem.findMany({
        where: { tenantId, orderId, status: { not: "VOIDED" } },
      });

      const requested = new Map<string, number>();
      for (const req of dto.items) {
        requested.set(
          req.orderItemId,
          (requested.get(req.orderItemId) ?? 0) + req.quantity,
        );
      }

      for (const [itemId, qty] of requested.entries()) {
        const item = items.find((i) => i.id === itemId);
        if (!item) {
          throw new BadRequestException(
            "El ítem seleccionado no pertenece a la comanda",
          );
        }
        if (qty > item.quantity) {
          throw new BadRequestException(
            "La cantidad a separar supera la cantidad del ítem",
          );
        }
      }

      const remainingUnits = items.reduce(
        (sum, item) => sum + item.quantity - (requested.get(item.id) ?? 0),
        0,
      );
      if (remainingUnits <= 0) {
        throw new BadRequestException(
          "No puedes separar todos los productos; cobra la comanda completa",
        );
      }

      const orderCount = await tx.order.count({
        where: { tenantId, branchId, cashShiftId: source.cashShiftId },
      });

      const splitOrder = await tx.order.create({
        data: {
          tenantId,
          branchId,
          tableId: null,
          cashShiftId: source.cashShiftId,
          waiterId: source.waiterId,
          orderNumber: orderCount + 1,
          type: "QUICK_BAR",
          status: "OPEN",
          notes:
            "División de " + (source.table?.name ?? "Comanda #" + source.orderNumber),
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
          await tx.orderItem.create({
            data: {
              tenantId,
              branchId,
              orderId: splitOrder.id,
              productId: item.productId,
              stationId: item.stationId,
              addedById: item.addedById,
              roundNumber: item.roundNumber,
              quantity: qty,
              unitPriceCop: item.unitPriceCop,
              unitCostCop: item.unitCostCop,
              totalPriceCop: item.unitPriceCop * qty,
              notes: item.notes,
              status: item.status,
              sentToKdsAt: item.sentToKdsAt,
              readyAt: item.readyAt,
            },
          });
        }
      }

      const sourceItems = await tx.orderItem.findMany({
        where: { tenantId, orderId: source.id },
      });
      const sourceSubtotal = sourceItems
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const sourceTotals = this.computeTotals(sourceSubtotal, 0, source.tipCop);
      if (sourceTotals.totalCop < source.paidCop) {
        throw new ConflictException(
          "La división dejaría la comanda original por debajo de lo ya pagado",
        );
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

      const splitItems = await tx.orderItem.findMany({
        where: { tenantId, orderId: splitOrder.id },
      });
      const splitSubtotal = splitItems
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const splitTotals = this.computeTotals(splitSubtotal, 0, 0);
      const updatedSplit = await tx.order.update({
        where: { id: splitOrder.id },
        data: { subtotalCop: splitSubtotal, totalCop: splitTotals.totalCop },
      });

      const updatedSource = await tx.order.findUnique({ where: { id: source.id } });

      return {
        source: updatedSource ?? source,
        splitOrder: updatedSplit,
        sourceAutoClose,
      };
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId: result.source.id,
      tableId: result.source.tableId,
      totalCop: result.source.totalCop,
      paidCop: result.source.paidCop,
      status: result.source.status,
      tableStatus: result.source.tableId
        ? result.sourceAutoClose
          ? "FREE"
          : "OCCUPIED"
        : undefined,
    });
    this.emitOrderAndTable(tenantId, branchId, {
      orderId: result.splitOrder.id,
      tableId: null,
      totalCop: result.splitOrder.totalCop,
      paidCop: result.splitOrder.paidCop,
      status: result.splitOrder.status,
    });

    return { sourceOrder: result.source, splitOrder: result.splitOrder };
  }

  async cancel(tenantId: string, branchId: string, orderId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
      });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") {
        throw new BadRequestException("La comanda no está abierta");
      }

      const items = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const hasActive = items.some((i) => i.status !== "VOIDED");
      if (hasActive || order.paidCop !== 0) {
        throw new ConflictException(
          "No se puede liberar una comanda con productos activos o abonos. Anula o cobra primero.",
        );
      }

      await tx.order.update({
        where: { id: orderId },
        data: { status: "CANCELLED", closedAt: new Date() },
      });
      if (order.tableId) {
        await tx.table.update({
          where: { id: order.tableId },
          data: { status: "FREE" },
        });
      }
      return order;
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId,
      tableId: result.tableId,
      totalCop: 0,
      paidCop: 0,
      status: "CANCELLED",
      tableStatus: result.tableId ? "FREE" : undefined,
    });
    return { success: true };
  }

  async applyVipPenalty(
    tenantId: string,
    branchId: string,
    userId: string,
    orderId: string,
    dto: ApplyVipPenaltyDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
      });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN") {
        throw new BadRequestException("La comanda no está abierta");
      }

      const currentConsumption = Math.max(0, order.subtotalCop - order.discountCop);
      const shortfall = Math.max(0, order.minConsumptionCop - currentConsumption);
      const penaltyCop =
        dto.penaltyCop !== undefined && dto.penaltyCop > 0
          ? dto.penaltyCop
          : shortfall;

      if (penaltyCop <= 0) {
        throw new BadRequestException("La meta de consumo mínimo ya fue alcanzada");
      }

      let category = await tx.category.findUnique({
        where: { tenantId_name: { tenantId, name: "Cargos VIP" } },
      });
      if (!category) {
        category = await tx.category.create({
          data: { tenantId, name: "Cargos VIP", sortOrder: 999, isActive: false },
        });
      }

      let penaltyProduct = await tx.product.findFirst({
        where: {
          tenantId,
          categoryId: category.id,
          name: "Consumo Mínimo No Alcanzado",
        },
      });
      if (!penaltyProduct) {
        penaltyProduct = await tx.product.create({
          data: {
            tenantId,
            categoryId: category.id,
            name: "Consumo Mínimo No Alcanzado",
            priceCop: 0,
            costCop: 0,
            trackInventory: false,
            sendToKds: false,
            isActive: false,
          },
        });
      }

      await tx.orderItem.create({
        data: {
          tenantId,
          branchId,
          orderId,
          productId: penaltyProduct.id,
          addedById: userId,
          roundNumber: 1,
          quantity: 1,
          unitPriceCop: penaltyCop,
          unitCostCop: 0,
          totalPriceCop: penaltyCop,
          notes: "Ajuste por consumo mínimo pactado",
          status: "DELIVERED",
        },
      });

      const allItems = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const subtotalCop = allItems
        .filter((i) => i.status !== "VOIDED")
        .reduce((s, i) => s + i.totalPriceCop, 0);
      const { totalCop } = this.computeTotals(subtotalCop, order.discountCop, order.tipCop);

      const updated = await tx.order.update({
        where: { id: orderId },
        data: { subtotalCop, totalCop },
      });

      return { updated, penaltyCop };
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "VIP_PENALTY_APPLIED",
      entity: "Order",
      entityId: orderId,
      metadata: {
        orderNumber: result.updated.orderNumber,
        penaltyCop: result.penaltyCop,
      },
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId: result.updated.id,
      tableId: result.updated.tableId,
      totalCop: result.updated.totalCop,
      paidCop: result.updated.paidCop,
      status: result.updated.status,
    });

    return result.updated;
  }

  async waiveVipPenalty(
    tenantId: string,
    branchId: string,
    userId: string,
    orderId: string,
    dto: WaiveVipPenaltyDto,
  ) {
    const authorized = await this.verifyOwnerPin(tenantId, branchId, dto.adminPin);
    const { order, previousMin, adjustedMin, updated } = await this.prisma.$transaction(
      async (tx) => {
        await lockOrderRow(tx, orderId);
        const cur = await tx.order.findFirst({
          where: { id: orderId, tenantId, branchId },
        });
        if (!cur) throw new NotFoundException("Comanda no encontrada");
        if (cur.status !== "OPEN") {
          throw new BadRequestException("La comanda no está abierta");
        }

        const prev = cur.minConsumptionCop;
        const adj = Math.max(0, cur.subtotalCop - cur.discountCop);

        const saved = await tx.order.update({
          where: { id: cur.id },
          data: { minConsumptionCop: adj },
        });
        return { order: cur, previousMin: prev, adjustedMin: adj, updated: saved };
      },
    );

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "VIP_PENALTY_WAIVED",
      entity: "Order",
      entityId: order.id,
      metadata: {
        orderNumber: order.orderNumber,
        previousMinConsumptionCop: previousMin,
        adjustedMinConsumptionCop: adjustedMin,
        reason: dto.reason,
        authorizedByName: authorized.name,
      },
    });

    const vipTable = order.tableId
      ? await this.prisma.table.findUnique({ where: { id: order.tableId } })
      : null;
    this.telegram?.notifyVipWaived(tenantId, branchId, {
      orderNumber: order.orderNumber,
      tableName: vipTable?.name ?? "Palco VIP",
      previousMin,
      adjustedMin,
      reason: dto.reason,
      authorizedByName: authorized.name,
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId: updated.id,
      tableId: updated.tableId,
      totalCop: updated.totalCop,
      paidCop: updated.paidCop,
      status: updated.status,
    });

    return updated;
  }

  async assignPromoter(
    tenantId: string,
    branchId: string,
    orderId: string,
    dto: AssignPromoterDto,
    userId?: string,
    role?: string,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockOrderRow(tx, orderId);
      const order = await tx.order.findFirst({
        where: { id: orderId, tenantId, branchId },
      });
      if (!order) throw new NotFoundException("Comanda no encontrada");
      if (order.status !== "OPEN" && role !== "OWNER") {
        throw new ForbiddenException(
          "Solo el Dueño puede reasignar el promotor de una comanda cerrada",
        );
      }

      if (dto.promoterId) {
        const promoter = await tx.promoter.findFirst({
          where: {
            id: dto.promoterId,
            tenantId,
            isActive: true,
            OR: [{ branchId: null }, { branchId }],
          },
          select: { id: true },
        });
        if (!promoter) throw new BadRequestException("Promotor RRPP inválido");
      }

      return tx.order.update({
        where: { id: order.id },
        data: { promoterId: dto.promoterId },
        include: { promoter: { select: { id: true, name: true } } },
      });
    });

    if (userId) {
      await this.audit.log({
        tenantId,
        branchId,
        userId,
        action: "ORDER_PROMOTER_ASSIGNED",
        entity: "Order",
        entityId: updated.id,
        metadata: {
          orderNumber: updated.orderNumber,
          promoterId: updated.promoterId,
          promoterName: updated.promoter?.name ?? null,
        },
      });
    }

    this.emitOrderAndTable(tenantId, branchId, {
      orderId: updated.id,
      tableId: updated.tableId,
      totalCop: updated.totalCop,
      paidCop: updated.paidCop,
      status: updated.status,
    });

    return updated;
  }
}
