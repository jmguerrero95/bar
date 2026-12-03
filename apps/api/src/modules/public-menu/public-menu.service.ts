import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../core/prisma/prisma.service";

@Injectable()
export class PublicMenuService {
  constructor(private readonly prisma: PrismaService) {}

  async getMenu(tenantSlug: string, branchCode: string) {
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

    const categories = await this.prisma.category.findMany({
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
    });

    const formattedCategories = categories
      .map((cat) => {
        const items = cat.products
          .filter((p) => {
            const bp = p.branchProducts[0];
            return bp ? bp.isActive : true;
          })
          .map((p) => {
            const bp = p.branchProducts[0];
            const effectivePrice = bp?.priceCopOverride ?? p.priceCop;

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
              priceCop: effectivePrice,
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
      categories: formattedCategories,
    };
  }
}
