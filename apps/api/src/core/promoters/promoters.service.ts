import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { CreatePromoterDto, UpdatePromoterDto } from "./promoters.dto";

@Injectable()
export class PromotersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(tenantId: string, branchId?: string, activeOnly = false) {
    return this.prisma.promoter.findMany({
      where: {
        tenantId,
        ...(activeOnly ? { isActive: true } : {}),
        ...(branchId
          ? {
              OR: [{ branchId: null }, { branchId }],
            }
          : {}),
      },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      include: {
        branch: { select: { id: true, name: true } },
      },
    });
  }

  async create(
    tenantId: string,
    userId: string,
    dto: CreatePromoterDto,
    scope?: { allBranches: boolean; activeBranchId?: string },
  ) {
    if (scope && !scope.allBranches) {
      if (!dto.branchId || dto.branchId !== scope.activeBranchId) {
        throw new ForbiddenException(
          "Solo puedes crear promotores asignados a tu sede activa",
        );
      }
    }

    const docNumber = dto.docNumber?.trim() || null;
    if (docNumber) {
      const existing = await this.prisma.promoter.findUnique({
        where: { tenantId_docNumber: { tenantId, docNumber } },
      });
      if (existing) {
        throw new ConflictException("Ya existe un promotor con ese número de documento");
      }
    }

    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, tenantId },
      });
      if (!branch) throw new BadRequestException("Sede inválida");
    }

    const created = await this.prisma.promoter.create({
      data: {
        tenantId,
        branchId: dto.branchId || null,
        name: dto.name.trim(),
        phone: dto.phone?.trim() || null,
        docNumber,
        commissionCoverPct: dto.commissionCoverPct ?? 10,
        commissionVipPct: dto.commissionVipPct ?? 5,
        commissionBottlePct: dto.commissionBottlePct ?? 0,
      },
      include: { branch: { select: { id: true, name: true } } },
    });

    await this.audit.log({
      tenantId,
      branchId: created.branchId ?? undefined,
      userId,
      action: "PROMOTER_CREATED",
      entity: "Promoter",
      entityId: created.id,
      metadata: {
        name: created.name,
        commissionCoverPct: created.commissionCoverPct,
        commissionVipPct: created.commissionVipPct,
      },
    });

    return created;
  }

  async update(
    tenantId: string,
    userId: string,
    id: string,
    dto: UpdatePromoterDto,
    scope?: { allBranches: boolean; activeBranchId?: string },
  ) {
    const existing = await this.prisma.promoter.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException("Promotor no encontrado");

    if (scope && !scope.allBranches) {
      if (existing.branchId !== scope.activeBranchId) {
        throw new ForbiddenException(
          "No tienes permiso para modificar promotores globales o de otra sede",
        );
      }
      if (dto.branchId !== undefined && dto.branchId !== scope.activeBranchId) {
        throw new ForbiddenException(
          "No puedes reasignar un promotor fuera de tu sede activa",
        );
      }
    }

    const nextDoc =
      dto.docNumber !== undefined ? dto.docNumber?.trim() || null : undefined;
    if (nextDoc && nextDoc !== existing.docNumber) {
      const duplicate = await this.prisma.promoter.findUnique({
        where: { tenantId_docNumber: { tenantId, docNumber: nextDoc } },
      });
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException("Ya existe un promotor con ese documento");
      }
    }

    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, tenantId },
      });
      if (!branch) throw new BadRequestException("Sede inválida");
    }

    const updated = await this.prisma.promoter.update({
      where: { id: existing.id },
      data: {
        name: dto.name?.trim(),
        phone: dto.phone !== undefined ? dto.phone?.trim() || null : undefined,
        docNumber: nextDoc,
        branchId: dto.branchId !== undefined ? dto.branchId || null : undefined,
        commissionCoverPct: dto.commissionCoverPct,
        commissionVipPct: dto.commissionVipPct,
        commissionBottlePct: dto.commissionBottlePct,
        isActive: dto.isActive,
      },
      include: { branch: { select: { id: true, name: true } } },
    });

    await this.audit.log({
      tenantId,
      branchId: updated.branchId ?? undefined,
      userId,
      action: "PROMOTER_UPDATED",
      entity: "Promoter",
      entityId: updated.id,
      metadata: {
        name: updated.name,
        isActive: updated.isActive,
        commissionCoverPct: updated.commissionCoverPct,
        commissionVipPct: updated.commissionVipPct,
      },
    });

    return updated;
  }
}
