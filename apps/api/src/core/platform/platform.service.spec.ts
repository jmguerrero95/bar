import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { resolveTenantFeatures } from "@app/shared";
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
        businessMode: "BAR_LOCAL",
        planType: "SMALL",
        status: "TRIAL",
        maxDevices: 3,
        maxStations: 1,
        maxBranches: 1,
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

  it("resuelve módulos por plan (incluyendo NIGHTCLUB y CUSTOM) y respeta sobrescrituras explícitas", () => {
    const smallDefaults = resolveTenantFeatures("SMALL", null);
    expect(smallDefaults).toEqual({
      kds: true,
      inventory: false,
      nightclub: false,
      printers: false,
      telegram: false,
      dian: false,
      multiBranch: false,
      events: false,
      reservations: true,
      bottleKeep: false,
      barTransfers: false,
      happyHour: true,
    });

    const mediumWithDian = resolveTenantFeatures("MEDIUM", { telegram: false }, { dianEnabled: true });
    expect(mediumWithDian.nightclub).toBe(false);
    expect(mediumWithDian.inventory).toBe(true);
    expect(mediumWithDian.events).toBe(true);
    expect(mediumWithDian.telegram).toBe(false);
    expect(mediumWithDian.dian).toBe(true);

    const nightclubDefaults = resolveTenantFeatures("NIGHTCLUB", null);
    expect(nightclubDefaults.nightclub).toBe(true);
    expect(nightclubDefaults.events).toBe(true);
    expect(nightclubDefaults.bottleKeep).toBe(true);

    const customOverridden = resolveTenantFeatures("CUSTOM", { nightclub: true, dian: true });
    expect(customOverridden.nightclub).toBe(true);
    expect(customOverridden.dian).toBe(true);
  });

  it("crea un local modalidad NIGHTCLUB con ciudad, palcos VIP y módulos resueltos", async () => {
    const { service, prisma } = buildService();
    prisma.tenant.findUnique.mockResolvedValue(null);

    const createdTables: { name: string; isVip?: boolean; minConsumptionCop?: number }[] = [];
    const createdStations: { key: string; name: string }[] = [];
    let branchPayload: Record<string, unknown> | null = null;
    let tenantPayload: Record<string, unknown> | null = null;

    prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        tenant: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
            tenantPayload = data;
            return { id: "tenant-vip", ...data };
          }),
        },
        branch: {
          create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
            branchPayload = data;
            return { id: "branch-1", ...data };
          }),
        },
        cashRegister: { create: vi.fn().mockResolvedValue({ id: "reg-1" }) },
        station: {
          create: vi.fn().mockImplementation(async ({ data }: { data: { key: string; name: string } }) => {
            createdStations.push({ key: data.key, name: data.name });
            return { id: `st-${data.key}`, ...data };
          }),
        },
        user: {
          create: vi.fn().mockResolvedValue({
            id: "owner-1",
            name: "Sofía",
            username: "sofia-vip",
            role: "OWNER",
          }),
        },
        userBranch: { create: vi.fn().mockResolvedValue({ id: "ub-1" }) },
        table: {
          create: vi.fn().mockImplementation(async ({ data }: { data: { name: string; isVip?: boolean; minConsumptionCop?: number } }) => {
            createdTables.push({
              name: data.name,
              isVip: data.isVip,
              minConsumptionCop: data.minConsumptionCop,
            });
            return { id: `tbl-${createdTables.length}`, ...data };
          }),
        },
        category: { create: vi.fn().mockResolvedValue({ id: "cat-1" }) },
        product: { create: vi.fn().mockResolvedValue({ id: "prod-1" }) },
        branchProduct: { create: vi.fn().mockResolvedValue({ id: "bp-1" }) },
      };
      return cb(tx);
    });

    await service.createTenant({
      name: "Club Élite 93",
      slug: "club-elite-93",
      businessMode: "NIGHTCLUB",
      planType: "NIGHTCLUB",
      status: "ACTIVE",
      maxDevices: 12,
      maxStations: 3,
      maxBranches: 1,
      branchName: "Sede Zona T",
      branchCity: "Bogotá",
      branchAddress: "Calle 93 #12-10",
      ownerName: "Sofía",
      ownerUsername: "sofia-vip",
      ownerPassword: "clave-segura",
      ownerPin: "4321",
      seedTemplate: true,
    });

    expect(branchPayload).toEqual(
      expect.objectContaining({
        name: "Sede Zona T",
        city: "Bogotá",
        address: "Calle 93 #12-10",
      }),
    );
    expect(tenantPayload).toEqual(
      expect.objectContaining({
        planType: "NIGHTCLUB",
        monthlyPriceCop: 449000,
        features: expect.objectContaining({
          nightclub: true,
          inventory: true,
          kds: true,
          multiBranch: false,
        }),
      }),
    );
    expect(createdStations.map((s) => s.key)).toEqual(["BAR", "VIP", "KITCHEN"]);
    expect(createdTables.some((t) => t.isVip === true && t.minConsumptionCop === 1200000)).toBe(true);
  });

  it("calcula MRR activo, ARR, potencial trial, vencimientos y recaudo del mes en getPlatformMetrics", async () => {
    const now = Date.now();
    const prisma = {
      tenant: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "t-1",
            status: "ACTIVE",
            planType: "SMALL",
            monthlyPriceCop: 0, // falls back to 149,000
            subscriptionEndsAt: new Date(now + 3 * 86_400_000), // expiring soon
          },
          {
            id: "t-2",
            status: "ACTIVE",
            planType: "CUSTOM",
            monthlyPriceCop: 520000,
            subscriptionEndsAt: new Date(now - 86_400_000), // expired
          },
          {
            id: "t-3",
            status: "TRIAL",
            planType: "NIGHTCLUB",
            monthlyPriceCop: 449000,
            subscriptionEndsAt: new Date(now + 14 * 86_400_000),
          },
        ]),
      },
      subscriptionPayment: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ amountCop: 520000 }, { amountCop: 149000 }])
          .mockResolvedValueOnce([]),
      },
    };

    const config = { get: vi.fn() } as unknown as ConfigService;
    const jwt = { signAsync: vi.fn() } as unknown as JwtService;
    const realtime = { disconnectTenant: vi.fn() } as unknown as RealtimeGateway;
    const service = new PlatformService(prisma as never, config, jwt, realtime);

    const metrics = await service.getPlatformMetrics();
    expect(metrics.mrrCop).toBe(149000 + 520000);
    expect(metrics.arrCop).toBe((149000 + 520000) * 12);
    expect(metrics.potentialTrialMrrCop).toBe(449000);
    expect(metrics.collectedThisMonthCop).toBe(669000);
    expect(metrics.expiringSoonCount).toBe(1);
    expect(metrics.expiredCount).toBe(1);
    expect(metrics.byPlan).toHaveLength(5);
  });

  it("registra pago de suscripción, extiende fecha vigente y reactiva local suspendido", async () => {
    const futureExpiry = new Date("2026-12-20T23:59:59.000Z");
    let updatedTenantData: Record<string, unknown> | null = null;

    const tx = {
      tenant: {
        findUnique: vi.fn().mockResolvedValue({
          id: "t-1",
          status: "SUSPENDED",
          subscriptionEndsAt: futureExpiry,
        }),
        update: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
          updatedTenantData = data;
          return { id: "t-1", ...data };
        }),
      },
      subscriptionPayment: {
        create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "subp-1",
          ...data,
        })),
      },
    };

    const prisma = {
      $transaction: vi.fn().mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
    };
    const config = { get: vi.fn() } as unknown as ConfigService;
    const jwt = { signAsync: vi.fn() } as unknown as JwtService;
    const realtime = { disconnectTenant: vi.fn() } as unknown as RealtimeGateway;
    const service = new PlatformService(prisma as never, config, jwt, realtime);

    const result = await service.recordTenantPayment("t-1", "superadmin", {
      amountCop: 289000,
      periodDays: 30,
      method: "TRANSFER",
      reference: "NEQ-1002",
      paidAt: "2026-12-04T15:00:00.000Z",
      activateTenant: true,
      extendSubscription: true,
    });

    expect(result.payment.amountCop).toBe(289000);
    expect(result.payment.recordedBy).toBe("superadmin");
    expect(updatedTenantData).toEqual(
      expect.objectContaining({
        status: "ACTIVE",
        subscriptionEndsAt: new Date(futureExpiry.getTime() + 30 * 86_400_000),
      }),
    );
  });
});
