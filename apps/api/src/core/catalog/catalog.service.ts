import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import {
  CreateProductDto,
  UpdateProductDto,
  UpdateBranchProductDto,
  AdjustStockDto,
  CreateCategoryDto,
  UpdateCategoryDto,
} from "./catalog.dto";

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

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
    const categories = await this.prisma.category.findMany({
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
          },
        },
      },
    });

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
          const bp = p.branchProducts[0];
          return {
            id: p.id,
            tenantId: p.tenantId,
            categoryId: p.categoryId,
            name: p.name,
            priceCop: bp?.priceCopOverride ?? p.priceCop,
            basePriceCop: p.priceCop,
            priceCopOverride: bp?.priceCopOverride ?? null,
            trackInventory: p.trackInventory,
            stock: bp?.stock ?? p.stock,
            minStock: bp?.minStock ?? p.minStock,
            sendToKds: p.sendToKds,
            stationKey: p.stationKey,
            stationId: bp?.stationId ?? null,
            isActive: true,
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
      products: cat.products.map((p) => {
        const bp = p.branchProducts[0];
        return {
          id: p.id,
          tenantId: p.tenantId,
          categoryId: p.categoryId,
          name: p.name,
          priceCop: bp?.priceCopOverride ?? p.priceCop,
          basePriceCop: p.priceCop,
          priceCopOverride: bp?.priceCopOverride ?? null,
          trackInventory: p.trackInventory,
          stock: bp?.stock ?? p.stock,
          minStock: bp?.minStock ?? p.minStock,
          sendToKds: p.sendToKds,
          stationKey: p.stationKey,
          stationId: bp?.stationId ?? null,
          isActive: p.isActive,
          branchIsActive: bp?.isActive ?? true,
        };
      }),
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

    const stationKey = (dto.stationKey ?? "BAR").toUpperCase();

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          tenantId,
          categoryId: dto.categoryId,
          name: dto.name,
          priceCop: dto.priceCop,
          trackInventory: dto.trackInventory,
          stock: dto.stock,
          minStock: dto.minStock,
          sendToKds: dto.sendToKds,
          stationKey,
        },
      });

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

    const updated = await this.prisma.product.update({
      where: { id },
      data: {
        categoryId: dto.categoryId,
        name: dto.name,
        priceCop: dto.priceCop,
        trackInventory: dto.trackInventory,
        stock: dto.stock,
        minStock: dto.minStock,
        sendToKds: dto.sendToKds,
        stationKey: dto.stationKey?.toUpperCase(),
        isActive: dto.isActive,
      },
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
