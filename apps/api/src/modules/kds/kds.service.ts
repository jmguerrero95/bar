import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { SOCKET_EVENTS } from "@app/shared";
import { MarkRoundReadyDto } from "./kds.dto";

@Injectable()
export class KdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async queue(tenantId: string, branchId: string, stationId?: string) {
    const items = await this.prisma.orderItem.findMany({
      where: {
        tenantId,
        branchId,
        ...(stationId ? { stationId } : {}),
        status: { in: ["PENDING", "READY"] },
        product: { sendToKds: true },
        order: { status: "OPEN" },
      },
      include: {
        product: true,
        station: { select: { id: true, name: true, key: true } },
        order: { include: { table: true, waiter: true } },
      },
      orderBy: { sentToKdsAt: "asc" },
    });

    const groups = new Map<
      string,
      {
        orderId: string;
        orderNumber: number;
        tableName: string;
        waiterName: string;
        roundNumber: number;
        stationId: string | null;
        stationName: string;
        items: {
          id: string;
          productName: string;
          quantity: number;
          notes: string | null;
          status: string;
          roundNumber: number;
        }[];
        sentAt: string;
      }
    >();

    for (const it of items) {
      const stationKey = it.stationId ?? "__default__";
      const key = `${it.orderId}:${it.roundNumber}:${stationKey}`;
      if (!groups.has(key)) {
        groups.set(key, {
          orderId: it.orderId,
          orderNumber: it.order.orderNumber,
          tableName: it.order.table?.name ?? "Barra",
          waiterName: it.order.waiter.name,
          roundNumber: it.roundNumber,
          stationId: it.stationId,
          stationName: it.station?.name ?? "Barra",
          items: [],
          sentAt: it.sentToKdsAt.toISOString(),
        });
      }
      groups.get(key)!.items.push({
        id: it.id,
        productName: it.product.name,
        quantity: it.quantity,
        notes: it.notes,
        status: it.status,
        roundNumber: it.roundNumber,
      });
    }
    return Array.from(groups.values());
  }

  async markReady(tenantId: string, branchId: string, itemId: string) {
    const item = await this.prisma.orderItem.findFirst({
      where: { id: itemId, tenantId, branchId },
      include: { order: { include: { table: true } } },
    });
    if (!item) throw new NotFoundException("Item no encontrado");
    if (item.status === "VOIDED" || item.order.status !== "OPEN") {
      throw new ConflictException(
        "El ítem fue anulado o la comanda ya se encuentra cerrada",
      );
    }
    if (item.status !== "PENDING") {
      return { success: true };
    }

    // EN: Conditional updateMany guarantees KDS never resurrects a concurrently VOIDED item or closed order.
    // ES: updateMany condicional garantiza que el KDS jamás reactive un ítem anulado o una comanda ya cerrada.
    const updated = await this.prisma.orderItem.updateMany({
      where: {
        id: itemId,
        tenantId,
        branchId,
        status: "PENDING",
        order: { status: "OPEN" },
      },
      data: { status: "READY", readyAt: new Date() },
    });
    if (updated.count === 0) {
      return { success: true };
    }

    const waiterId = item.order.waiterId;
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.KDS_ITEM_READY, {
      orderId: item.orderId,
      tableName: item.order.table?.name ?? "Barra",
      waiterId,
      roundNumber: item.roundNumber,
      itemIds: [itemId],
    });
    return { success: true };
  }

  async markRoundReady(
    tenantId: string,
    branchId: string,
    dto: MarkRoundReadyDto,
    stationId?: string,
  ) {
    const items = await this.prisma.orderItem.findMany({
      where: {
        tenantId,
        branchId,
        orderId: dto.orderId,
        roundNumber: dto.roundNumber,
        ...(stationId ? { stationId } : {}),
        status: "PENDING",
        order: { status: "OPEN" },
      },
      include: { order: { include: { table: true } } },
    });
    const ids = items.map((i) => i.id);
    if (ids.length === 0) {
      return { success: true, itemIds: [] };
    }
    // EN: Conditional updateMany guarantees KDS never resurrects a concurrently VOIDED item or closed order.
    // ES: updateMany condicional garantiza que el KDS jamás reactive un ítem anulado o una comanda ya cerrada.
    const updated = await this.prisma.orderItem.updateMany({
      where: {
        id: { in: ids },
        tenantId,
        branchId,
        status: "PENDING",
        order: { status: "OPEN" },
      },
      data: { status: "READY", readyAt: new Date() },
    });
    if (updated.count === 0) {
      return { success: true, itemIds: [] };
    }
    const order = await this.prisma.order.findFirst({
      where: { id: dto.orderId, tenantId, branchId },
      include: { table: true },
    });
    const waiterId = order?.waiterId ?? "";
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.KDS_ITEM_READY, {
      orderId: dto.orderId,
      tableName: order?.table?.name ?? "Barra",
      waiterId,
      roundNumber: dto.roundNumber,
      itemIds: ids,
    });
    return { success: true, itemIds: ids };
  }
}
