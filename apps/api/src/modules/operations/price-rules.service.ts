import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { SOCKET_EVENTS } from "@app/shared";
import { PrismaService } from "../../core/prisma/prisma.service";
import { AuditService } from "../../core/audit/audit.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import { isPriceRuleActiveNow } from "../../core/utils/price-rule.util";
import type { CreatePriceRuleDto, UpdatePriceRuleDto } from "./operations.dto";

@Injectable()
export class PriceRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  async list(tenantId: string, branchId: string) {
    const rules = await this.prisma.priceRule.findMany({
      where: {
        tenantId,
        OR: [{ branchId: null }, { branchId }],
      },
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      include: {
        category: { select: { id: true, name: true } },
        product: { select: { id: true, name: true, priceCop: true } },
      },
    });
    const now = new Date();
    return rules.map((r) => ({
      ...r,
      isActiveNow: isPriceRuleActiveNow(r, now),
    }));
  }

  async create(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreatePriceRuleDto,
  ) {
    if (dto.scope === "CATEGORY" && dto.categoryId) {
      const cat = await this.prisma.category.findFirst({
        where: { id: dto.categoryId, tenantId },
        select: { id: true },
      });
      if (!cat) throw new BadRequestException("Categoría inválida");
    }
    if (dto.scope === "PRODUCT" && dto.productId) {
      const prod = await this.prisma.product.findFirst({
        where: { id: dto.productId, tenantId },
        select: { id: true },
      });
      if (!prod) throw new BadRequestException("Producto inválido");
    }

    const created = await this.prisma.priceRule.create({
      data: {
        tenantId,
        branchId: dto.branchId === null ? null : (dto.branchId ?? branchId),
        name: dto.name,
        scope: dto.scope,
        categoryId: dto.scope === "CATEGORY" ? (dto.categoryId ?? null) : null,
        productId: dto.scope === "PRODUCT" ? (dto.productId ?? null) : null,
        mode: dto.mode,
        value: dto.value,
        daysOfWeek: dto.daysOfWeek ?? [],
        startTime: dto.startTime,
        endTime: dto.endTime,
        priority: dto.priority ?? 0,
        isActive: dto.isActive ?? true,
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "PRICE_RULE_CREATED",
      entity: "PriceRule",
      entityId: created.id,
      metadata: {
        name: created.name,
        mode: created.mode,
        value: created.value,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.PRICE_RULE_UPDATED, {
      ruleId: created.id,
    });
    return created;
  }

  async update(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdatePriceRuleDto,
  ) {
    const existing = await this.prisma.priceRule.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException("Regla de precio no encontrada");

    const updated = await this.prisma.priceRule.update({
      where: { id: existing.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.scope !== undefined ? { scope: dto.scope } : {}),
        ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
        ...(dto.productId !== undefined ? { productId: dto.productId } : {}),
        ...(dto.mode !== undefined ? { mode: dto.mode } : {}),
        ...(dto.value !== undefined ? { value: dto.value } : {}),
        ...(dto.daysOfWeek !== undefined ? { daysOfWeek: dto.daysOfWeek } : {}),
        ...(dto.startTime !== undefined ? { startTime: dto.startTime } : {}),
        ...(dto.endTime !== undefined ? { endTime: dto.endTime } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "PRICE_RULE_UPDATED",
      entity: "PriceRule",
      entityId: updated.id,
      metadata: { name: updated.name, isActive: updated.isActive },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.PRICE_RULE_UPDATED, {
      ruleId: updated.id,
    });
    return updated;
  }

  async remove(tenantId: string, branchId: string, id: string) {
    const existing = await this.prisma.priceRule.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException("Regla de precio no encontrada");

    await this.prisma.priceRule.delete({ where: { id: existing.id } });
    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.PRICE_RULE_UPDATED, {
      ruleId: id,
    });
    return { deleted: true };
  }
}
