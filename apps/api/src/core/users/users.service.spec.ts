import { describe, expect, it, vi } from "vitest";
import { ConflictException } from "@nestjs/common";
import { UsersService } from "./users.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuditService } from "../audit/audit.service";

interface UserRow {
  id: string;
  tenantId: string;
  name: string;
  username: string;
  role: string;
  allBranches: boolean;
  isActive: boolean;
  pinHash: string | null;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
  branches?: { branch: { id: string; name: string; code: string; city: string } }[];
}

function createHarness(options?: { otherActiveOwners?: number }) {
  const owner: UserRow = {
    id: "user-owner",
    tenantId: "tenant-1",
    name: "Administrador",
    username: "admin",
    role: "OWNER",
    allBranches: true,
    isActive: true,
    pinHash: "pin-hash",
    passwordHash: "password-hash",
    createdAt: new Date("2026-12-01T12:00:00.000Z"),
    updatedAt: new Date("2026-12-01T12:00:00.000Z"),
    branches: [],
  };

  let latestUser = { ...owner };

  const user = {
    findFirst: vi.fn().mockResolvedValue(owner),
    findUnique: vi.fn().mockResolvedValue(owner),
    findUniqueOrThrow: vi.fn().mockImplementation(() => Promise.resolve(latestUser)),
    findMany: vi.fn().mockResolvedValue([owner]),
    count: vi.fn().mockResolvedValue(options?.otherActiveOwners ?? 0),
    update: vi.fn().mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => {
        latestUser = { ...owner, ...data };
        return Promise.resolve(latestUser);
      },
    ),
  };

  const userBranch = {
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    create: vi.fn().mockResolvedValue({}),
  };

  const tx = { user, userBranch };

  const prisma = {
    ...tx,
    branch: {
      findFirst: vi.fn().mockResolvedValue({ id: "branch-1" }),
      findMany: vi.fn().mockResolvedValue([{ id: "branch-1" }]),
    },
    $transaction: vi.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    ),
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
  };

  const audit = { log: vi.fn().mockResolvedValue(undefined) };

  const service = new UsersService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  return { service, prisma, audit };
}

describe("UsersService.update - protección del último OWNER", () => {
  it("impide desactivar al único OWNER activo", async () => {
    const { service, prisma } = createHarness({ otherActiveOwners: 0 });

    await expect(
      service.update("tenant-1", "actor-1", "user-owner", { isActive: false }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("impide degradar el rol del único OWNER activo", async () => {
    const { service, prisma } = createHarness({ otherActiveOwners: 0 });

    await expect(
      service.update("tenant-1", "actor-1", "user-owner", { role: "CASHIER" }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("permite desactivar un OWNER cuando existe otro administrador activo", async () => {
    const { service, prisma } = createHarness({ otherActiveOwners: 1 });

    const result = await service.update("tenant-1", "actor-1", "user-owner", {
      isActive: false,
    });

    expect(prisma.user.update).toHaveBeenCalled();
    expect(result.isActive).toBe(false);
  });

  it("nunca expone hashes al listar usuarios", async () => {
    const { service } = createHarness();

    const users = await service.findAll("tenant-1");

    expect(users).toHaveLength(1);
    expect(users[0]).not.toHaveProperty("passwordHash");
    expect(users[0]).not.toHaveProperty("pinHash");
    expect(users[0]).toMatchObject({ hasPin: true });
  });
});
