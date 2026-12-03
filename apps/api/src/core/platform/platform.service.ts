import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcrypt";
import * as crypto from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeGateway } from "../realtime/realtime.gateway";
import {
  PlatformLoginDto,
  CreateTenantDto,
  UpdateTenantDto,
  ResetOwnerCredentialsDto,
} from "./platform.dto";

const INSECURE_SUPER_ADMIN_PASSWORD = "change-me-super-admin-password";

const TEMPLATE_CATALOG: {
  category: string;
  products: {
    name: string;
    priceCop: number;
    trackInventory?: boolean;
    stock?: number;
    minStock?: number;
    sendToKds?: boolean;
    stationKey?: string;
  }[];
}[] = [
  {
    category: "Cervezas",
    products: [
      { name: "Poker", priceCop: 5000, stock: 48 },
      { name: "Águila Light", priceCop: 5500, stock: 48 },
      { name: "Club Colombia Dorada", priceCop: 6500, stock: 24 },
      { name: "Corona", priceCop: 9000, stock: 24 },
    ],
  },
  {
    category: "Cubetas",
    products: [
      { name: "Cubeta x6 Poker", priceCop: 28000, stock: 8 },
      { name: "Cubeta x6 Club Colombia", priceCop: 36000, stock: 6 },
    ],
  },
  {
    category: "Botellas",
    products: [
      { name: "Aguardiente Antioqueño 750ml", priceCop: 75000, stock: 10 },
      { name: "Ron Viejo de Caldas 750ml", priceCop: 85000, stock: 8 },
    ],
  },
  {
    category: "Tragos",
    products: [
      { name: "Shot Aguardiente", priceCop: 5000, trackInventory: false, sendToKds: false },
      { name: "Trago Ron", priceCop: 8000, trackInventory: false, sendToKds: false },
    ],
  },
  {
    category: "Snacks",
    products: [
      { name: "Papas de Limón", priceCop: 4000, stock: 20 },
      { name: "Maní Salado", priceCop: 3500, stock: 20 },
      { name: "Picada Pequeña", priceCop: 25000, stock: 10, stationKey: "KITCHEN" },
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
  ) {}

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
      password.length < 12 || password === INSECURE_SUPER_ADMIN_PASSWORD;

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
      features: tenant.features,
      subscriptionEndsAt: tenant.subscriptionEndsAt,
      createdAt: tenant.createdAt,
      counts: tenant._count,
      hasOpenShift: tenant.cashShifts.length > 0,
    }));
  }

  async createTenant(dto: CreateTenantDto) {
    const existing = await this.prisma.tenant.findUnique({ where: { slug: dto.slug } });
    if (existing) throw new ConflictException("Ya existe un local con ese slug");

    const passwordHash = await bcrypt.hash(dto.ownerPassword, 10);
    const pinHash = await bcrypt.hash(dto.ownerPin, 10);

    return this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.tenant.findUnique({ where: { slug: dto.slug } });
      if (duplicate) throw new ConflictException("Ya existe un local con ese slug");

      const tenant = await tx.tenant.create({
        data: {
          name: dto.name,
          slug: dto.slug,
          status: dto.status,
          planType: dto.planType,
          maxDevices: dto.maxDevices,
          maxStations: dto.maxStations,
          maxBranches: dto.maxBranches ?? 1,
          features: { inventory: true, dian: false },
        },
      });

      const branch = await tx.branch.create({
        data: {
          tenantId: tenant.id,
          name: "Sede Principal",
          code: "principal",
          city: "Principal",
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

      const kitchenStation = await tx.station.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          name: "Cocina",
          key: "KITCHEN",
          sortOrder: 1,
          isActive: true,
        },
      });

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
          kitchenStation.id,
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
  ) {
    const tables: { name: string; zone: string; capacity: number }[] = [];
    for (let i = 1; i <= 8; i++) {
      tables.push({ name: `Mesa ${i}`, zone: "Salón Principal", capacity: 4 });
    }
    tables.push({ name: "Barra 1", zone: "Barra", capacity: 2 });
    tables.push({ name: "Barra 2", zone: "Barra", capacity: 2 });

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
          status: "FREE",
          isActive: true,
        },
      });
    }

    let sortOrder = 0;
    for (const group of TEMPLATE_CATALOG) {
      const category = await tx.category.create({
        data: { tenantId, name: group.category, sortOrder: sortOrder++, isActive: true },
      });
      for (const product of group.products) {
        const stationKey = product.stationKey ?? "BAR";
        const stationId = stationKey === "KITCHEN" ? kitchenStationId : barStationId;
        const created = await tx.product.create({
          data: {
            tenantId,
            categoryId: category.id,
            name: product.name,
            priceCop: product.priceCop,
            trackInventory: product.trackInventory ?? true,
            stock: product.stock ?? 0,
            minStock: product.minStock ?? 5,
            sendToKds: product.sendToKds ?? true,
            stationKey,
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

    const updated = await this.prisma.tenant.update({ where: { id }, data });

    if (dto.status === "SUSPENDED") {
      this.realtime.disconnectTenant(id);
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
}
