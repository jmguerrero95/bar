import { Injectable, NotFoundException, ConflictException } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { SOCKET_EVENTS } from "@app/shared";
import { UpdateTableStatusDto } from "./tables.dto";

@Injectable()
export class TablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async findAll(tenantId: string) {
    const tables = await this.prisma.table.findMany({
      where: { tenantId, isActive: true },
      orderBy: { number: "asc" },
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
      const zone = t.name.toLowerCase().includes("barra") ? "BAR" : "MAIN";
      return {
        id: t.id,
        name: t.name,
        number: t.number,
        capacity: t.capacity,
        status: t.status,
        orderId: order?.id ?? null,
        openedAt: order?.openedAt ?? null,
        totalCop: order?.totalCop ?? 0,
        paidCop: order?.paidCop ?? 0,
        waiterName: order?.waiter?.name ?? null,
        itemsCount,
        pendingKdsCount,
        zone,
      };
    });
  }

  async updateStatus(tenantId: string, id: string, dto: UpdateTableStatusDto) {
    const table = await this.prisma.table.findFirst({ where: { id, tenantId } });
    if (!table) throw new NotFoundException("Mesa no encontrada");

    if ((dto.status as string) === "FREE") {
      const openOrder = await this.prisma.order.findFirst({
        where: { tenantId, tableId: id, status: "OPEN" },
      });
      if (openOrder) throw new ConflictException("La mesa tiene una comanda abierta");
    }

    const updated = await this.prisma.table.update({
      where: { id },
      data: { status: dto.status },
    });
    const order = await this.prisma.order.findFirst({
      where: { tenantId, tableId: id, status: "OPEN" },
    });
    this.realtime.emitToTenant(tenantId, SOCKET_EVENTS.TABLE_UPDATED, {
      tableId: updated.id,
      status: updated.status,
      orderId: order?.id ?? null,
      totalCop: order?.totalCop ?? 0,
    });
    return updated;
  }
}