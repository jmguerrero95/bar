import { BadRequestException, ConflictException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { BarInventoryService } from "./bar-inventory.service";
import { BottleKeepService } from "./bottle-keep.service";
import { TipsService } from "./tips.service";

const TENANT_ID = "tenant-1";
const BRANCH_ID = "branch-1";
const USER_ID = "user-1";

describe("V4.5 Operations Services", () => {
  it("transfers stock from central warehouse to bar station and rejects insufficient stock", async () => {
    let warehouseStock = 24;
    let barStock = 0;

    const tx = {
      product: {
        findFirst: vi.fn().mockResolvedValue({
          id: "prod-1",
          name: "Aguardiente",
          stock: warehouseStock,
          minStock: 2,
          trackInventory: true,
        }),
      },
      station: {
        findFirst: vi.fn().mockResolvedValue({ id: "st-vip" }),
      },
      branchProduct: {
        findUnique: vi.fn().mockImplementation(async () => ({
          id: "bp-1",
          stock: warehouseStock,
        })),
        update: vi.fn().mockImplementation(async ({ data }: { data: { stock: { decrement: number } } }) => {
          warehouseStock -= data.stock.decrement;
          return {};
        }),
      },
      stationStock: {
        upsert: vi.fn().mockImplementation(async ({ create }: { create: { stock: number } }) => {
          barStock += create.stock;
          return {};
        }),
      },
      stockTransfer: {
        create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "tr-1",
          ...data,
        })),
      },
    };

    const prisma = {
      $transaction: vi.fn().mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
    };
    const realtime = { emitToBranch: vi.fn() };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };

    const service = new BarInventoryService(
      prisma as never,
      realtime as never,
      audit as never,
    );

    const res = await service.transferStock(TENANT_ID, BRANCH_ID, USER_ID, {
      productId: "prod-1",
      fromStationId: null,
      toStationId: "st-vip",
      quantity: 10,
    });

    expect(res.quantity).toBe(10);
    expect(warehouseStock).toBe(14);
    expect(barStock).toBe(10);

    await expect(
      service.transferStock(TENANT_ID, BRANCH_ID, USER_ID, {
        productId: "prod-1",
        fromStationId: null,
        toStationId: "st-vip",
        quantity: 20,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it("retrieves stored BottleKeep once and rejects duplicate or expired bottles", async () => {
    let status: "STORED" | "RETRIEVED" | "EXPIRED" = "STORED";
    let expiresAt = new Date(Date.now() + 86_400_000);

    const tx = {
      bottleKeep: {
        findFirst: vi.fn().mockImplementation(async () => ({
          id: "bk-1",
          code: "BK-ABC123",
          customerName: "Juan",
          status,
          expiresAt,
          product: { name: "Buchanan's 12" },
        })),
        update: vi.fn().mockImplementation(async ({ data }: { data: { status: "RETRIEVED" | "EXPIRED" } }) => {
          status = data.status;
          return {
            id: "bk-1",
            code: "BK-ABC123",
            customerName: "Juan",
            status,
          };
        }),
      },
    };

    const prisma = {
      $transaction: vi.fn().mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
    };
    const realtime = { emitToBranch: vi.fn() };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };

    const service = new BottleKeepService(
      prisma as never,
      realtime as never,
      audit as never,
    );

    const retrieved = await service.retrieve(TENANT_ID, BRANCH_ID, USER_ID, "bk-1");
    expect(retrieved.status).toBe("RETRIEVED");

    await expect(
      service.retrieve(TENANT_ID, BRANCH_ID, USER_ID, "bk-1"),
    ).rejects.toThrow(ConflictException);

    status = "STORED";
    expiresAt = new Date(Date.now() - 86_400_000);
    await expect(
      service.retrieve(TENANT_ID, BRANCH_ID, USER_ID, "bk-1"),
    ).rejects.toThrow(BadRequestException);
  });

  it("splits tip pool with exact COP conservation across waiters, bartenders, cashiers & house", async () => {
    const prisma = {
      branch: {
        findFirst: vi.fn().mockResolvedValue({
          tipPoolEnabled: true,
          tipWaiterPct: 60,
          tipBartenderPct: 25,
          tipCashierPct: 10,
          tipHousePct: 5,
        }),
      },
      order: {
        findMany: vi.fn().mockResolvedValue([
          {
            waiterId: "w-1",
            tipCop: 100001,
            waiter: { id: "w-1", name: "Mesero 1", role: "WAITER" },
          },
        ]),
      },
      user: {
        findMany: vi.fn().mockResolvedValue([
          { id: "w-1", name: "Mesero 1", role: "WAITER" },
          { id: "w-2", name: "Mesero 2", role: "WAITER" },
          { id: "b-1", name: "Bartender 1", role: "BARTENDER" },
          { id: "c-1", name: "Cajero 1", role: "CASHIER" },
        ]),
      },
    };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };

    const service = new TipsService(prisma as never, audit as never);
    const settlement = await service.getSettlement(TENANT_ID, BRANCH_ID, "2026-12-04", "2026-12-04");

    const sumStaffPools = settlement.staff.reduce((s, r) => s + r.poolShareCop, 0);
    expect(sumStaffPools + settlement.summary.houseShareCop).toBe(100001);
    expect(settlement.summary.waiterPoolCop).toBe(60001);
    expect(settlement.summary.bartenderPoolCop).toBe(25000);
    expect(settlement.summary.cashierPoolCop).toBe(10000);
    expect(settlement.summary.houseShareCop).toBe(5000);
  });
});
