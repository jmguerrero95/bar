import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PlatformService } from "./platform.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { ConfigService } from "@nestjs/config";
import type { JwtService } from "@nestjs/jwt";
import type { RealtimeGateway } from "../realtime/realtime.gateway";

vi.mock("bcrypt", () => ({
  hash: vi.fn().mockResolvedValue("hashed"),
  compare: vi.fn().mockResolvedValue(true),
}));

function buildService(configValues: Record<string, string> = {}) {
  const prisma = {
    tenant: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    category: {
      create: vi.fn(),
    },
    product: {
      create: vi.fn(),
    },
    table: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  const config = {
    get: vi.fn((key: string) => configValues[key]),
  } as unknown as ConfigService;

  const jwt = {
    signAsync: vi.fn().mockResolvedValue("platform-token"),
  } as unknown as JwtService;

  const realtime = { disconnectTenant: vi.fn() };

  const service = new PlatformService(
    prisma as unknown as PrismaService,
    config,
    jwt,
    realtime as unknown as RealtimeGateway,
  );

  return { service, prisma, config, jwt, realtime };
}

describe("PlatformService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rechaza crear un local con un slug duplicado", async () => {
    const { service, prisma } = buildService();
    prisma.tenant.findUnique.mockResolvedValue({ id: "tenant-existing" });

    await expect(
      service.createTenant({
        name: "Bar Nuevo",
        slug: "la-33",
        planType: "SMALL",
        status: "TRIAL",
        maxDevices: 3,
        maxStations: 1,
        ownerName: "Dueño Nuevo",
        ownerUsername: "dueno-nuevo",
        ownerPassword: "secreto123",
        ownerPin: "1234",
        seedTemplate: true,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(prisma.tenant.create).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("falla al resetear credenciales si el local no tiene dueño activo", async () => {
    const { service, prisma } = buildService();
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(
      service.resetOwnerCredentials("tenant-1", { password: "nueva123" }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("bloquea el login de plataforma en producción con contraseña insegura", async () => {
    const { service } = buildService({
      NODE_ENV: "production",
      SUPER_ADMIN_USERNAME: "superadmin",
      SUPER_ADMIN_PASSWORD: "corta",
    });

    await expect(
      service.login({ username: "superadmin", password: "corta" }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it("firma un token de plataforma con credenciales válidas", async () => {
    const { service, jwt } = buildService({
      NODE_ENV: "production",
      SUPER_ADMIN_USERNAME: "superadmin",
      SUPER_ADMIN_PASSWORD: "una-clave-muy-segura-2026",
    });

    const result = await service.login({
      username: "superadmin",
      password: "una-clave-muy-segura-2026",
    });

    expect(result.accessToken).toBe("platform-token");
    expect(result.user).toEqual({ username: "superadmin", role: "SUPER_ADMIN" });
    expect(jwt.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        role: "SUPER_ADMIN",
        isPlatformAdmin: true,
      }),
      expect.objectContaining({ expiresIn: "12h" }),
    );
  });

  it("expulsa las sesiones WebSocket al suspender un local", async () => {
    const { service, prisma, realtime } = buildService();
    prisma.tenant.findUnique.mockResolvedValue({
      id: "tenant-1",
      name: "La 33",
      status: "ACTIVE",
    });
    prisma.tenant.update.mockResolvedValue({
      id: "tenant-1",
      name: "La 33",
      status: "SUSPENDED",
    });

    const result = await service.updateTenant("tenant-1", {
      status: "SUSPENDED",
    });

    expect(result).toEqual(
      expect.objectContaining({ id: "tenant-1", status: "SUSPENDED" }),
    );
    expect(realtime.disconnectTenant).toHaveBeenCalledWith("tenant-1");
  });

  it("no expulsa sesiones al actualizar un local sin suspenderlo", async () => {
    const { service, prisma, realtime } = buildService();
    prisma.tenant.findUnique.mockResolvedValue({
      id: "tenant-1",
      name: "La 33",
      status: "ACTIVE",
    });
    prisma.tenant.update.mockResolvedValue({
      id: "tenant-1",
      name: "La 33",
      status: "ACTIVE",
    });

    await service.updateTenant("tenant-1", { name: "La 33 Bar" });

    expect(realtime.disconnectTenant).not.toHaveBeenCalled();
  });
});
