import { Injectable, NotFoundException } from "@nestjs/common";
import { SOCKET_EVENTS } from "@app/shared";
import { PrismaService } from "../../core/prisma/prisma.service";
import { AuditService } from "../../core/audit/audit.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";

@Injectable()
export class TableCallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  async listActive(tenantId: string, branchId: string) {
    return this.prisma.tableCall.findMany({
      where: {
        tenantId,
        branchId,
        status: { in: ["PENDING", "ACKNOWLEDGED"] },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async resolve(tenantId: string, branchId: string, userId: string, id: string) {
    const existing = await this.prisma.tableCall.findFirst({
      where: { id, tenantId, branchId },
    });
    if (!existing) throw new NotFoundException("Llamado de mesa no encontrado");

    const updated = await this.prisma.tableCall.update({
      where: { id: existing.id },
      data: {
        status: "RESOLVED",
        acknowledgedById: userId,
        resolvedAt: new Date(),
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "TABLE_CALL_RESOLVED",
      entity: "TableCall",
      entityId: updated.id,
      metadata: { tableName: updated.tableName, kind: updated.kind },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.TABLE_CALL_RESOLVED, {
      id: updated.id,
      tableId: updated.tableId,
    });
    return updated;
  }
}
