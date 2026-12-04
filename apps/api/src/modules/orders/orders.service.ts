import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../core/prisma/prisma.service";
import {
  lockOrderRow,
  lockOrdersOrdered,
  lockStationStockRow,
  lockTableRow,
  lockTablesOrdered,
} from "../../core/prisma/tx-lock.util";
import {
  resolveEffectivePriceCop,
  type EvaluablePriceRule,
} from "../../core/utils/price-rule.util";
import {
  PRODUCT_INVENTORY_INCLUDE,
  applyInventoryDeltaForSale,
  resolveProductUnitCostCop,
} from "./orders-inventory.helper";
import {
  computeOrderTotals,
  lockAndLoadOpenOrder,
  releaseTableOrGroupIfIdle,
  sumActiveOrderItemsCop,
} from "./orders-totals.helper";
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
      freedTableIds?: string[];
    },
  ): void {
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.ORDER_UPDATED, {
      orderId: params.orderId,
      tableId: params.tableId,
      totalCop: params.totalCop,
      paidCop: params.paidCop,
      status: params.status,
    });
    if (params.freedTableIds && params.freedTableIds.length > 0) {
      for (const tid of params.freedTableIds) {
        this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
          tableId: tid,
          status: "FREE",
          orderId: null,
          totalCop: 0,
        });
      }
      return;
    }
    if (params.tableId) {
      const freed =
        params.tableStatus === "FREE" ||
        ((params.status === "PAID" || params.status === "CANCELLED") &&
          params.tableStatus !== "OCCUPIED");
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
      tableGroupId: o.tableGroupId,
      tabName: o.tabName,
      isSubTab: o.isSubTab,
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
        tableGroup: {
          include: {
            tables: {
              select: { id: true, name: true, number: true, isVip: true },
              orderBy: { number: "asc" },
            },
          },
        },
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

    const siblingScope = order.tableGroupId
      ? { tableGroupId: order.tableGroupId }
      : order.tableId
        ? { tableId: order.tableId }
        : null;

    const siblingTabs = siblingScope
      ? await this.prisma.order.findMany({
          where: { tenantId, branchId, status: "OPEN", ...siblingScope },
          select: {
            id: true,
            orderNumber: true,
            tabName: true,
            isSubTab: true,
            totalCop: true,
            paidCop: true,
          },
          orderBy: [{ isSubTab: "asc" }, { openedAt: "asc" }],
        })
      : [];

    return { ...order, siblingTabs };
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
        let effectiveSubTab = false;
        if (dto.type === "TABLE") {
          if (!dto.tableId) throw new BadRequestException("tableId requerido");
          await lockTableRow(tx, dto.tableId);
          table = await tx.table.findFirst({
            where: { id: dto.tableId, tenantId, branchId },
          });
          if (!table) throw new NotFoundException("Mesa no encontrada");
          if (!table.isActive) throw new BadRequestException("La mesa está desactivada");
          if (table.status !== "FREE" && !dto.isSubTab) {
            throw new ConflictException("La mesa no está libre");
          }
          effectiveSubTab = Boolean(dto.isSubTab && table.status !== "FREE");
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

        const activeEvent =
          typeof (tx as unknown as { venueEvent?: { findFirst: unknown } }).venueEvent
            ?.findFirst === "function"
            ? await tx.venueEvent.findFirst({
                where: { tenantId, branchId, status: "ACTIVE" },
                select: {
                  id: true,
                  vipMinConsumptionOverrideCop: true,
                  vipDepositOverrideCop: true,
                },
              })
            : null;

        // EN: Personal sub-tabs inherit the physical table/group without re-charging VIP minimums or deposits.
        // ES: Las sub-cuentas personales comparten la mesa/grupo sin duplicar el consumo mínimo ni el abono VIP.
        const minConsumptionCop =
          !effectiveSubTab && table && table.isVip
            ? Math.max(
                0,
                activeEvent?.vipMinConsumptionOverrideCop ?? table.minConsumptionCop ?? 0,
              )
            : 0;
        const depositCop =
          !effectiveSubTab && table && table.isVip
            ? Math.max(0, activeEvent?.vipDepositOverrideCop ?? table.depositCop ?? 0)
            : 0;

        const offlineCreatedAt =
          dto.offlineCreatedAt && !Number.isNaN(Date.parse(dto.offlineCreatedAt))
            ? new Date(dto.offlineCreatedAt)
            : undefined;

        const o = await tx.order.create({
          data: {
            tenantId,
            branchId,
            tableId: dto.type === "TABLE" ? dto.tableId : null,
            tableGroupId: table?.tableGroupId ?? null,
            cashShiftId: shift.id,
            waiterId: userId,
            promoterId: dto.promoterId ?? null,
            ...(activeEvent ? { eventId: activeEvent.id } : {}),
            orderNumber,
            type: dto.type,
            status: "OPEN",
            isSubTab: effectiveSubTab,
            tabName: effectiveSubTab ? (dto.tabName?.trim() || "Personal") : dto.tabName?.trim() || null,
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

        if (table && table.status === "FREE") {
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
      const current = await lockAndLoadOpenOrder(tx, tenantId, branchId, orderId);

      const agg = await tx.orderItem.aggregate({
        where: { tenantId, orderId },
        _max: { roundNumber: true },
      });
      nextRound = (agg._max.roundNumber ?? 0) + 1;

      const [fetchedProducts, branchStations, activeRules] = await Promise.all([
        tx.product.findMany({
          where: { tenantId, id: { in: dto.items.map((i) => i.productId) } },
          include: {
            ...PRODUCT_INVENTORY_INCLUDE,
            branchProducts: { where: { branchId }, take: 1 },
          },
        }),
        tx.station.findMany({
          where: { tenantId, branchId, isActive: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        }),
        typeof (tx as unknown as { priceRule?: { findMany: unknown } }).priceRule
          ?.findMany === "function"
          ? tx.priceRule.findMany({
              where: {
                tenantId,
                isActive: true,
                OR: [{ branchId: null }, { branchId }],
              },
            })
          : Promise.resolve([] as EvaluablePriceRule[]),
      ]);
      const ruleNow = new Date();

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
        const baseUnitPriceCop = bp?.priceCopOverride ?? product.priceCop;
        const unitPriceCop = resolveEffectivePriceCop(
          baseUnitPriceCop,
          { id: product.id, categoryId: product.categoryId },
          activeRules,
          ruleNow,
        ).priceCop;
        const unitCostCop = resolveProductUnitCostCop(product);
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

        let remainingWarehouseQty = qty;
        if (
          !product.isCombo &&
          !product.isPortion &&
          product.trackInventory &&
          resolvedStation?.id &&
          typeof (tx as unknown as { stationStock?: { findUnique: unknown } })
            .stationStock?.findUnique === "function"
        ) {
          // EN: Bar-first inventory deduction: consume transferred stock at the assigned bar station
          //     before drawing any remainder from central BranchProduct warehouse stock.
          // ES: Descuento prioritario por barra: descuenta primero el stock trasladado a esa barra
          //     y solo toma el remanente de bodega central (BranchProduct) si hace falta.
          await lockStationStockRow(tx, resolvedStation.id, product.id);
          const barStock = await tx.stationStock.findUnique({
            where: {
              stationId_productId: {
                stationId: resolvedStation.id,
                productId: product.id,
              },
            },
          });
          if (barStock && barStock.stock > 0) {
            const fromBar = Math.min(barStock.stock, qty);
            await tx.stationStock.update({
              where: { id: barStock.id },
              data: { stock: { decrement: fromBar } },
            });
            remainingWarehouseQty = qty - fromBar;
          }
        }

        if (remainingWarehouseQty > 0) {
          await applyInventoryDeltaForSale(
            tx,
            tenantId,
            branchId,
            product,
            remainingWarehouseQty,
            resolvedStation?.id ?? null,
          );
        }
      }

      const allItems = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const subtotal = sumActiveOrderItemsCop(allItems);
      const { totalCop } = computeOrderTotals(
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

  async repeatLastRound(
    tenantId: string,
    branchId: string,
    userId: string,
    orderId: string,
  ) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, tenantId, branchId, status: "OPEN" },
      include: {
        items: {
          where: { status: { not: "VOIDED" } },
          include: { product: { select: { name: true, isActive: true } } },
        },
      },
    });
    if (!order) throw new BadRequestException("La comanda no está disponible");

    const eligible = order.items.filter(
      (i) => i.product.name !== "Consumo Mínimo No Alcanzado" && i.product.isActive,
    );
    if (eligible.length === 0) {
      throw new BadRequestException("No hay rondas previas disponibles para repetir");
    }

    const lastRound = eligible.reduce((max, i) => Math.max(max, i.roundNumber), 0);
    const items = eligible
      .filter((i) => i.roundNumber === lastRound)
      .map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        ...(i.notes ? { notes: i.notes } : {}),
      }));

    return this.addItems(tenantId, branchId, userId, orderId, { items });
  }

  async move(
    tenantId: string,
    branchId: string,
    orderId: string,
    dto: MoveTableDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const order = await lockAndLoadOpenOrder(
        tx,
        tenantId,
        branchId,
        orderId,
        "Comanda no disponible",
      );
      const sourceTableId = order.tableId;
      if (order.tableGroupId) {
        throw new ConflictException(
          "Separa primero la mesa del grupo físico antes de mover la cuenta",
        );
      }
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

      await tx.order.update({
        where: { id: orderId },
        data: { tableId: target.id, isSubTab: false },
      });
      await tx.table.update({ where: { id: target.id }, data: { status: "OCCUPIED" } });
      const freedSourceIds = sourceTableId
        ? await releaseTableOrGroupIfIdle(tx, tenantId, order, true)
        : [];
      return { order, target, freedSourceIds };
    });

    const { order, target, freedSourceIds } = result;

    for (const sid of freedSourceIds) {
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: sid,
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
      const subtotal = sumActiveOrderItemsCop(allItems);
      const paid = await tx.payment.aggregate({
        where: { tenantId, orderId: target.id },
        _sum: { amountCop: true },
      });
      const combinedDiscount = source.discountCop + target.discountCop;
      const combinedTip = source.tipCop + target.tipCop;
      const { effectiveDiscount, effectiveTip, totalCop: newTotal } =
        computeOrderTotals(subtotal, combinedDiscount, combinedTip);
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
      const freedSourceIds = await releaseTableOrGroupIfIdle(tx, tenantId, source, true);
      const freedTargetIds = await releaseTableOrGroupIfIdle(tx, tenantId, target, autoClose);

      return { source, target, autoClose, freedSourceIds, freedTargetIds };
    });

    const { source, target, autoClose, freedSourceIds, freedTargetIds } = result;

    for (const tid of freedSourceIds) {
      this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_UPDATED, {
        tableId: tid,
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
      tableStatus: target.tableId
        ? freedTargetIds.length > 0
          ? "FREE"
          : "OCCUPIED"
        : undefined,
      freedTableIds: freedTargetIds,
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
      const order = await lockAndLoadOpenOrder(
        tx,
        tenantId,
        branchId,
        orderId,
        "No se puede anular un ítem de una comanda cerrada",
      );
      const item = await tx.orderItem.findFirst({
        where: { id: itemId, tenantId, branchId, orderId },
        include: {
          product: {
            include: PRODUCT_INVENTORY_INCLUDE,
          },
          addedBy: true,
        },
      });
      if (!item) throw new NotFoundException("Item no encontrado");
      if (item.status === "VOIDED") {
        throw new BadRequestException("El item ya fue anulado");
      }

      const allItems = await tx.orderItem.findMany({ where: { tenantId, orderId } });
      const subtotal = sumActiveOrderItemsCop(allItems.filter((i) => i.id !== itemId));
      const paidCop = order.paidCop ?? 0;
      const discount = subtotal === 0 ? 0 : (order.discountCop ?? 0);
      const tip = subtotal === 0 ? 0 : (order.tipCop ?? 0);
      const { effectiveDiscount, effectiveTip, totalCop: newTotal } =
        computeOrderTotals(subtotal, discount, tip);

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

      // EN: Only unserved/mistyped orders restore branch inventory; spoilage or breakage voids do not.
      // ES: Solo devolvemos inventario por error de digitación o cancelación previa; merma o daño no reingresa stock.
      const restoresStock =
        dto.reason === "Error de digitación" || dto.reason === "Cliente canceló";
      if (restoresStock) {
        await applyInventoryDeltaForSale(
          tx,
          tenantId,
          branchId,
          { ...item.product, stock: undefined },
          -item.quantity,
          item.stationId,
        );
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

      const freedTableIds = await releaseTableOrGroupIfIdle(tx, tenantId, order, autoClose);

      return { item, order, voidLogId: voidLog.id, newTotal, paidCop, autoClose, freedTableIds };
    });

    const { item, order, voidLogId, newTotal, paidCop, autoClose, freedTableIds } = result;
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
      tableStatus: order.tableId
        ? freedTableIds.length > 0
          ? "FREE"
          : "OCCUPIED"
        : undefined,
      freedTableIds,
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
      const order = await lockAndLoadOpenOrder(tx, tenantId, branchId, orderId);
      if (order.subtotalCop === 0 && dto.tipCop > 0) {
        throw new BadRequestException("Agrega productos antes de incluir propina");
      }

      const { totalCop } = computeOrderTotals(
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

      const freedTableIds = await releaseTableOrGroupIfIdle(tx, tenantId, order, autoClose);

      return { updatedOrder, freedTableIds };
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId,
      tableId: updated.updatedOrder.tableId,
      totalCop: updated.updatedOrder.totalCop,
      paidCop: updated.updatedOrder.paidCop,
      status: updated.updatedOrder.status,
      tableStatus: updated.updatedOrder.tableId
        ? updated.freedTableIds.length > 0
          ? "FREE"
          : "OCCUPIED"
        : undefined,
      freedTableIds: updated.freedTableIds,
    });

    return updated.updatedOrder;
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
      const order = await lockAndLoadOpenOrder(tx, tenantId, branchId, orderId);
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
      const { totalCop: newTotal } = computeOrderTotals(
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

      const freedTableIds = await releaseTableOrGroupIfIdle(tx, tenantId, order, autoClose);

      return { order, updated, discountCop, newTotal, autoClose, freedTableIds };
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
        ? result.freedTableIds.length > 0
          ? "FREE"
          : "OCCUPIED"
        : undefined,
      freedTableIds: result.freedTableIds,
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
      for (const req of dto.items ?? []) {
        requested.set(
          req.orderItemId,
          (requested.get(req.orderItemId) ?? 0) + req.quantity,
        );
      }

      const fractionalMap = new Map<string, { numerator: number; denominator: number }>();
      for (const frac of dto.fractionalItems ?? []) {
        if (requested.has(frac.orderItemId) || fractionalMap.has(frac.orderItemId)) {
          throw new BadRequestException(
            "No puedes combinar separación completa y fraccionada sobre el mismo ítem",
          );
        }
        fractionalMap.set(frac.orderItemId, {
          numerator: frac.numerator,
          denominator: frac.denominator,
        });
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

      for (const itemId of fractionalMap.keys()) {
        const item = items.find((i) => i.id === itemId);
        if (!item) {
          throw new BadRequestException(
            "El ítem fraccionado no pertenece a la comanda",
          );
        }
        if (item.totalPriceCop <= 0) {
          throw new BadRequestException("No se puede fraccionar un ítem en $0");
        }
      }

      const remainingUnits = items.reduce(
        (sum, item) => sum + item.quantity - (requested.get(item.id) ?? 0),
        0,
      );
      if (remainingUnits <= 0 && fractionalMap.size === 0) {
        throw new BadRequestException(
          "No puedes separar todos los productos; cobra la comanda completa",
        );
      }

      const orderCount = await tx.order.count({
        where: { tenantId, branchId, cashShiftId: source.cashShiftId },
      });

      const keepOnTable = Boolean(dto.keepOnTable && source.tableId);
      const splitOrder = await tx.order.create({
        data: {
          tenantId,
          branchId,
          tableId: keepOnTable ? source.tableId : null,
          tableGroupId: keepOnTable ? source.tableGroupId : null,
          cashShiftId: source.cashShiftId,
          waiterId: source.waiterId,
          orderNumber: orderCount + 1,
          type: keepOnTable ? "TABLE" : "QUICK_BAR",
          isSubTab: keepOnTable,
          tabName: keepOnTable ? (dto.tabName?.trim() || "Personal") : null,
          status: "OPEN",
          notes:
            "División de " + (source.table?.name ?? "Comanda #" + source.orderNumber),
        },
      });

      for (const item of items) {
        const qty = requested.get(item.id) ?? 0;
        const frac = fractionalMap.get(item.id);
        if (frac) {
          // EN: Split monetary value cleanly (split + remain === original) without touching bottle stock.
          // ES: Divide el valor exacto en COP (separado + restante === original) sin alterar inventario de botella.
          const splitTotal = Math.round((item.totalPriceCop * frac.numerator) / frac.denominator);
          const remainTotal = item.totalPriceCop - splitTotal;
          const remainTag = `(${frac.denominator - frac.numerator}/${frac.denominator})`;
          const splitTag = `(${frac.numerator}/${frac.denominator})`;

          await tx.orderItem.update({
            where: { id: item.id },
            data: {
              unitPriceCop: Math.round(remainTotal / Math.max(1, item.quantity)),
              totalPriceCop: remainTotal,
              notes: item.notes ? `${item.notes} ${remainTag}` : remainTag,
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
              quantity: item.quantity,
              unitPriceCop: Math.round(splitTotal / Math.max(1, item.quantity)),
              unitCostCop: Math.round((item.unitCostCop * frac.numerator) / frac.denominator),
              totalPriceCop: splitTotal,
              notes: item.notes ? `${item.notes} ${splitTag}` : splitTag,
              status: item.status,
              sentToKdsAt: item.sentToKdsAt,
              readyAt: item.readyAt,
            },
          });
          continue;
        }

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
      const sourceSubtotal = sumActiveOrderItemsCop(sourceItems);
      const sourceTotals = computeOrderTotals(sourceSubtotal, 0, source.tipCop);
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

      const freedSourceIds = keepOnTable
        ? []
        : await releaseTableOrGroupIfIdle(tx, tenantId, source, sourceAutoClose);

      const splitItems = await tx.orderItem.findMany({
        where: { tenantId, orderId: splitOrder.id },
      });
      const splitSubtotal = sumActiveOrderItemsCop(splitItems);
      const splitTotals = computeOrderTotals(splitSubtotal, 0, 0);
      const updatedSplit = await tx.order.update({
        where: { id: splitOrder.id },
        data: { subtotalCop: splitSubtotal, totalCop: splitTotals.totalCop },
      });

      const updatedSource = await tx.order.findUnique({ where: { id: source.id } });

      return {
        source: updatedSource ?? source,
        splitOrder: updatedSplit,
        sourceAutoClose,
        freedSourceIds,
      };
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId: result.source.id,
      tableId: result.source.tableId,
      totalCop: result.source.totalCop,
      paidCop: result.source.paidCop,
      status: result.source.status,
      tableStatus: result.source.tableId
        ? result.freedSourceIds.length > 0
          ? "FREE"
          : "OCCUPIED"
        : undefined,
      freedTableIds: result.freedSourceIds,
    });
    this.emitOrderAndTable(tenantId, branchId, {
      orderId: result.splitOrder.id,
      tableId: result.splitOrder.tableId,
      totalCop: result.splitOrder.totalCop,
      paidCop: result.splitOrder.paidCop,
      status: result.splitOrder.status,
      tableStatus: result.splitOrder.tableId ? "OCCUPIED" : undefined,
    });

    return { sourceOrder: result.source, splitOrder: result.splitOrder };
  }

  async cancel(tenantId: string, branchId: string, orderId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const order = await lockAndLoadOpenOrder(tx, tenantId, branchId, orderId);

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
      const freedTableIds = await releaseTableOrGroupIfIdle(tx, tenantId, order, true);
      return { order, freedTableIds };
    });

    this.emitOrderAndTable(tenantId, branchId, {
      orderId,
      tableId: result.order.tableId,
      totalCop: 0,
      paidCop: 0,
      status: "CANCELLED",
      tableStatus: result.order.tableId
        ? result.freedTableIds.length > 0
          ? "FREE"
          : "OCCUPIED"
        : undefined,
      freedTableIds: result.freedTableIds,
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
      const order = await lockAndLoadOpenOrder(tx, tenantId, branchId, orderId);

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
      const subtotalCop = sumActiveOrderItemsCop(allItems);
      const { totalCop } = computeOrderTotals(subtotalCop, order.discountCop, order.tipCop);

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
        const cur = await lockAndLoadOpenOrder(tx, tenantId, branchId, orderId);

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
