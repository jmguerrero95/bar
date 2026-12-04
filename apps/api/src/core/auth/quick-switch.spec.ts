import { describe, expect, it, vi, beforeEach } from "vitest";
import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { AuthService } from "./auth.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { JwtService } from "@nestjs/jwt";
import type { AuditService } from "../audit/audit.service";
import * as bcrypt from "bcrypt";

vi.mock("bcrypt", () => ({
  compare: vi.fn(),
  hash: vi.fn(),
}));

describe("AuthService.quickSwitch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const activeTenant = {
    id: "tenant-1",
    name: "Club La 33",
    slug: "club-33",
    planType: "MEDIUM",
    status: "ACTIVE",
    subscriptionEndsAt: null,
    maxBranches: 1,
    maxDevices: 10,
    maxStations: 3,
    dianEnabled: false,
    features: { kds: true },
  };

  it("cambia de usuario con PIN rápido válido y valida acceso a sede", async () => {
    vi.mocked(bcrypt.compare).mockImplementation(async (pin: string | Buffer, hash: string) =>
      pin === "4589" && hash === "hash-waiter-2",
    );

    const prisma = {
      tenant: { findUnique: vi.fn().mockResolvedValue(activeTenant) },
      user: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "waiter-2",
            tenantId: "tenant-1",
            name: "Camila",
            username: "camila",
            role: "WAITER",
            allBranches: false,
            allZones: false,
            quickPinHash: "hash-waiter-2",
            isActive: true,
          },
        ]),
      },
      userBranch: {
        findMany: vi.fn().mockResolvedValue([
          {
            branch: {
              id: "branch-1",
              name: "Sede Principal",
              code: "principal",
              city: "Medellín",
              isActive: true,
            },
          },
        ]),
      },
      userZone: {
        findMany: vi.fn().mockResolvedValue([
          { zone: { id: "z-2", name: "Palcos", branchId: "branch-1", floorNumber: 2 } },
        ]),
      },
    };
    const jwt = { signAsync: vi.fn().mockResolvedValue("new-jwt-token") };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };

    const service = new AuthService(
      prisma as unknown as PrismaService,
      jwt as unknown as JwtService,
      audit as unknown as AuditService,
    );

    const res = await service.quickSwitch(
      "tenant-1",
      "waiter-1",
      { pin: "4589" },
      "branch-1",
    );

    expect(res.accessToken).toBe("new-jwt-token");
    expect(res.user.name).toBe("Camila");
    expect(res.user.allZones).toBe(false);
    expect(res.user.zones).toHaveLength(1);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "AUTH_QUICK_SWITCH", entityId: "waiter-2" }),
    );
  });

  it("rechaza PIN rápido desconocido con 401", async () => {
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);
    const prisma = {
      tenant: { findUnique: vi.fn().mockResolvedValue(activeTenant) },
      user: { findMany: vi.fn().mockResolvedValue([{ id: "u1", quickPinHash: "h1" }]) },
    };
    const service = new AuthService(
      prisma as unknown as PrismaService,
      { signAsync: vi.fn() } as unknown as JwtService,
    );

    await expect(
      service.quickSwitch("tenant-1", "waiter-1", { pin: "9999" }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("bloquea el cambio si el integrante no tiene acceso a la sede actual", async () => {
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);
    const prisma = {
      tenant: { findUnique: vi.fn().mockResolvedValue(activeTenant) },
      user: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "waiter-other-branch",
            tenantId: "tenant-1",
            name: "Pedro",
            username: "pedro",
            role: "WAITER",
            allBranches: false,
            allZones: true,
            quickPinHash: "hash-pedro",
            isActive: true,
          },
        ]),
      },
      userBranch: {
        findMany: vi.fn().mockResolvedValue([
          {
            branch: {
              id: "branch-other",
              name: "Bogotá",
              code: "bog",
              city: "Bogotá",
              isActive: true,
            },
          },
        ]),
      },
      userZone: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const service = new AuthService(
      prisma as unknown as PrismaService,
      { signAsync: vi.fn() } as unknown as JwtService,
    );

    await expect(
      service.quickSwitch("tenant-1", "waiter-1", { pin: "1122" }, "branch-1"),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
