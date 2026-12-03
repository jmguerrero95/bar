import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export interface AuditLogInput {
  tenantId: string;
  branchId?: string | null;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registra un evento de auditoría. Nunca lanza una excepción hacia el
   * llamador: un fallo de auditoría no debe romper la operación principal.
   */
  async log(input: AuditLogInput): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          tenantId: input.tenantId,
          branchId: input.branchId ?? null,
          userId: input.userId ?? null,
          action: input.action,
          entity: input.entity,
          entityId: input.entityId ?? null,
          metadata: input.metadata,
        },
      });
    } catch (error) {
      console.error("[AuditService] No se pudo registrar el evento de auditoría", error);
    }
  }

  async findRecent(tenantId: string, branchId?: string | null, limit = 50) {
    return this.prisma.auditLog.findMany({
      where: {
        tenantId,
        ...(branchId ? { OR: [{ branchId }, { branchId: null }] } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        user: { select: { name: true, role: true } },
        branch: { select: { id: true, name: true } },
      },
    });
  }
}
