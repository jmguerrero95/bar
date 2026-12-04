import { describe, expect, it, vi, beforeEach } from "vitest";
import { ConflictException } from "@nestjs/common";
import { TablesService } from "./tables.service";
import type { PrismaService } from "../../core/prisma/prisma.service";
import type { RealtimeGateway } from "../../core/realtime/realtime.gateway";
import type { AuditService } from "../../core/audit/audit.service";

describe("TablesService V3.5 — Grupos Físicos y Zonas de Mesero", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filtra mesas por UserZone cuando un mesero tiene allZones=false", async () => {
    const prisma = {
      userZone: {
        findMany: vi.fn().mockResolvedValue([{ zoneId: "zone-vip" }]),
      },
      table: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "t-vip-1",
            name: "Palco 1",
            number: 10,
            capacity: 8,
            status: "FREE",
            zone: "Palcos VIP",
            zoneId: "zone-vip",
            posX: 1,
            posY: 1,
            width: 2,
            height: 2,
            shape: "VIP_BOOTH",
            isVip: true,
            minConsumptionCop: 1500000,
            depositCop: 300000,
            zoneRef: { id: "zone-vip", name: "Palcos VIP", floorNumber: 2, color: "#A855F7" },
            tableGroup: null,
            orders: [],
          },
        ]),
      },
    };
    const realtime = { emitToBranch: vi.fn() };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };

    const service = new TablesService(
      prisma as unknown as PrismaService,
      realtime as unknown as RealtimeGateway,
      audit as unknown as AuditService,
    );

    const rows = await service.findAll(
      "tenant-1",
      "branch-1",
      { id: "waiter-1", role: "WAITER", allZones: false },
      false,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].floorNumber).toBe(2);
    expect(prisma.table.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          zoneId: { in: ["zone-vip"] },
        }),
      }),
    );
  });

  it("une dos mesas en TableGroup físico y las marca OCCUPIED", async () => {
    const t4 = {
      id: "t-4",
      name: "Mesa 4",
      number: 4,
      isVip: false,
      minConsumptionCop: 0,
      tableGroupId: null,
    };
    const t5 = {
      id: "t-5",
      name: "Mesa 5",
      number: 5,
      isVip: false,
      minConsumptionCop: 0,
      tableGroupId: null,
    };
    const tx = {
      table: {
        findMany: vi.fn().mockResolvedValue([t4, t5]),
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
      order: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn().mockResolvedValue({
          id: "order-grp-1",
          tableId: "t-4",
          discountCop: 0,
          tipCop: 0,
          minConsumptionCop: 0,
          subtotalCop: 0,
          totalCop: 0,
          paidCop: 0,
          status: "OPEN",
        }),
        update: vi.fn().mockResolvedValue({
          id: "order-grp-1",
          tableId: "t-4",
          tableGroupId: "grp-1",
          subtotalCop: 0,
          discountCop: 0,
          tipCop: 0,
          totalCop: 0,
          paidCop: 0,
          status: "OPEN",
        }),
      },
      cashShift: {
        findFirst: vi.fn().mockResolvedValue({ id: "shift-1", status: "OPEN" }),
      },
      tableGroup: {
        create: vi.fn().mockResolvedValue({
          id: "grp-1",
          name: "Grupo 4+5",
          primaryTableId: "t-4",
          status: "ACTIVE",
        }),
      },
      orderItem: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn(),
      },
      payment: {
        aggregate: vi.fn().mockResolvedValue({ _sum: { amountCop: 0 } }),
        updateMany: vi.fn(),
      },
      coverRedemption: { updateMany: vi.fn() },
      voidLog: { updateMany: vi.fn() },
    };

    const prisma = {
      $transaction: vi.fn(
        async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      ),
    };
    const realtime = { emitToBranch: vi.fn() };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };

    const service = new TablesService(
      prisma as unknown as PrismaService,
      realtime as unknown as RealtimeGateway,
      audit as unknown as AuditService,
    );

    const res = await service.joinGroup("tenant-1", "branch-1", "waiter-1", {
      primaryTableId: "t-4",
      tableIds: ["t-4", "t-5"],
    });

    expect(res.group.id).toBe("grp-1");
    expect(tx.table.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t-4", "t-5"] }, tenantId: "tenant-1", branchId: "branch-1" },
      data: { status: "OCCUPIED", tableGroupId: "grp-1" },
    });
    expect(realtime.emitToBranch).toHaveBeenCalledWith(
      "tenant-1",
      "branch-1",
      "table:updated",
      expect.objectContaining({ tableId: "t-5", status: "OCCUPIED" }),
    );
  });

  it("impide separar la mesa ancla mientras queden 3 o más mesas en el grupo", async () => {
    const tx = {
      tableGroup: {
        findFirst: vi.fn().mockResolvedValue({
          id: "grp-1",
          primaryTableId: "t-1",
          status: "ACTIVE",
          tables: [
            { id: "t-1", number: 1 },
            { id: "t-2", number: 2 },
            { id: "t-3", number: 3 },
          ],
        }),
      },
    };
    const prisma = {
      $transaction: vi.fn(
        async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      ),
    };
    const service = new TablesService(
      prisma as unknown as PrismaService,
      { emitToBranch: vi.fn() } as unknown as RealtimeGateway,
      { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditService,
    );

    await expect(
      service.detachFromGroup("tenant-1", "branch-1", "waiter-1", "grp-1", {
        tableId: "t-1",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
