import { Prisma } from "@prisma/client";
import { lockBranchProductRow } from "../../core/prisma/tx-lock.util";

export const PRODUCT_INVENTORY_INCLUDE = {
  branchProducts: { take: 1 },
  parentProduct: {
    select: {
      id: true,
      costCop: true,
      stock: true,
      minStock: true,
      isActive: true,
      trackInventory: true,
    },
  },
  comboComponents: {
    include: {
      componentProduct: {
        select: {
          id: true,
          costCop: true,
          stock: true,
          minStock: true,
          isActive: true,
          trackInventory: true,
        },
      },
    },
  },
} as const;

export interface InventoryProductShape {
  id: string;
  stock?: number;
  minStock?: number;
  isActive?: boolean;
  trackInventory: boolean;
  isCombo?: boolean;
  isPortion?: boolean;
  parentProductId?: string | null;
  portionsPerBottle?: number | null;
  parentProduct?: {
    id: string;
    stock: number;
    minStock: number;
    isActive: boolean;
    trackInventory: boolean;
  } | null;
  comboComponents?: {
    componentProductId: string;
    quantity: number;
    componentProduct: {
      id: string;
      stock: number;
      minStock: number;
      isActive: boolean;
      trackInventory: boolean;
    };
  }[];
}

export function resolveProductUnitCostCop(product: {
  costCop?: number;
  isCombo?: boolean;
  isPortion?: boolean;
  portionsPerBottle?: number | null;
  parentProduct?: { costCop: number } | null;
  comboComponents?: { quantity: number; componentProduct: { costCop: number } }[];
}): number {
  if (product.isCombo && product.comboComponents && product.comboComponents.length > 0) {
    const sum = product.comboComponents.reduce(
      (acc, c) => acc + c.componentProduct.costCop * c.quantity,
      0,
    );
    return sum > 0 ? sum : (product.costCop ?? 0);
  }
  if (
    product.isPortion &&
    product.parentProduct &&
    product.portionsPerBottle &&
    product.portionsPerBottle > 0
  ) {
    const unit = Math.round(product.parentProduct.costCop / product.portionsPerBottle);
    return unit > 0 ? unit : (product.costCop ?? 0);
  }
  return product.costCop ?? 0;
}

export async function adjustBranchStock(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
  productId: string,
  deltaUnits: number,
  fallbackStationId: string | null,
  defaults?: { stock?: number; minStock?: number; isActive?: boolean },
): Promise<void> {
  if (deltaUnits === 0) return;

  await lockBranchProductRow(tx, branchId, productId);
  const bp = await tx.branchProduct.findUnique({
    where: { branchId_productId: { branchId, productId } },
  });
  if (bp) {
    await tx.branchProduct.update({
      where: { id: bp.id },
      data: { stock: bp.stock + deltaUnits },
    });
    return;
  }

  if (defaults && defaults.stock !== undefined) {
    // EN: SELECT ... FOR UPDATE skips rows that do not exist yet; catch P2002 on concurrent
    //     first-time branch initialization and retry the locked update so deltas are never lost.
    // ES: SELECT ... FOR UPDATE no bloquea filas inexistentes; si dos ventas concurrentes
    //     crean la fila a la vez (P2002), reintenta el bloqueo y suma el delta sin perder unidades.
    try {
      await tx.branchProduct.create({
        data: {
          tenantId,
          branchId,
          productId,
          stock: defaults.stock + deltaUnits,
          minStock: defaults.minStock ?? 5,
          isActive: defaults.isActive ?? true,
          stationId: fallbackStationId,
        },
      });
    } catch (err) {
      if ((err as { code?: string })?.code !== "P2002") throw err;
      await lockBranchProductRow(tx, branchId, productId);
      const existing = await tx.branchProduct.findUnique({
        where: { branchId_productId: { branchId, productId } },
      });
      if (existing) {
        await tx.branchProduct.update({
          where: { id: existing.id },
          data: { stock: existing.stock + deltaUnits },
        });
      }
    }
  }
}

export async function applyInventoryDeltaForSale(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
  product: InventoryProductShape,
  qtySoldDelta: number,
  fallbackStationId: string | null,
): Promise<void> {
  if (qtySoldDelta === 0) return;

  // 1. Combo / Bucket -> apply delta per component product
  if (product.isCombo && product.comboComponents && product.comboComponents.length > 0) {
    for (const comp of product.comboComponents) {
      if (!comp.componentProduct.trackInventory) continue;
      await adjustBranchStock(
        tx,
        tenantId,
        branchId,
        comp.componentProductId,
        -comp.quantity * qtySoldDelta,
        fallbackStationId,
        comp.componentProduct,
      );
    }
    return;
  }

  // 2. Bottle Portion / Shot -> rollover openPortions & full bottle inventory
  if (
    product.isPortion &&
    product.parentProductId &&
    product.portionsPerBottle &&
    product.portionsPerBottle > 0
  ) {
    const perBottle = product.portionsPerBottle;
    await lockBranchProductRow(tx, branchId, product.parentProductId);
    const parentBp = await tx.branchProduct.findUnique({
      where: { branchId_productId: { branchId, productId: product.parentProductId } },
    });

    const curOpen = parentBp?.openPortions ?? 0;
    const curStock = parentBp?.stock ?? product.parentProduct?.stock ?? 0;

    // EN: Forward shots roll over openPortions -> whole bottle deduction via floor().
    //     Void reversals (qtySoldDelta < 0) may underflow openPortions, so Math.ceil + modulo
    //     normalization ((x % perBottle + perBottle) % perBottle) restores whole bottles accurately.
    // ES: En ventas, las copas acumuladas pasan a descontar botellas enteras con floor().
    //     Al anular (qtySoldDelta < 0), si queda saldo negativo se devuelven botellas con ceil()
    //     y módulo positivo para mantener las copas abiertas exactas en 0..(perBottle-1).
    let nextOpen = curOpen;
    let bottleDelta = 0;
    const totalOpen = curOpen + qtySoldDelta;

    if (qtySoldDelta > 0) {
      bottleDelta = -Math.floor(totalOpen / perBottle);
      nextOpen = totalOpen % perBottle;
    } else if (totalOpen >= 0) {
      nextOpen = totalOpen;
    } else {
      bottleDelta = Math.ceil(Math.abs(totalOpen) / perBottle);
      nextOpen = ((totalOpen % perBottle) + perBottle) % perBottle;
    }

    if (parentBp) {
      await tx.branchProduct.update({
        where: { id: parentBp.id },
        data: {
          stock: curStock + bottleDelta,
          openPortions: nextOpen,
        },
      });
    } else if (product.parentProduct) {
      await tx.branchProduct.create({
        data: {
          tenantId,
          branchId,
          productId: product.parentProductId,
          stock: curStock + bottleDelta,
          openPortions: nextOpen,
          minStock: product.parentProduct.minStock,
          isActive: product.parentProduct.isActive,
          stationId: fallbackStationId,
        },
      });
    }
    return;
  }

  // 3. Standard single unit product
  if (product.trackInventory) {
    await adjustBranchStock(
      tx,
      tenantId,
      branchId,
      product.id,
      -qtySoldDelta,
      fallbackStationId,
      {
        stock: product.stock,
        minStock: product.minStock,
        isActive: product.isActive,
      },
    );
  }
}
