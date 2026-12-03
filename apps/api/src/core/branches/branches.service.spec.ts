import { describe, expect, it, vi } from "vitest";
import { ConflictException } from "@nestjs/common";
import { BranchesService } from "./branches.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuditService } from "../audit/audit.service";

function createHarness(options?: {
  maxBranches?: number;
  branchCount?: number;
  otherActiveStations?: number;
  openShiftsOnRegister?: number;
  otherActiveRegisters?: number;
}) {
  const tx = {
    tenant: {
      findUnique: vi.fn().mockResolvedValue({
        maxBranches: options?.maxBranches ?? 1,
      }),
    },
    branch: {
      count: vi.fn().mockResolvedValue(options?.branchCount ?? 1),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({
        id: "branch-2",
        tenantId: "tenant-1",
        name: "Sede Laureles",
        code: "laureles",
        city: "Medellín",
        isActive: true,
      }),
    },
    cashRegister: {
      create: vi.fn().mockResolvedValue({ id: "reg-2", name: "Caja Principal" }),
    },
    station: {
      create: vi
        .fn()
        .mockResolvedValueOnce({ id: "st-bar", key: "BAR" })
        .mockResolvedValueOnce({ id: "st-kit", key: "KITCHEN" }),
    },
    table: {
      create: vi.fn().mockResolvedValue({}),
    },
    product: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { id: "prod-1", stationKey: "BAR", minStock: 5, isActive: true },
          { id: "prod-2", stationKey: "KITCHEN", minStock: 3, isActive: true },
        ]),
    },
    branchProduct: {
      create: vi.fn().mockResolvedValue({}),
    },
  };

  const prisma = {
    ...tx,
    branch: {
      ...tx.branch,
      findFirst: vi.fn().mockResolvedValue({ id: "branch-1", tenantId: "tenant-1" }),
    },
    station: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ id: "st-1", tenantId: "tenant-1", branchId: "branch-1" }),
      count: vi.fn().mockResolvedValue(options?.otherActiveStations ?? 0),
      update: vi.fn().mockResolvedValue({}),
    },
    cashRegister: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ id: "reg-1", tenantId: "tenant-1", branchId: "branch-1" }),
      count: vi.fn().mockResolvedValue(options?.otherActiveRegisters ?? 1),
      update: vi.fn().mockResolvedValue({}),
    },
    cashShift: {
      count: vi.fn().mockResolvedValue(options?.openShiftsOnRegister ?? 0),
    },
    $transaction: vi.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    ),
  };

  const audit = { log: vi.fn().mockResolvedValue(undefined) };

  const service = new BranchesService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  return { service, prisma, tx, audit };
}

describe("BranchesService", () => {
  it("bloquea la creación de sede cuando alcanza maxBranches del plan", async () => {
    const { service, tx } = createHarness({ maxBranches: 1, branchCount: 1 });

    await expect(
      service.createBranch("tenant-1", "user-1", true, {
        name: "Sede Norte",
        code: "norte",
        city: "Bogotá",
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(tx.branch.create).not.toHaveBeenCalled();
  });

  it("crea sede con Caja Principal, Barra, Cocina, 6 mesas y catálogo local", async () => {
    const { service, tx } = createHarness({ maxBranches: 3, branchCount: 1 });

    const created = await service.createBranch("tenant-1", "user-1", true, {
      name: "Sede Laureles",
      code: "LAURELES",
      city: "Medellín",
    });

    expect(created.id).toBe("branch-2");
    expect(tx.cashRegister.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ branchId: "branch-2", name: "Caja Principal" }),
      }),
    );
    expect(tx.station.create).toHaveBeenCalledTimes(2);
    expect(tx.table.create).toHaveBeenCalledTimes(6);
    expect(tx.branchProduct.create).toHaveBeenCalledTimes(2);
    expect(tx.branchProduct.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          branchId: "branch-2",
          productId: "prod-2",
          stationId: "st-kit",
        }),
      }),
    );
  });

  it("impide desactivar la última estación activa de la sede", async () => {
    const { service, prisma } = createHarness({ otherActiveStations: 0 });

    await expect(
      service.updateStation("tenant-1", "branch-1", "user-1", "st-1", {
        isActive: false,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.station.update).not.toHaveBeenCalled();
  });

  it("impide desactivar una caja con turno abierto o la última caja activa", async () => {
    const withOpenShift = createHarness({
      openShiftsOnRegister: 1,
      otherActiveRegisters: 1,
    });
    await expect(
      withOpenShift.service.updateRegister(
        "tenant-1",
        "branch-1",
        "user-1",
        "reg-1",
        { isActive: false },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(withOpenShift.prisma.cashRegister.update).not.toHaveBeenCalled();

    const lastActive = createHarness({
      openShiftsOnRegister: 0,
      otherActiveRegisters: 0,
    });
    await expect(
      lastActive.service.updateRegister(
        "tenant-1",
        "branch-1",
        "user-1",
        "reg-1",
        { isActive: false },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(lastActive.prisma.cashRegister.update).not.toHaveBeenCalled();
  });
});
