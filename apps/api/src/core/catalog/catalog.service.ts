import { Injectable, NotFoundException, BadRequestException, ConflictException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import { CreateProductDto, UpdateProductDto, AdjustStockDto, CreateCategoryDto, UpdateCategoryDto } from "./catalog.dto";

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(tenantId: string) {
    const categories = await this.prisma.category.findMany({
      where: { tenantId, isActive: true },
      orderBy: { sortOrder: "asc" },
      include: {
        products: {
          where: { isActive: true },
          orderBy: { name: "asc" },
        },
      },
    });
    return categories;
  }

  async manage(tenantId: string) {
    const categories = await this.prisma.category.findMany({
      where: { tenantId },
      orderBy: { sortOrder: "asc" },
      include: {
        products: {
          orderBy: { name: "asc" },
        },
      },
    });
    return categories;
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
    const existing = await this.prisma.category.findFirst({ where: { id, tenantId } });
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

  async createProduct(tenantId: string, dto: CreateProductDto) {
    const category = await this.prisma.category.findFirst({
      where: { id: dto.categoryId, tenantId },
    });
    if (!category) throw new BadRequestException("Categoría inválida");
    return this.prisma.product.create({
      data: {
        tenantId,
        categoryId: dto.categoryId,
        name: dto.name,
        priceCop: dto.priceCop,
        trackInventory: dto.trackInventory,
        stock: dto.stock,
        minStock: dto.minStock,
        sendToKds: dto.sendToKds,
      },
    });
  }

  async updateProduct(tenantId: string, userId: string, id: string, dto: UpdateProductDto) {
    const existing = await this.prisma.product.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException("Producto no encontrado");
    if (dto.categoryId) {
      const cat = await this.prisma.category.findFirst({ where: { id: dto.categoryId, tenantId } });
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
        isActive: dto.isActive,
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

  async adjustStock(tenantId: string, id: string, dto: AdjustStockDto) {
    const existing = await this.prisma.product.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException("Producto no encontrado");
    return this.prisma.product.update({
      where: { id },
      data: { stock: dto.stock },
    });
  }
}