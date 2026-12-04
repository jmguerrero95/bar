import { Injectable, NotFoundException, BadRequestException, ConflictException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import {
  resolveEffectivePriceCop,
  type EvaluablePriceRule,
} from "../utils/price-rule.util";
import {
  CreateProductDto,
  UpdateProductDto,
  UpdateBranchProductDto,
  AdjustStockDto,
  CreateCategoryDto,
  UpdateCategoryDto,
} from "./catalog.dto";

interface RawCatalogProduct {
  id: string;
  tenantId: string;
  categoryId: string;
  name: string;
  priceCop: number;
  costCop: number;
  trackInventory: boolean;
  stock: number;
  minStock: number;
  sendToKds: boolean;
  stationKey: string;
  isCombo: boolean;
  isPortion: boolean;
  parentProductId: string | null;
  portionsPerBottle: number | null;
  trackBottleCount: boolean;
  isActive: boolean;
  branchProducts: {
    priceCopOverride: number | null;
    stock: number;
    openPortions: number;
    minStock: number;
    stationId: string | null;
    isActive: boolean;
  }[];
  parentProduct: { id: string; name: string; costCop: number } | null;
  comboComponents: {
    id: string;
    componentProductId: string;
    quantity: number;
    componentProduct: { id: string; name: string; costCop: number };
  }[];
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private mapProductForBranch(p: RawCatalogProduct, manageMode: boolean) {
    const bp = p.branchProducts[0];
    return {
      id: p.id,
      tenantId: p.tenantId,
      categoryId: p.categoryId,
      name: p.name,
      priceCop: bp?.priceCopOverride ?? p.priceCop,
      basePriceCop: p.priceCop,
      priceCopOverride: bp?.priceCopOverride ?? null,
      costCop: p.costCop,
      trackInventory: p.trackInventory,
      stock: bp?.stock ?? p.stock,
      openPortions: bp?.openPortions ?? 0,
      minStock: bp?.minStock ?? p.minStock,
      sendToKds: p.sendToKds,
      stationKey: p.stationKey,
      stationId: bp?.stationId ?? null,
      isCombo: p.isCombo,
      isPortion: p.isPortion,
      parentProductId: p.parentProductId,
      parentProductName: p.parentProduct?.name ?? null,
      portionsPerBottle: p.portionsPerBottle,
      trackBottleCount: p.trackBottleCount,
      comboComponents: p.comboComponents.map((c) => ({
        id: c.id,
        componentProductId: c.componentProductId,
        componentName: c.componentProduct.name,
        quantity: c.quantity,
        unitCostCop: c.componentProduct.costCop,
      })),
      isActive: manageMode ? p.isActive : true,
      ...(manageMode ? { branchIsActive: bp?.isActive ?? true } : {}),
    };
  }

  private async resolveStationId(
    tenantId: string,
    branchId: string,
    stationKey: string,
  ): Promise<string | null> {
    const exact = await this.prisma.station.findFirst({
      where: { tenantId, branchId, key: stationKey, isActive: true },
      select: { id: true },
    });
    if (exact) return exact.id;
    const fallback = await this.prisma.station.findFirst({
      where: { tenantId, branchId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    return fallback?.id ?? null;
  }

  async findAll(tenantId: string, branchId: string) {
    const [categories, activeRules] = await Promise.all([
      this.prisma.category.findMany({
        where: { tenantId, isActive: true },
        orderBy: { sortOrder: "asc" },
        include: {
          products: {
            where: { isActive: true },
            orderBy: { name: "asc" },
            include: {
              branchProducts: {
                where: { branchId },
                take: 1,
              },
              parentProduct: { select: { id: true, name: true, costCop: true } },
              comboComponents: {
                include: {
                  componentProduct: { select: { id: true, name: true, costCop: true } },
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
              tenantId,
              isActive: true,
              OR: [{ branchId: null }, { branchId }],
            },
          })
        : Promise.resolve([] as EvaluablePriceRule[]),
    ]);

    const now = new Date();
    return categories.map((cat) => ({
      id: cat.id,
      tenantId: cat.tenantId,
      name: cat.name,
      sortOrder: cat.sortOrder,
      isActive: cat.isActive,
      products: cat.products
        .filter((p) => {
          const bp = p.branchProducts[0];
          return bp ? bp.isActive : true;
        })
        .map((p) => {
          const mapped = this.mapProductForBranch(p, false);
          const pricing = resolveEffectivePriceCop(
            mapped.priceCop,
            { id: p.id, categoryId: p.categoryId },
            activeRules,
            now,
          );
          return {
            ...mapped,
            priceCop: pricing.priceCop,
            regularPriceCop: pricing.regularPriceCop,
            appliedRuleName: pricing.appliedRuleName,
          };
        }),
    }));
  }

  async manage(tenantId: string, branchId: string) {
    const [categories, stations] = await Promise.all([
      this.prisma.category.findMany({
        where: { tenantId },
        orderBy: { sortOrder: "asc" },
        include: {
          products: {
            orderBy: { name: "asc" },
            include: {
              branchProducts: {
                where: { branchId },
                take: 1,
              },
              parentProduct: { select: { id: true, name: true, costCop: true } },
              comboComponents: {
                include: {
                  componentProduct: { select: { id: true, name: true, costCop: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.station.findMany({
        where: { tenantId, branchId, isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true, key: true },
      }),
    ]);

    return categories.map((cat) => ({
      id: cat.id,
      tenantId: cat.tenantId,
      name: cat.name,
      sortOrder: cat.sortOrder,
      isActive: cat.isActive,
      stations,
      products: cat.products.map((p) => this.mapProductForBranch(p, true)),
    }));
  }

  async createCategory(tenantId: string, dto: CreateCategoryDto) {
    const existing = await this.prisma.category.findUnique({
      where: { tenantId_name: { tenantId, name: dto.name } },
    });
    if (existing) throw new ConflictException("Ya existe una categoría con ese nombre");
    return this.prisma.category.create({
      data: {
        tenantId,
        name: dto.name,
        sortOrder: dto.sortOrder ?? 0,
        isActive: true,
      },
    });
  }

  async updateCategory(tenantId: string, id: string, dto: UpdateCategoryDto) {
    const existing = await this.prisma.category.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException("Categoría no encontrada");
    if (dto.name !== undefined && dto.name !== existing.name) {
      const duplicate = await this.prisma.category.findUnique({
        where: { tenantId_name: { tenantId, name: dto.name } },
      });
      if (duplicate && duplicate.id !== id) {
        throw new ConflictException("Ya existe una categoría con ese nombre");
      }
    }
    return this.prisma.category.update({
      where: { id },
      data: {
        name: dto.name,
        sortOrder: dto.sortOrder,
        isActive: dto.isActive,
      },
    });
  }

  async createProduct(
    tenantId: string,
    branchId: string,
    dto: CreateProductDto,
  ) {
    const category = await this.prisma.category.findFirst({
      where: { id: dto.categoryId, tenantId },
    });
    if (!category) throw new BadRequestException("Categoría inválida");

    const isCombo = Boolean(dto.isCombo);
    const isPortion = Boolean(dto.isPortion);
    if (isCombo && isPortion) {
      throw new BadRequestException("Un producto no puede ser combo y porción al mismo tiempo");
    }

    let computedCostCop = dto.costCop ?? 0;

    if (isPortion) {
      if (!dto.parentProductId || !dto.portionsPerBottle || dto.portionsPerBottle < 2) {
        throw new BadRequestException(
          "Selecciona la botella madre y la cantidad de tragos por botella (mínimo 2)",
        );
      }
      const parent = await this.prisma.product.findFirst({
        where: { id: dto.parentProductId, tenantId },
      });
      if (!parent || parent.isCombo || parent.isPortion) {
        throw new BadRequestException("Botella madre inválida");
      }
      if (computedCostCop === 0 && parent.costCop > 0) {
        computedCostCop = Math.round(parent.costCop / dto.portionsPerBottle);
      }
    }

    const comboInputs = isCombo ? dto.comboComponents ?? [] : [];
    if (isCombo) {
      if (comboInputs.length === 0) {
        throw new BadRequestException("Un combo debe tener al menos un producto componente");
      }
      const compIds = Array.from(new Set(comboInputs.map((c) => c.componentProductId)));
      const comps = await this.prisma.product.findMany({
        where: { id: { in: compIds }, tenantId },
        select: { id: true, costCop: true, isCombo: true, isPortion: true },
      });
      if (comps.length !== compIds.length) {
        throw new BadRequestException("Uno o más componentes del combo son inválidos");
      }
      if (comps.some((c) => c.isCombo)) {
        throw new BadRequestException("Un combo no puede incluir otro combo como componente");
      }
      if (computedCostCop === 0) {
        const compMap = new Map(comps.map((c) => [c.id, c.costCop]));
        computedCostCop = comboInputs.reduce(
          (sum, c) => sum + (compMap.get(c.componentProductId) ?? 0) * c.quantity,
          0,
        );
      }
    }

    const stationKey = (dto.stationKey ?? "BAR").toUpperCase();

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          tenantId,
          categoryId: dto.categoryId,
          name: dto.name,
          priceCop: dto.priceCop,
          costCop: computedCostCop,
          trackInventory: isCombo || isPortion ? false : dto.trackInventory,
          stock: dto.stock,
          minStock: dto.minStock,
          sendToKds: dto.sendToKds,
          stationKey,
          isCombo,
          isPortion,
          parentProductId: isPortion ? dto.parentProductId ?? null : null,
          portionsPerBottle: isPortion ? dto.portionsPerBottle ?? null : null,
          trackBottleCount: isCombo || isPortion ? false : Boolean(dto.trackBottleCount),
        },
      });

      if (isCombo && comboInputs.length > 0) {
        await tx.comboComponent.createMany({
          data: comboInputs.map((c) => ({
            tenantId,
            comboProductId: product.id,
            componentProductId: c.componentProductId,
            quantity: c.quantity,
          })),
        });
      }

      const branches = await tx.branch.findMany({
        where: { tenantId, isActive: true },
        select: { id: true },
      });

      for (const b of branches) {
        const station =
          (await tx.station.findFirst({
            where: { tenantId, branchId: b.id, key: stationKey, isActive: true },
            select: { id: true },
          })) ??
          (await tx.station.findFirst({
            where: { tenantId, branchId: b.id, isActive: true },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            select: { id: true },
          }));

        await tx.branchProduct.create({
          data: {
            tenantId,
            branchId: b.id,
            productId: product.id,
            stock: b.id === branchId ? dto.stock : 0,
            minStock: dto.minStock,
            isActive: true,
            stationId: station?.id ?? null,
          },
        });
      }

      return product;
    });
  }

  async updateProduct(
    tenantId: string,
    branchId: string,
    userId: string,
    id: string,
    dto: UpdateProductDto,
  ) {
    const existing = await this.prisma.product.findFirst({
      where: { id, tenantId },
    });
    if (!existing) throw new NotFoundException("Producto no encontrado");
    if (dto.categoryId) {
      const cat = await this.prisma.category.findFirst({
        where: { id: dto.categoryId, tenantId },
      });
      if (!cat) throw new BadRequestException("Categoría inválida");
    }

    const nextIsCombo = dto.isCombo !== undefined ? dto.isCombo : existing.isCombo;
    const nextIsPortion = dto.isPortion !== undefined ? dto.isPortion : existing.isPortion;
    if (nextIsCombo && nextIsPortion) {
      throw new BadRequestException("Un producto no puede ser combo y porción al mismo tiempo");
    }

    const nextParentId = nextIsPortion
      ? dto.parentProductId !== undefined
        ? dto.parentProductId
        : existing.parentProductId
      : null;
    const nextPortionsPerBottle = nextIsPortion
      ? dto.portionsPerBottle !== undefined
        ? dto.portionsPerBottle
        : existing.portionsPerBottle
      : null;

    if (nextIsPortion) {
      if (!nextParentId || !nextPortionsPerBottle || nextPortionsPerBottle < 2) {
        throw new BadRequestException(
          "Selecciona la botella madre y la cantidad de tragos por botella (mínimo 2)",
        );
      }
      if (nextParentId === id) {
        throw new BadRequestException("Un producto no puede ser su propia botella madre");
      }
      const parent = await this.prisma.product.findFirst({
        where: { id: nextParentId, tenantId },
      });
      if (!parent || parent.isCombo || parent.isPortion) {
        throw new BadRequestException("Botella madre inválida");
      }
    }

    if (nextIsCombo && dto.comboComponents !== undefined) {
      if (dto.comboComponents.length === 0) {
        throw new BadRequestException("Un combo debe tener al menos un producto componente");
      }
      if (dto.comboComponents.some((c) => c.componentProductId === id)) {
        throw new BadRequestException("Un combo no puede incluirse a sí mismo");
      }
      const compIds = Array.from(new Set(dto.comboComponents.map((c) => c.componentProductId)));
      const comps = await this.prisma.product.findMany({
        where: { id: { in: compIds }, tenantId },
        select: { id: true, isCombo: true },
      });
      if (comps.length !== compIds.length) {
        throw new BadRequestException("Uno o más componentes del combo son inválidos");
      }
      if (comps.some((c) => c.isCombo)) {
        throw new BadRequestException("Un combo no puede incluir otro combo como componente");
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const prod = await tx.product.update({
        where: { id },
        data: {
          categoryId: dto.categoryId,
          name: dto.name,
          priceCop: dto.priceCop,
          costCop: dto.costCop,
          trackInventory:
            nextIsCombo || nextIsPortion ? false : dto.trackInventory,
          stock: dto.stock,
          minStock: dto.minStock,
          sendToKds: dto.sendToKds,
          stationKey: dto.stationKey?.toUpperCase(),
          isCombo: nextIsCombo,
          isPortion: nextIsPortion,
          parentProductId: nextParentId,
          portionsPerBottle: nextPortionsPerBottle,
          trackBottleCount:
            nextIsCombo || nextIsPortion ? false : dto.trackBottleCount,
          isActive: dto.isActive,
        },
      });

      if (!nextIsCombo) {
        await tx.comboComponent.deleteMany({ where: { comboProductId: id } });
      } else if (dto.comboComponents !== undefined) {
        await tx.comboComponent.deleteMany({ where: { comboProductId: id } });
        await tx.comboComponent.createMany({
          data: dto.comboComponents.map((c) => ({
            tenantId,
            comboProductId: id,
            componentProductId: c.componentProductId,
            quantity: c.quantity,
          })),
        });
      }

      return prod;
    });

    const resolvedStationId = dto.stationKey
      ? await this.resolveStationId(
          tenantId,
          branchId,
          dto.stationKey.toUpperCase(),
        )
      : undefined;

    await this.prisma.branchProduct.upsert({
      where: { branchId_productId: { branchId, productId: id } },
      update: {
        ...(dto.stock !== undefined ? { stock: dto.stock } : {}),
        ...(dto.minStock !== undefined ? { minStock: dto.minStock } : {}),
        ...(resolvedStationId !== undefined
          ? { stationId: resolvedStationId }
          : {}),
      },
      create: {
        tenantId,
        branchId,
        productId: id,
        stock: dto.stock ?? updated.stock,
        minStock: dto.minStock ?? updated.minStock,
        isActive: updated.isActive,
        stationId:
          resolvedStationId ??
          (await this.resolveStationId(tenantId, branchId, updated.stationKey)),
      },
    });

    if (dto.priceCop !== undefined && dto.priceCop !== existing.priceCop) {
      await this.audit.log({
        tenantId,
        userId,
        action: "PRODUCT_PRICE_CHANGED",
        entity: "Product",
        entityId: id,
        metadata: {
          name: updated.name,
          from: existing.priceCop,
          to: dto.priceCop,
        },
      });
    }

    return updated;
  }

  async updateBranchProduct(
    tenantId: string,
    branchId: string,
    userId: string,
    productId: string,
    dto: UpdateBranchProductDto,
  ) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
    });
    if (!product) throw new NotFoundException("Producto no encontrado");

    if (dto.stationId) {
      const station = await this.prisma.station.findFirst({
        where: { id: dto.stationId, tenantId, branchId, isActive: true },
      });
      if (!station) throw new BadRequestException("Estación inválida para esta sede");
    }

    const existing = await this.prisma.branchProduct.findUnique({
      where: { branchId_productId: { branchId, productId } },
    });

    const prevPrice = existing?.priceCopOverride ?? product.priceCop;
    const defaultStationId = await this.resolveStationId(
      tenantId,
      branchId,
      product.stationKey,
    );

    const updated = await this.prisma.branchProduct.upsert({
      where: { branchId_productId: { branchId, productId } },
      update: {
        ...(dto.priceCopOverride !== undefined
          ? { priceCopOverride: dto.priceCopOverride }
          : {}),
        ...(dto.stock !== undefined ? { stock: dto.stock } : {}),
        ...(dto.minStock !== undefined ? { minStock: dto.minStock } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.stationId !== undefined ? { stationId: dto.stationId } : {}),
      },
      create: {
        tenantId,
        branchId,
        productId,
        priceCopOverride: dto.priceCopOverride ?? null,
        stock: dto.stock ?? product.stock,
        minStock: dto.minStock ?? product.minStock,
        isActive: dto.isActive ?? product.isActive,
        stationId:
          dto.stationId !== undefined ? dto.stationId : defaultStationId,
      },
    });

    const nextPrice = updated.priceCopOverride ?? product.priceCop;
    if (dto.priceCopOverride !== undefined && nextPrice !== prevPrice) {
      await this.audit.log({
        tenantId,
        branchId,
        userId,
        action: "PRODUCT_PRICE_CHANGED",
        entity: "Product",
        entityId: productId,
        metadata: {
          name: product.name,
          from: prevPrice,
          to: nextPrice,
          branchOverride: true,
        },
      });
    }

    return updated;
  }

  async adjustStock(
    tenantId: string,
    branchId: string,
    id: string,
    dto: AdjustStockDto,
  ) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId },
    });
    if (!product) throw new NotFoundException("Producto no encontrado");

    const defaultStationId = await this.resolveStationId(
      tenantId,
      branchId,
      product.stationKey,
    );

    return this.prisma.branchProduct.upsert({
      where: { branchId_productId: { branchId, productId: id } },
      update: { stock: dto.stock },
      create: {
        tenantId,
        branchId,
        productId: id,
        stock: dto.stock,
        minStock: product.minStock,
        isActive: product.isActive,
        stationId: defaultStationId,
      },
    });
  }
}
