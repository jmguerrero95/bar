import { Injectable, NotFoundException } from "@nestjs/common";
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

  async queue(tenantId: string) {
    const items = await this.prisma.orderItem.findMany({
      where: {
        tenantId,
        status: { in: ["PENDING", "READY"] },
        product: { sendToKds: true },
        order: { status: "OPEN" },
      },
      include: { product: true, order: { include: { table: true, waiter: true } } },
      orderBy: { sentToKdsAt: "asc" },
    });

    const groups = new Map<string, {
      orderId: string;
      orderNumber: number;
      tableName: string;
      waiterName: string;
      roundNumber: number;
      items: { id: string; productName: string; quantity: number; notes: string | null; status: string; roundNumber: number }[];
      sentAt: string;
    }>();

    for (const it of items) {
      const key = `${it.orderId}:${it.roundNumber}`;
      if (!groups.has(key)) {
        groups.set(key, {
          orderId: it.orderId,
          orderNumber: it.order.orderNumber,
          tableName: it.order.table?.name ?? "Barra",
          waiterName: it.order.waiter.name,
          roundNumber: it.roundNumber,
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

  async markReady(tenantId: string, itemId: string) {
    const item = await this.prisma.orderItem.findFirst({
      where: { id: itemId, tenantId },
      include: { order: { include: { table: true } } },
    });
    if (!item) throw new NotFoundException("Item no encontrado");
    await this.prisma.orderItem.update({
      where: { id: itemId },
      data: { status: "READY", readyAt: new Date() },
    });
    const waiterId = item.order.waiterId;
    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.KDS_ITEM_READY, {
      orderId: item.orderId,
      tableName: item.order.table?.name ?? "Barra",
      waiterId,
      roundNumber: item.roundNumber,
      itemIds: [itemId],
    });
    return { success: true };
  }

  async markRoundReady(tenantId: string, dto: MarkRoundReadyDto) {
    const items = await this.prisma.orderItem.findMany({
      where: {
        tenantId,
        orderId: dto.orderId,
        roundNumber: dto.roundNumber,
        status: "PENDING",
      },
      include: { order: { include: { table: true } } },
    });
    const ids = items.map((i) => i.id);
    if (ids.length === 0) {
      return { success: true, itemIds: [] };
    }
    await this.prisma.orderItem.updateMany({
      where: { id: { in: ids } },
      data: { status: "READY", readyAt: new Date() },
    });
    const order = await this.prisma.order.findFirst({
      where: { id: dto.orderId, tenantId },
      include: { table: true },
    });
    const waiterId = order?.waiterId ?? "";
    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.KDS_ITEM_READY, {
      orderId: dto.orderId,
      tableName: order?.table?.name ?? "Barra",
      waiterId,
      roundNumber: dto.roundNumber,
      itemIds: ids,
    });
    return { success: true, itemIds: ids };
  }
}