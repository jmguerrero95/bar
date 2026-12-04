import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcrypt";
import * as crypto from "crypto";
import {
  PLAN_CATALOG,
  PlanTypeValues,
  resolveEffectiveMonthlyPriceCop,
  resolveTenantFeatures,
  type BusinessMode,
  type PlanType,
} from "@app/shared";
import { todayBogota } from "../utils/bogota-date.util";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import { PrintAgentGateway } from "../realtime/print-agent.gateway";
import { AuditService } from "../audit/audit.service";
import { MatiasClient } from "../dian/matias.client";
import { decryptSecret, encryptSecret, maskSecret } from "../dian/crypto.util";
import { getDataEncryptionKey } from "../config/env-security.util";
import {
  PlatformLoginDto,
  CreateTenantDto,
  UpdateTenantDto,
  ResetOwnerCredentialsDto,
  UpdateTenantDianConfigDto,
  RecordSubscriptionPaymentDto,
} from "./platform.dto";

const INSECURE_SUPER_ADMIN_PASSWORD = "change-me-super-admin-password";

const TEMPLATE_CATALOG: {
  category: string;
  products: {
    name: string;
    priceCop: number;
    costCop: number;
    trackInventory?: boolean;
    trackBottleCount?: boolean;
    stock?: number;
    minStock?: number;
    sendToKds?: boolean;
    stationKey?: string;
    modes?: BusinessMode[];
  }[];
}[] = [
  {
    category: "Cervezas",
    products: [
      { name: "Poker", priceCop: 5000, costCop: 2400, stock: 48 },
      { name: "Águila Light", priceCop: 5500, costCop: 2600, stock: 48 },
      { name: "Club Colombia Dorada", priceCop: 6500, costCop: 3100, stock: 24 },
      { name: "Corona", priceCop: 9000, costCop: 4300, stock: 24 },
    ],
  },
  {
    category: "Cubetas",
    products: [
      { name: "Cubeta x6 Poker", priceCop: 28000, costCop: 14400, stock: 8 },
      { name: "Cubeta x6 Club Colombia", priceCop: 36000, costCop: 18600, stock: 6 },
      { name: "Cubeta x10 Corona VIP", priceCop: 85000, costCop: 43000, stock: 6, stationKey: "VIP", modes: ["NIGHTCLUB", "FRANCHISE"] },
    ],
  },
  {
    category: "Botellas",
    products: [
      { name: "Aguardiente Antioqueño 750ml", priceCop: 75000, costCop: 34000, stock: 10, trackBottleCount: true },
      { name: "Ron Viejo de Caldas 750ml", priceCop: 85000, costCop: 38000, stock: 8, trackBottleCount: true },
      { name: "Buchanan's 12 Años 750ml", priceCop: 280000, costCop: 145000, stock: 6, trackBottleCount: true, stationKey: "VIP", modes: ["NIGHTCLUB", "FRANCHISE"] },
    ],
  },
  {
    category: "Tragos y Cocteles",
    products: [
      { name: "Shot Aguardiente", priceCop: 5000, costCop: 2000, trackInventory: false, sendToKds: false },
      { name: "Trago Ron", priceCop: 8000, costCop: 3000, trackInventory: false, sendToKds: false },
      { name: "Gin Tonic Clásico", priceCop: 26000, costCop: 9500, trackInventory: false, sendToKds: true, modes: ["GASTROBAR", "NIGHTCLUB", "FRANCHISE"] },
    ],
  },
  {
    category: "Snacks y Cocina",
    products: [
      { name: "Papas de Limón", priceCop: 4000, costCop: 1800, stock: 20 },
      { name: "Maní Salado", priceCop: 3500, costCop: 1500, stock: 20 },
      { name: "Picada Pequeña", priceCop: 25000, costCop: 11000, stock: 10, stationKey: "KITCHEN", modes: ["BAR_LOCAL", "GASTROBAR", "FRANCHISE"] },
      { name: "Hamburguesa Artesanal", priceCop: 28000, costCop: 12000, stock: 15, stationKey: "KITCHEN", modes: ["GASTROBAR", "FRANCHISE"] },
      { name: "Alitas BBQ x8", priceCop: 26000, costCop: 11500, stock: 15, stationKey: "KITCHEN", modes: ["GASTROBAR", "FRANCHISE"] },
    ],
  },
];

@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly realtime: RealtimeGateway,
    @Optional() private readonly matias?: MatiasClient,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly printAgent?: PrintAgentGateway,
  ) {}

  private getDianEncryptionKey(): string {
    return getDataEncryptionKey(this.config, "DIAN_ENCRYPTION_KEY");
  }

  private safeEqual(a: string, b: string): boolean {
    const hashA = crypto.createHash("sha256").update(a).digest();
    const hashB = crypto.createHash("sha256").update(b).digest();
    return crypto.timingSafeEqual(hashA, hashB);
  }

  async login(dto: PlatformLoginDto) {
    const nodeEnv = this.config.get<string>("NODE_ENV") ?? "development";
    const username = this.config.get<string>("SUPER_ADMIN_USERNAME") ?? "";
    const password = this.config.get<string>("SUPER_ADMIN_PASSWORD") ?? "";
    const insecure =
      (nodeEnv === "production" ? password.length < 16 : password.length < 12) ||
      password === INSECURE_SUPER_ADMIN_PASSWORD;

    if (!username || !password) {
      throw new ServiceUnavailableException("Acceso Super-Admin no configurado");
    }
    if (nodeEnv === "production" && insecure) {
      throw new ServiceUnavailableException("Acceso Super-Admin no configurado");
    }

    const usernameOk = this.safeEqual(dto.username, username);
    const passwordOk = this.safeEqual(dto.password, password);
    if (!usernameOk || !passwordOk) {
      throw new UnauthorizedException("Credenciales de plataforma inválidas");
    }

    const accessToken = await this.jwt.signAsync(
      {
        sub: "platform-admin",
        username,
        role: "SUPER_ADMIN",
        isPlatformAdmin: true,
      },
      { expiresIn: "12h" },
    );

    return {
      accessToken,
      user: { username, role: "SUPER_ADMIN" },
    };
  }

  async listTenants() {
    const encKey = this.getDianEncryptionKey();
    const tenants = await this.prisma.tenant.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        planType: true,
        maxDevices: true,
        maxStations: true,
        maxBranches: true,
        features: true,
        subscriptionEndsAt: true,
        billingCycle: true,
        monthlyPriceCop: true,
        extraBranchPriceCop: true,
        setupFeeCop: true,
        customPlanLabel: true,
        billingContactName: true,
        billingContactPhone: true,
        billingContactEmail: true,
        commercialNotes: true,
        dianEnabled: true,
        dianEnvironment: true,
        dianApiKey: true,
        dianCompanyId: true,
        dianLegalName: true,
        dianNit: true,
        dianTaxType: true,
        dianTaxRate: true,
        dianPrefix: true,
        dianResolution: true,
        dianResolutionDate: true,
        dianRangeFrom: true,
        dianRangeTo: true,
        dianTechnicalKey: true,
        dianNextNumber: true,
        createdAt: true,
        _count: {
          select: {
            users: true,
            tables: true,
            products: true,
            orders: true,
            branches: true,
          },
        },
        cashShifts: { where: { status: "OPEN" }, select: { id: true }, take: 1 },
      },
    });

    return tenants.map((tenant) => ({
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      planType: tenant.planType,
      maxDevices: tenant.maxDevices,
      maxStations: tenant.maxStations,
      maxBranches: tenant.maxBranches,
      features: resolveTenantFeatures(
        tenant.planType,
        tenant.features as Record<string, unknown> | null,
        { maxBranches: tenant.maxBranches, dianEnabled: tenant.dianEnabled },
      ),
      subscriptionEndsAt: tenant.subscriptionEndsAt,
      billingCycle: tenant.billingCycle,
      monthlyPriceCop: tenant.monthlyPriceCop,
      effectiveMonthlyCop: resolveEffectiveMonthlyPriceCop(
        tenant.planType as PlanType,
        tenant.monthlyPriceCop,
      ),
      extraBranchPriceCop: tenant.extraBranchPriceCop,
      setupFeeCop: tenant.setupFeeCop,
      customPlanLabel: tenant.customPlanLabel,
      billingContactName: tenant.billingContactName,
      billingContactPhone: tenant.billingContactPhone,
      billingContactEmail: tenant.billingContactEmail,
      commercialNotes: tenant.commercialNotes,
      createdAt: tenant.createdAt,
      counts: tenant._count,
      hasOpenShift: tenant.cashShifts.length > 0,
      dianConfig: {
        dianEnabled: tenant.dianEnabled,
        dianEnvironment: tenant.dianEnvironment as "SANDBOX" | "PRODUCTION",
        hasApiKey: Boolean(tenant.dianApiKey),
        maskedApiKey: maskSecret(tenant.dianApiKey, encKey),
        dianCompanyId: tenant.dianCompanyId,
        dianLegalName: tenant.dianLegalName,
        dianNit: tenant.dianNit,
        dianTaxType: tenant.dianTaxType as "ICO" | "IVA" | "EXEMPT",
        dianTaxRate: tenant.dianTaxRate,
        dianPrefix: tenant.dianPrefix,
        dianResolution: tenant.dianResolution,
        dianResolutionDate: tenant.dianResolutionDate?.toISOString() ?? null,
        dianRangeFrom: tenant.dianRangeFrom,
        dianRangeTo: tenant.dianRangeTo,
        hasTechnicalKey: Boolean(tenant.dianTechnicalKey),
        dianNextNumber: tenant.dianNextNumber,
      },
    }));
  }

  async createTenant(dto: CreateTenantDto) {
    const existing = await this.prisma.tenant.findUnique({ where: { slug: dto.slug } });
    if (existing) throw new ConflictException("Ya existe un local con ese slug");

    const passwordHash = await bcrypt.hash(dto.ownerPassword, 10);
    const pinHash = await bcrypt.hash(dto.ownerPin, 10);
    const businessMode: BusinessMode = dto.businessMode ?? "BAR_LOCAL";
    const resolvedFeatures = resolveTenantFeatures(dto.planType, dto.features, {
      maxBranches: dto.maxBranches ?? 1,
      dianEnabled: false,
    });

    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.tenant.findUnique({ where: { slug: dto.slug } });
      if (duplicate) throw new ConflictException("Ya existe un local con ese slug");

      const resolvedMonthlyPriceCop =
        dto.monthlyPriceCop !== undefined
          ? dto.monthlyPriceCop
          : dto.planType === "CUSTOM"
            ? 0
            : (PLAN_CATALOG[dto.planType]?.monthlyPriceCop ?? 0);

      const tenant = await tx.tenant.create({
        data: {
          name: dto.name,
          slug: dto.slug,
          status: dto.status,
          planType: dto.planType,
          maxDevices: dto.maxDevices,
          maxStations: dto.maxStations,
          maxBranches: dto.maxBranches ?? 1,
          subscriptionEndsAt: dto.subscriptionEndsAt
            ? new Date(dto.subscriptionEndsAt)
            : null,
          features: resolvedFeatures,
          billingCycle: dto.billingCycle ?? "MONTHLY",
          monthlyPriceCop: resolvedMonthlyPriceCop,
          extraBranchPriceCop:
            dto.extraBranchPriceCop ??
            PLAN_CATALOG[dto.planType]?.extraBranchPriceCop ??
            0,
          setupFeeCop: dto.setupFeeCop ?? 0,
          customPlanLabel: dto.customPlanLabel?.trim() || null,
          billingContactName: dto.billingContactName?.trim() || null,
          billingContactPhone: dto.billingContactPhone?.trim() || null,
          billingContactEmail: dto.billingContactEmail?.trim() || null,
          commercialNotes: dto.commercialNotes?.trim() || null,
        },
      });

      const branch = await tx.branch.create({
        data: {
          tenantId: tenant.id,
          name: dto.branchName?.trim() || "Sede Principal",
          code: "principal",
          city: dto.branchCity?.trim() || "Principal",
          address: dto.branchAddress?.trim() || null,
          phone: dto.branchPhone?.trim() || null,
          isActive: true,
        },
      });

      await tx.cashRegister.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          name: "Caja Principal",
          isActive: true,
        },
      });

      const barStation = await tx.station.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          name: "Barra Principal",
          key: "BAR",
          sortOrder: 0,
          isActive: true,
        },
      });

      let kitchenStationId = barStation.id;
      let vipStationId = barStation.id;

      if (businessMode === "NIGHTCLUB") {
        const vipStation = await tx.station.create({
          data: {
            tenantId: tenant.id,
            branchId: branch.id,
            name: "Barra VIP",
            key: "VIP",
            sortOrder: 1,
            isActive: true,
          },
        });
        vipStationId = vipStation.id;
        if ((dto.maxStations ?? 1) >= 3) {
          const kitchen = await tx.station.create({
            data: {
              tenantId: tenant.id,
              branchId: branch.id,
              name: "Cocina",
              key: "KITCHEN",
              sortOrder: 2,
              isActive: true,
            },
          });
          kitchenStationId = kitchen.id;
        }
      } else if (
        businessMode === "GASTROBAR" ||
        businessMode === "FRANCHISE" ||
        (dto.maxStations ?? 1) >= 2
      ) {
        const kitchen = await tx.station.create({
          data: {
            tenantId: tenant.id,
            branchId: branch.id,
            name: "Cocina",
            key: "KITCHEN",
            sortOrder: 1,
            isActive: true,
          },
        });
        kitchenStationId = kitchen.id;
      }

      const owner = await tx.user.create({
        data: {
          tenantId: tenant.id,
          name: dto.ownerName,
          username: dto.ownerUsername,
          passwordHash,
          pinHash,
          role: "OWNER",
          allBranches: true,
        },
        select: { id: true, name: true, username: true, role: true },
      });

      await tx.userBranch.create({
        data: {
          tenantId: tenant.id,
          userId: owner.id,
          branchId: branch.id,
        },
      });

      if (dto.seedTemplate) {
        await this.seedTenantTemplate(
          tx,
          tenant.id,
          branch.id,
          barStation.id,
          kitchenStationId,
          vipStationId,
          businessMode,
          resolvedFeatures.inventory,
        );
      }

      return { tenant, owner, branch };
    });
  }

  private async seedTenantTemplate(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    barStationId: string,
    kitchenStationId: string,
    vipStationId: string,
    businessMode: BusinessMode = "BAR_LOCAL",
    trackInventoryDefault = true,
  ) {
    const tables: {
      name: string;
      zone: string;
      capacity: number;
      isVip?: boolean;
      minConsumptionCop?: number;
      depositCop?: number;
    }[] = [];

    if (businessMode === "NIGHTCLUB") {
      for (let i = 1; i <= 6; i++) {
        tables.push({ name: `Mesa ${i}`, zone: "Zona General", capacity: 4 });
      }
      for (let i = 1; i <= 4; i++) {
        tables.push({
          name: `Palco VIP ${i}`,
          zone: "Palcos VIP",
          capacity: 8,
          isVip: true,
          minConsumptionCop: 1200000,
          depositCop: 300000,
        });
      }
      tables.push({ name: "Barra 1", zone: "Barra", capacity: 2 });
    } else if (businessMode === "FRANCHISE") {
      for (let i = 1; i <= 8; i++) {
        tables.push({ name: `Mesa ${i}`, zone: "Salón Principal", capacity: 4 });
      }
      for (let i = 1; i <= 2; i++) {
        tables.push({
          name: `Palco VIP ${i}`,
          zone: "Palcos VIP",
          capacity: 8,
          isVip: true,
          minConsumptionCop: 1000000,
          depositCop: 250000,
        });
      }
      tables.push({ name: "Barra 1", zone: "Barra", capacity: 2 });
    } else if (businessMode === "GASTROBAR") {
      for (let i = 1; i <= 6; i++) {
        tables.push({ name: `Mesa ${i}`, zone: "Salón Principal", capacity: 4 });
      }
      for (let i = 7; i <= 10; i++) {
        tables.push({ name: `Terraza ${i - 6}`, zone: "Terraza", capacity: 4 });
      }
      tables.push({ name: "Barra 1", zone: "Barra", capacity: 2 });
    } else {
      for (let i = 1; i <= 8; i++) {
        tables.push({ name: `Mesa ${i}`, zone: "Salón Principal", capacity: 4 });
      }
      tables.push({ name: "Barra 1", zone: "Barra", capacity: 2 });
      tables.push({ name: "Barra 2", zone: "Barra", capacity: 2 });
    }

    let tableNumber = 1;
    for (const table of tables) {
      await tx.table.create({
        data: {
          tenantId,
          branchId,
          name: table.name,
          number: tableNumber++,
          zone: table.zone,
          capacity: table.capacity,
          isVip: table.isVip ?? false,
          minConsumptionCop: table.minConsumptionCop ?? 0,
          depositCop: table.depositCop ?? 0,
          status: "FREE",
          isActive: true,
        },
      });
    }

    let sortOrder = 0;
    for (const group of TEMPLATE_CATALOG) {
      const groupProducts = group.products.filter(
        (p) => !p.modes || p.modes.includes(businessMode),
      );
      if (groupProducts.length === 0) continue;

      const category = await tx.category.create({
        data: { tenantId, name: group.category, sortOrder: sortOrder++, isActive: true },
      });
      for (const product of groupProducts) {
        const stationKey = product.stationKey ?? "BAR";
        const stationId =
          stationKey === "KITCHEN"
            ? kitchenStationId
            : stationKey === "VIP"
              ? vipStationId
              : barStationId;
        const resolvedStationKey =
          stationKey === "KITCHEN" && kitchenStationId === barStationId
            ? "BAR"
            : stationKey === "VIP" && vipStationId === barStationId
              ? "BAR"
              : stationKey;

        const created = await tx.product.create({
          data: {
            tenantId,
            categoryId: category.id,
            name: product.name,
            priceCop: product.priceCop,
            costCop: product.costCop,
            trackInventory: product.trackInventory ?? trackInventoryDefault,
            trackBottleCount: product.trackBottleCount ?? false,
            stock: product.stock ?? 0,
            minStock: product.minStock ?? 5,
            sendToKds: product.sendToKds ?? true,
            stationKey: resolvedStationKey,
            isActive: true,
          },
        });
        await tx.branchProduct.create({
          data: {
            tenantId,
            branchId,
            productId: created.id,
            stock: product.stock ?? 0,
            minStock: product.minStock ?? 5,
            stationId,
            isActive: true,
          },
        });
      }
    }
  }

  async updateTenant(id: string, dto: UpdateTenantDto) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundException("Local no encontrado");

    const data: Prisma.TenantUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.planType !== undefined) data.planType = dto.planType;
    if (dto.maxDevices !== undefined) data.maxDevices = dto.maxDevices;
    if (dto.maxStations !== undefined) data.maxStations = dto.maxStations;
    if (dto.maxBranches !== undefined) data.maxBranches = dto.maxBranches;
    if (dto.subscriptionEndsAt !== undefined) {
      data.subscriptionEndsAt = dto.subscriptionEndsAt
        ? new Date(dto.subscriptionEndsAt)
        : null;
    }
    if (dto.features !== undefined) data.features = dto.features;
    if (dto.billingCycle !== undefined) data.billingCycle = dto.billingCycle;
    if (dto.monthlyPriceCop !== undefined) data.monthlyPriceCop = dto.monthlyPriceCop;
    if (dto.extraBranchPriceCop !== undefined) {
      data.extraBranchPriceCop = dto.extraBranchPriceCop;
    }
    if (dto.setupFeeCop !== undefined) data.setupFeeCop = dto.setupFeeCop;
    if (dto.customPlanLabel !== undefined) {
      data.customPlanLabel = dto.customPlanLabel?.trim() || null;
    }
    if (dto.billingContactName !== undefined) {
      data.billingContactName = dto.billingContactName?.trim() || null;
    }
    if (dto.billingContactPhone !== undefined) {
      data.billingContactPhone = dto.billingContactPhone?.trim() || null;
    }
    if (dto.billingContactEmail !== undefined) {
      data.billingContactEmail = dto.billingContactEmail?.trim() || null;
    }
    if (dto.commercialNotes !== undefined) {
      data.commercialNotes = dto.commercialNotes?.trim() || null;
    }

    const updated = await this.prisma.tenant.update({ where: { id }, data });

    if (dto.status === "SUSPENDED") {
      this.realtime.disconnectTenant(id);
      if (this.printAgent) {
        const branches = await this.prisma.branch.findMany({
          where: { tenantId: id },
          select: { id: true },
        });
        for (const b of branches) {
          this.printAgent.disconnectBranch(b.id);
        }
      }
    }

    return updated;
  }

  async resetOwnerCredentials(tenantId: string, dto: ResetOwnerCredentialsDto) {
    if (!dto.password && !dto.pin) {
      throw new BadRequestException("Envía una nueva contraseña o un nuevo PIN");
    }

    const owner = await this.prisma.user.findFirst({
      where: { tenantId, role: "OWNER", isActive: true },
      orderBy: { createdAt: "asc" },
    });
    if (!owner) throw new NotFoundException("No hay un dueño activo en este local");

    const data: Prisma.UserUpdateInput = {};
    if (dto.password) data.passwordHash = await bcrypt.hash(dto.password, 10);
    if (dto.pin) data.pinHash = await bcrypt.hash(dto.pin, 10);

    const updated = await this.prisma.user.update({
      where: { id: owner.id },
      data,
      select: { id: true, name: true, username: true },
    });

    return updated;
  }

  async updateDianConfig(tenantId: string, dto: UpdateTenantDianConfigDto) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException("Local no encontrado");

    const encKey = this.getDianEncryptionKey();
    const existingFeatures =
      typeof tenant.features === "object" && tenant.features !== null
        ? (tenant.features as Record<string, boolean>)
        : {};

    const nextTaxRate =
      dto.dianTaxType === "EXEMPT"
        ? 0
        : dto.dianTaxType === "IVA"
          ? dto.dianTaxRate || 19
          : dto.dianTaxRate || 8;

    const data: Prisma.TenantUpdateInput = {
      dianEnabled: dto.dianEnabled,
      dianEnvironment: dto.dianEnvironment,
      dianCompanyId: dto.dianCompanyId !== undefined ? dto.dianCompanyId || null : undefined,
      dianLegalName: dto.dianLegalName !== undefined ? dto.dianLegalName || null : undefined,
      dianNit: dto.dianNit !== undefined ? dto.dianNit || null : undefined,
      dianTaxType: dto.dianTaxType,
      dianTaxRate: nextTaxRate,
      dianPrefix: dto.dianPrefix !== undefined ? dto.dianPrefix || null : undefined,
      dianResolution: dto.dianResolution !== undefined ? dto.dianResolution || null : undefined,
      dianResolutionDate:
        dto.dianResolutionDate !== undefined
          ? dto.dianResolutionDate
            ? new Date(dto.dianResolutionDate)
            : null
          : undefined,
      dianRangeFrom: dto.dianRangeFrom !== undefined ? dto.dianRangeFrom : undefined,
      dianRangeTo: dto.dianRangeTo !== undefined ? dto.dianRangeTo : undefined,
      dianNextNumber: dto.dianNextNumber !== undefined ? dto.dianNextNumber : undefined,
      features: { ...existingFeatures, dian: dto.dianEnabled },
    };

    if (dto.dianApiKey && dto.dianApiKey.trim()) {
      data.dianApiKey = encryptSecret(dto.dianApiKey.trim(), encKey);
    }
    if (dto.dianTechnicalKey && dto.dianTechnicalKey.trim()) {
      data.dianTechnicalKey = encryptSecret(dto.dianTechnicalKey.trim(), encKey);
    }

    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data,
    });

    await this.audit?.log({
      tenantId,
      action: "DIAN_CONFIG_UPDATED",
      entity: "Tenant",
      entityId: tenantId,
      metadata: {
        dianEnabled: updated.dianEnabled,
        dianEnvironment: updated.dianEnvironment,
        dianPrefix: updated.dianPrefix,
        dianResolution: updated.dianResolution,
      },
    });

    return {
      dianEnabled: updated.dianEnabled,
      dianEnvironment: updated.dianEnvironment,
      hasApiKey: Boolean(updated.dianApiKey),
      maskedApiKey: maskSecret(updated.dianApiKey, encKey),
      dianCompanyId: updated.dianCompanyId,
      dianLegalName: updated.dianLegalName,
      dianNit: updated.dianNit,
      dianTaxType: updated.dianTaxType,
      dianTaxRate: updated.dianTaxRate,
      dianPrefix: updated.dianPrefix,
      dianResolution: updated.dianResolution,
      dianResolutionDate: updated.dianResolutionDate?.toISOString() ?? null,
      dianRangeFrom: updated.dianRangeFrom,
      dianRangeTo: updated.dianRangeTo,
      hasTechnicalKey: Boolean(updated.dianTechnicalKey),
      dianNextNumber: updated.dianNextNumber,
    };
  }

  async testDianConnection(tenantId: string, dto: UpdateTenantDianConfigDto) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException("Local no encontrado");

    const encKey = this.getDianEncryptionKey();
    const apiKey = dto.dianApiKey?.trim()
      ? dto.dianApiKey.trim()
      : decryptSecret(tenant.dianApiKey, encKey);

    if (!apiKey) {
      throw new BadRequestException("Ingresa el API Key de MATIAS antes de probar la conexión");
    }

    const client = this.matias ?? new MatiasClient();
    return client.testConnection(
      {
        environment: dto.dianEnvironment ?? (tenant.dianEnvironment as "SANDBOX" | "PRODUCTION"),
        apiKey,
        companyId: dto.dianCompanyId ?? tenant.dianCompanyId,
        prefix: dto.dianPrefix ?? tenant.dianPrefix ?? "POS",
      },
      dto.dianNextNumber ?? tenant.dianNextNumber ?? 1,
    );
  }

  // ==========================================
  // V5.0: SAAS BILLING, MRR & SUBSCRIPTION PAYMENTS
  // ==========================================

  async getPlatformMetrics() {
    const today = todayBogota();
    const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00.000-05:00`);
    const now = new Date();
    const soonThreshold = new Date(now.getTime() + 7 * 86_400_000);

    const hasSubPay =
      typeof (this.prisma as unknown as { subscriptionPayment?: { findMany: unknown } })
        .subscriptionPayment?.findMany === "function";

    const [tenants, monthPayments, recentPayments] = await Promise.all([
      this.prisma.tenant.findMany({
        select: {
          id: true,
          status: true,
          planType: true,
          monthlyPriceCop: true,
          subscriptionEndsAt: true,
        },
      }),
      hasSubPay
        ? this.prisma.subscriptionPayment.findMany({
            where: { paidAt: { gte: monthStart } },
            select: { amountCop: true },
          })
        : Promise.resolve([] as { amountCop: number }[]),
      hasSubPay
        ? this.prisma.subscriptionPayment.findMany({
            orderBy: { paidAt: "desc" },
            take: 15,
            include: {
              tenant: { select: { id: true, name: true, slug: true } },
            },
          })
        : Promise.resolve([]),
    ]);

    const byPlanMap = new Map<
      PlanType,
      { planType: PlanType; count: number; activeCount: number; mrrCop: number }
    >();
    for (const key of PlanTypeValues) {
      byPlanMap.set(key, { planType: key, count: 0, activeCount: 0, mrrCop: 0 });
    }

    let mrrCop = 0;
    let potentialTrialMrrCop = 0;
    let expiringSoonCount = 0;
    let expiredCount = 0;

    for (const t of tenants) {
      const planKey = t.planType as PlanType;
      const monthlyCop = resolveEffectiveMonthlyPriceCop(planKey, t.monthlyPriceCop);
      const bucket = byPlanMap.get(planKey);
      if (bucket) {
        bucket.count += 1;
        if (t.status === "ACTIVE") {
          bucket.activeCount += 1;
          bucket.mrrCop += monthlyCop;
        }
      }

      if (t.status === "ACTIVE") {
        mrrCop += monthlyCop;
      } else if (t.status === "TRIAL") {
        potentialTrialMrrCop += monthlyCop;
      }

      if (t.status !== "SUSPENDED" && t.subscriptionEndsAt) {
        if (t.subscriptionEndsAt < now) expiredCount += 1;
        else if (t.subscriptionEndsAt <= soonThreshold) expiringSoonCount += 1;
      }
    }

    const collectedThisMonthCop = monthPayments.reduce(
      (sum, p) => sum + p.amountCop,
      0,
    );

    return {
      mrrCop,
      arrCop: mrrCop * 12,
      potentialTrialMrrCop,
      collectedThisMonthCop,
      expiringSoonCount,
      expiredCount,
      byPlan: Array.from(byPlanMap.values()),
      recentPayments,
    };
  }

  async listTenantPayments(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true },
    });
    if (!tenant) throw new NotFoundException("Local no encontrado");

    return this.prisma.subscriptionPayment.findMany({
      where: { tenantId },
      orderBy: { paidAt: "desc" },
    });
  }

  async recordTenantPayment(
    tenantId: string,
    adminUsername: string,
    dto: RecordSubscriptionPaymentDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
      });
      if (!tenant) throw new NotFoundException("Local no encontrado");

      const now = dto.paidAt ? new Date(dto.paidAt) : new Date();
      // EN: Renewal stacks from existing expiration date if still active, or from today if expired/null.
      // ES: La renovación se acumula sobre el vencimiento vigente si aún no expira, o desde hoy si ya venció.
      const baseAnchor =
        dto.extendSubscription &&
        tenant.subscriptionEndsAt &&
        tenant.subscriptionEndsAt > now
          ? tenant.subscriptionEndsAt
          : now;
      const periodEnd = new Date(
        baseAnchor.getTime() + (dto.periodDays ?? 30) * 86_400_000,
      );

      const payment = await tx.subscriptionPayment.create({
        data: {
          tenantId,
          amountCop: dto.amountCop,
          periodDays: dto.periodDays ?? 30,
          periodStart: baseAnchor,
          periodEnd,
          method: dto.method,
          reference: dto.reference?.trim() || null,
          notes: dto.notes?.trim() || null,
          recordedBy: adminUsername || "superadmin",
          paidAt: now,
        },
      });

      const tenantUpdate: Prisma.TenantUpdateInput = {};
      if (dto.extendSubscription !== false) {
        tenantUpdate.subscriptionEndsAt = periodEnd;
      }
      if (dto.activateTenant !== false && tenant.status !== "ACTIVE") {
        tenantUpdate.status = "ACTIVE";
      }

      const updatedTenant =
        Object.keys(tenantUpdate).length > 0
          ? await tx.tenant.update({
              where: { id: tenantId },
              data: tenantUpdate,
            })
          : tenant;

      return { payment, tenant: updatedTenant };
    });
  }
}
