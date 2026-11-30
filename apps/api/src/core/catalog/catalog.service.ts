import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateProductDto, UpdateProductDto, AdjustStockDto } from "./catalog.dto";

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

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

  async updateProduct(tenantId: string, id: string, dto: UpdateProductDto) {
    const existing = await this.prisma.product.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException("Producto no encontrado");
    if (dto.categoryId) {
      const cat = await this.prisma.category.findFirst({ where: { id: dto.categoryId, tenantId } });
      if (!cat) throw new BadRequestException("Categoría inválida");
    }
    return this.prisma.product.update({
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