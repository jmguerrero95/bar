import { describe, expect, it, vi } from "vitest";
import { ConflictException } from "@nestjs/common";
import { KdsService } from "./kds.service";
import type { PrismaService } from "../../core/prisma/prisma.service";
import type { RealtimeGateway } from "../../core/realtime/realtime.gateway";

describe("KdsService", () => {
  it("prevents VOIDED item or closed order from being marked READY", async () => {
    const prisma = {
      orderItem: {
        findFirst: vi.fn().mockResolvedValue({
          id: "item-void",
          orderId: "ord-1",
          roundNumber: 1,
          status: "VOIDED",
          order: { waiterId: "w-1", status: "OPEN", table: { name: "Mesa 1" } },
        }),
        updateMany: vi.fn(),
      },
    };
    const realtime = { emitToBranch: vi.fn() };
    const service = new KdsService(
      prisma as unknown as PrismaService,
      realtime as unknown as RealtimeGateway,
    );

    await expect(
      service.markReady("tenant-1", "branch-1", "item-void"),
    ).rejects.toThrow(ConflictException);
    expect(prisma.orderItem.updateMany).not.toHaveBeenCalled();
    expect(realtime.emitToBranch).not.toHaveBeenCalled();
  });

  it("marks PENDING item on OPEN order via conditional updateMany", async () => {
    const prisma = {
      orderItem: {
        findFirst: vi.fn().mockResolvedValue({
          id: "item-1",
          orderId: "ord-1",
          roundNumber: 2,
          status: "PENDING",
          order: { waiterId: "w-1", status: "OPEN", table: { name: "Palco 1" } },
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const realtime = { emitToBranch: vi.fn() };
    const service = new KdsService(
      prisma as unknown as PrismaService,
      realtime as unknown as RealtimeGateway,
    );

    const res = await service.markReady("tenant-1", "branch-1", "item-1");
    expect(res).toEqual({ success: true });
    expect(prisma.orderItem.updateMany).toHaveBeenCalledWith({
      where: {
        id: "item-1",
        tenantId: "tenant-1",
        branchId: "branch-1",
        status: "PENDING",
        order: { status: "OPEN" },
      },
      data: expect.objectContaining({ status: "READY" }),
    });
    expect(realtime.emitToBranch).toHaveBeenCalledTimes(1);
  });
});
