import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { SOCKET_EVENTS } from "@app/shared";
import { PrismaService } from "../../core/prisma/prisma.service";
import {
  lockBranchProductRow,
  lockStationStockRow,
} from "../../core/prisma/tx-lock.util";
import { AuditService } from "../../core/audit/audit.service";
import { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import type { CreateStockTransferDto } from "./operations.dto";

@Injectable()
export class BarInventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
  ) {}

  async getBarStocks(tenantId: string, branchId: string) {
    const [stations, products, stationStocks, transfers] = await Promise.all([
      this.prisma.station.findMany({
        where: { tenantId, branchId, isActive: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true, key: true },
      }),
      this.prisma.product.findMany({
        where: {
          tenantId,
          isActive: true,
          trackInventory: true,
          isCombo: false,
          isPortion: false,
        },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          stock: true,
          stationKey: true,
          category: { select: { name: true } },
          branchProducts: {
            where: { branchId },
            take: 1,
            select: { stock: true, isActive: true },
          },
        },
      }),
      this.prisma.stationStock.findMany({
        where: { tenantId, branchId },
        select: { stationId: true, productId: true, stock: true, minStock: true },
      }),
      this.prisma.stockTransfer.findMany({
        where: { tenantId, branchId },
        orderBy: { createdAt: "desc" },
        take: 30,
        include: {
          product: { select: { id: true, name: true } },
          fromStation: { select: { id: true, name: true } },
          toStation: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
        },
      }),
    ]);

    const stockByProdStation = new Map<string, number>();
    for (const s of stationStocks) {
      stockByProdStation.set(`${s.productId}:${s.stationId}`, s.stock);
    }

    const items = products
      .filter((p) => (p.branchProducts[0] ? p.branchProducts[0].isActive : true))
      .map((p) => {
        const warehouseStock = p.branchProducts[0]?.stock ?? p.stock;
        const perStation = stations.map((st) => ({
          stationId: st.id,
          stationName: st.name,
          stock: stockByProdStation.get(`${p.id}:${st.id}`) ?? 0,
        }));
        return {
          productId: p.id,
          name: p.name,
          categoryName: p.category.name,
          warehouseStock,
          stationStocks: perStation,
          totalStock:
            warehouseStock + perStation.reduce((sum, s) => sum + s.stock, 0),
        };
      });

    return { stations, items, transfers };
  }

  async transferStock(
    tenantId: string,
    branchId: string,
    userId: string,
    dto: CreateStockTransferDto,
  ) {
    const transfer = await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: dto.productId, tenantId, isActive: true },
        select: { id: true, name: true, stock: true, minStock: true, trackInventory: true },
      });
      if (!product) throw new NotFoundException("Producto no encontrado");

      if (dto.fromStationId) {
        const src = await tx.station.findFirst({
          where: { id: dto.fromStationId, tenantId, branchId, isActive: true },
          select: { id: true },
        });
        if (!src) throw new BadRequestException("Barra de origen inválida");
      }
      if (dto.toStationId) {
        const dst = await tx.station.findFirst({
          where: { id: dto.toStationId, tenantId, branchId, isActive: true },
          select: { id: true },
        });
        if (!dst) throw new BadRequestException("Barra de destino inválida");
      }

      if (!dto.fromStationId && dto.toStationId) {
        // EN: Central warehouse (BranchProduct) -> Specific bar station (StationStock).
        // ES: Bodega central (BranchProduct) -> Barra específica (StationStock).
        await lockBranchProductRow(tx, branchId, product.id);
        let bp = await tx.branchProduct.findUnique({
          where: { branchId_productId: { branchId, productId: product.id } },
        });
        if (!bp) {
          bp = await tx.branchProduct.create({
            data: {
              tenantId,
              branchId,
              productId: product.id,
              stock: product.stock,
              minStock: product.minStock,
            },
          });
        }
        if (product.trackInventory && bp.stock < dto.quantity) {
          throw new ConflictException(
            `Stock insuficiente en bodega central para ${product.name} (disponible: ${bp.stock})`,
          );
        }
        await tx.branchProduct.update({
          where: { id: bp.id },
          data: { stock: { decrement: dto.quantity } },
        });

        await lockStationStockRow(tx, dto.toStationId, product.id);
        await tx.stationStock.upsert({
          where: {
            stationId_productId: {
              stationId: dto.toStationId,
              productId: product.id,
            },
          },
          create: {
            tenantId,
            branchId,
            stationId: dto.toStationId,
            productId: product.id,
            stock: dto.quantity,
          },
          update: { stock: { increment: dto.quantity } },
        });
      } else if (dto.fromStationId && !dto.toStationId) {
        // Station -> Central warehouse return
        await lockStationStockRow(tx, dto.fromStationId, product.id);
        const ss = await tx.stationStock.findUnique({
          where: {
            stationId_productId: {
              stationId: dto.fromStationId,
              productId: product.id,
            },
          },
        });
        if (!ss || ss.stock < dto.quantity) {
          throw new ConflictException(
            `Stock insuficiente en la barra origen (disponible: ${ss?.stock ?? 0})`,
          );
        }
        await tx.stationStock.update({
          where: { id: ss.id },
          data: { stock: { decrement: dto.quantity } },
        });
        await lockBranchProductRow(tx, branchId, product.id);
        await tx.branchProduct.upsert({
          where: { branchId_productId: { branchId, productId: product.id } },
          create: {
            tenantId,
            branchId,
            productId: product.id,
            stock: product.stock + dto.quantity,
            minStock: product.minStock,
          },
          update: { stock: { increment: dto.quantity } },
        });
      } else if (dto.fromStationId && dto.toStationId) {
        // Station -> Station transfer (sorted lock order avoids deadlocks)
        const ordered = [dto.fromStationId, dto.toStationId].sort();
        for (const sid of ordered) {
          await lockStationStockRow(tx, sid, product.id);
        }
        const ss = await tx.stationStock.findUnique({
          where: {
            stationId_productId: {
              stationId: dto.fromStationId,
              productId: product.id,
            },
          },
        });
        if (!ss || ss.stock < dto.quantity) {
          throw new ConflictException(
            `Stock insuficiente en la barra origen (disponible: ${ss?.stock ?? 0})`,
          );
        }
        await tx.stationStock.update({
          where: { id: ss.id },
          data: { stock: { decrement: dto.quantity } },
        });
        await tx.stationStock.upsert({
          where: {
            stationId_productId: {
              stationId: dto.toStationId,
              productId: product.id,
            },
          },
          create: {
            tenantId,
            branchId,
            stationId: dto.toStationId,
            productId: product.id,
            stock: dto.quantity,
          },
          update: { stock: { increment: dto.quantity } },
        });
      }

      return tx.stockTransfer.create({
        data: {
          tenantId,
          branchId,
          fromStationId: dto.fromStationId ?? null,
          toStationId: dto.toStationId ?? null,
          productId: product.id,
          quantity: dto.quantity,
          notes: dto.notes ?? null,
          createdById: userId,
        },
        include: {
          product: { select: { id: true, name: true } },
          fromStation: { select: { id: true, name: true } },
          toStation: { select: { id: true, name: true } },
        },
      });
    });

    await this.audit.log({
      tenantId,
      branchId,
      userId,
      action: "STOCK_TRANSFERRED",
      entity: "StockTransfer",
      entityId: transfer.id,
      metadata: {
        productId: transfer.productId,
        quantity: transfer.quantity,
        fromStationId: transfer.fromStationId,
        toStationId: transfer.toStationId,
      },
    });

    this.realtime.emitToBranch(tenantId, branchId, SOCKET_EVENTS.STOCK_TRANSFERRED, {
      transferId: transfer.id,
      productId: transfer.productId,
    });
    return transfer;
  }
}
