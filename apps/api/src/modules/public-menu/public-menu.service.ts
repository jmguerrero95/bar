import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  CreatePublicTableCallSchema,
  SOCKET_EVENTS,
} from "@app/shared";
import { createZodDto } from "nestjs-zod";
import { PrismaService } from "../../core/prisma/prisma.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import {
  resolveEffectivePriceCop,
  type EvaluablePriceRule,
} from "../../core/utils/price-rule.util";

export class CreatePublicTableCallDto extends createZodDto(
  CreatePublicTableCallSchema,
) {}

const KIND_LABELS: Record<string, string> = {
  WAITER: "Llama al mesero",
  BILL: "Pide la cuenta",
  ICE_GLASSES: "Pide hielo / vasos",
};

@Injectable()
export class PublicMenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private async resolveTenantAndBranch(tenantSlug: string, branchCode: string) {
    const slug = tenantSlug.trim().toLowerCase();
    const code = branchCode.trim().toLowerCase();

    const tenant = await this.prisma.tenant.findFirst({
      where: { slug, status: { not: "SUSPENDED" } },
      select: { id: true, name: true, slug: true },
    });
    if (!tenant) {
      throw new NotFoundException("Carta digital no encontrada");
    }

    const branch = await this.prisma.branch.findFirst({
      where: {
        tenantId: tenant.id,
        code: { equals: code, mode: "insensitive" },
        isActive: true,
      },
      select: { id: true, name: true, code: true, city: true, address: true, phone: true },
    });
    if (!branch) {
      throw new NotFoundException("Sede no encontrada o inactiva");
    }

    return { tenant, branch };
  }

  async getMenu(tenantSlug: string, branchCode: string) {
    const { tenant, branch } = await this.resolveTenantAndBranch(
      tenantSlug,
      branchCode,
    );

    const [categories, activeRules, tables] = await Promise.all([
      this.prisma.category.findMany({
        where: { tenantId: tenant.id, isActive: true },
        orderBy: { sortOrder: "asc" },
        include: {
          products: {
            where: { isActive: true },
            orderBy: { name: "asc" },
            include: {
              branchProducts: { where: { branchId: branch.id }, take: 1 },
              parentProduct: {
                select: {
                  id: true,
                  trackInventory: true,
                  stock: true,
                  branchProducts: { where: { branchId: branch.id }, take: 1 },
                },
              },
              comboComponents: {
                include: {
                  componentProduct: {
                    select: {
                      id: true,
                      trackInventory: true,
                      stock: true,
                      branchProducts: { where: { branchId: branch.id }, take: 1 },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      typeof (this.prisma as unknown as { priceRule?: { findMany: unknown } })
        .priceRule?.findMany === "function"
        ? this.prisma.priceRule.findMany({
            where: {
              tenantId: tenant.id,
              isActive: true,
              OR: [{ branchId: null }, { branchId: branch.id }],
            },
          })
        : Promise.resolve([] as EvaluablePriceRule[]),
      this.prisma.table.findMany({
        where: { tenantId: tenant.id, branchId: branch.id, isActive: true },
        orderBy: { number: "asc" },
        select: { number: true, name: true, zone: true },
      }),
    ]);

    const now = new Date();
    const formattedCategories = categories
      .map((cat) => {
        const items = cat.products
          .filter((p) => {
            const bp = p.branchProducts[0];
            return bp ? bp.isActive : true;
          })
          .map((p) => {
            const bp = p.branchProducts[0];
            const basePrice = bp?.priceCopOverride ?? p.priceCop;
            const pricing = resolveEffectivePriceCop(
              basePrice,
              { id: p.id, categoryId: p.categoryId },
              activeRules,
              now,
            );

            let isAvailable = true;
            if (p.isCombo && p.comboComponents.length > 0) {
              isAvailable = p.comboComponents.every((cc) => {
                if (!cc.componentProduct.trackInventory) return true;
                const cBp = cc.componentProduct.branchProducts[0];
                const stock = cBp?.stock ?? cc.componentProduct.stock;
                return stock >= cc.quantity;
              });
            } else if (p.isPortion && p.parentProduct) {
              if (p.parentProduct.trackInventory) {
                const pBp = p.parentProduct.branchProducts[0];
                const stock = pBp?.stock ?? p.parentProduct.stock;
                isAvailable = stock > 0 || (pBp?.openPortions ?? 0) > 0;
              }
            } else if (p.trackInventory) {
              const stock = bp?.stock ?? p.stock;
              isAvailable = stock > 0;
            }

            const presentation = p.isCombo
              ? "Combo / Cubeta"
              : p.isPortion
                ? "Trago / Shot"
                : p.trackBottleCount
                  ? "Botella"
                  : "Unidad";

            return {
              id: p.id,
              name: p.name,
              priceCop: pricing.priceCop,
              regularPriceCop: pricing.regularPriceCop,
              promoLabel: pricing.appliedRuleName,
              isAvailable,
              isCombo: p.isCombo,
              isPortion: p.isPortion,
              presentation,
            };
          });

        return {
          id: cat.id,
          name: cat.name,
          products: items,
        };
      })
      .filter((c) => c.products.length > 0);

    return {
      tenant: { name: tenant.name, slug: tenant.slug },
      branch: {
        name: branch.name,
        code: branch.code,
        city: branch.city,
        address: branch.address,
        phone: branch.phone,
      },
      tables,
      categories: formattedCategories,
    };
  }

  async createTableCall(
    tenantSlug: string,
    branchCode: string,
    dto: CreatePublicTableCallDto,
  ) {
    const { tenant, branch } = await this.resolveTenantAndBranch(
      tenantSlug,
      branchCode,
    );

    const table = await this.prisma.table.findFirst({
      where: {
        tenantId: tenant.id,
        branchId: branch.id,
        number: dto.tableNumber,
        isActive: true,
      },
      select: { id: true, name: true, number: true },
    });
    if (!table) {
      throw new BadRequestException(
        `No encontramos la mesa #${dto.tableNumber} en esta sede`,
      );
    }

    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
    const recentDuplicate = await this.prisma.tableCall.findFirst({
      where: {
        tenantId: tenant.id,
        branchId: branch.id,
        tableId: table.id,
        kind: dto.kind,
        status: "PENDING",
        createdAt: { gte: twoMinutesAgo },
      },
    });
    if (recentDuplicate) {
      return {
        id: recentDuplicate.id,
        deduplicated: true,
        message: "Tu solicitud ya fue enviada al equipo. En un momento te atendemos.",
      };
    }

    const created = await this.prisma.tableCall.create({
      data: {
        tenantId: tenant.id,
        branchId: branch.id,
        tableId: table.id,
        tableName: table.name,
        kind: dto.kind,
        note: dto.note?.trim() || null,
        status: "PENDING",
      },
    });

    this.realtime.emitToBranch(tenant.id, branch.id, SOCKET_EVENTS.TABLE_CALL_CREATED, {
      id: created.id,
      tableId: created.tableId,
      tableName: created.tableName,
      kind: created.kind,
      label: KIND_LABELS[created.kind] ?? "Atención en mesa",
      note: created.note,
      createdAt: created.createdAt,
    });

    return {
      id: created.id,
      deduplicated: false,
      message: `${KIND_LABELS[created.kind] ?? "Aviso"} enviado para ${table.name}`,
    };
  }
}
