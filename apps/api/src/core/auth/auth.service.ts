import { Injectable, UnauthorizedException, ForbiddenException, Optional } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { resolveTenantFeatures } from "@app/shared";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";
import * as bcrypt from "bcrypt";
import { LoginDto, QuickSwitchPinDto, VerifyPinDto } from "./auth.dto";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  private async getAccessibleBranches(
    tenantId: string,
    userId: string,
    allBranches: boolean,
  ) {
    if (allBranches) {
      return this.prisma.branch.findMany({
        where: { tenantId, isActive: true },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, code: true, city: true, isActive: true },
      });
    }
    const assigned = await this.prisma.userBranch.findMany({
      where: { tenantId, userId, branch: { isActive: true } },
      orderBy: { createdAt: "asc" },
      include: {
        branch: {
          select: { id: true, name: true, code: true, city: true, isActive: true },
        },
      },
    });
    return assigned.map((item) => item.branch);
  }

  private async getAccessibleZones(
    tenantId: string,
    userId: string,
    allZones: boolean,
  ) {
    if (allZones || typeof this.prisma.userZone?.findMany !== "function") {
      return [];
    }
    const assigned = await this.prisma.userZone.findMany({
      where: { tenantId, userId, zone: { isActive: true } },
      include: {
        zone: { select: { id: true, name: true, branchId: true, floorNumber: true } },
      },
    });
    return assigned.map((item) => item.zone);
  }

  private buildUserPayload(
    user: {
      id: string;
      name: string;
      username: string;
      role: string;
      allBranches: boolean;
      allZones?: boolean;
      quickPinHash?: string | null;
      tenantId: string;
    },
    tenant: {
      name: string;
      slug: string;
      planType: Parameters<typeof resolveTenantFeatures>[0];
      status: string;
      subscriptionEndsAt: Date | null;
      maxBranches: number;
      maxDevices: number;
      maxStations: number;
      dianEnabled: boolean;
      features: unknown;
    },
    branches: { id: string; name: string; code: string; city: string; isActive: boolean }[],
    zones: { id: string; name: string; branchId: string; floorNumber: number }[] = [],
  ) {
    const tenantFeatures = resolveTenantFeatures(
      tenant.planType,
      tenant.features as Record<string, unknown> | null,
      { maxBranches: tenant.maxBranches, dianEnabled: tenant.dianEnabled },
    );

    return {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      allBranches: user.allBranches,
      allZones: user.allZones ?? true,
      hasQuickPin: Boolean(user.quickPinHash),
      tenantId: user.tenantId,
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
      tenantPlan: tenant.planType,
      tenantStatus: tenant.status,
      subscriptionEndsAt: tenant.subscriptionEndsAt?.toISOString() ?? null,
      tenantLimits: {
        maxBranches: tenant.maxBranches,
        maxDevices: tenant.maxDevices,
        maxStations: tenant.maxStations,
      },
      tenantFeatures,
      branches,
      zones,
      defaultBranchId: branches[0]?.id ?? null,
    };
  }

  async login(dto: LoginDto) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug: dto.tenantSlug },
    });
    if (!tenant) throw new UnauthorizedException("Credenciales inválidas");
    if (tenant.status === "SUSPENDED") {
      throw new ForbiddenException("Establecimiento suspendido. Contacta a soporte.");
    }
    if (
      tenant.subscriptionEndsAt &&
      tenant.subscriptionEndsAt.getTime() < Date.now()
    ) {
      throw new ForbiddenException(
        "La suscripción del establecimiento ha vencido. Contacta a soporte.",
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { tenantId_username: { tenantId: tenant.id, username: dto.username } },
    });
    if (!user || !user.isActive) throw new UnauthorizedException("Credenciales inválidas");

    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) throw new UnauthorizedException("Credenciales inválidas");

    const branches = await this.getAccessibleBranches(
      user.tenantId,
      user.id,
      user.allBranches,
    );
    if (branches.length === 0) {
      throw new ForbiddenException("Usuario sin sede activa asignada");
    }

    const zones = await this.getAccessibleZones(
      user.tenantId,
      user.id,
      user.allZones ?? true,
    );

    const payload = { sub: user.id, tenantId: user.tenantId, role: user.role };
    const accessToken = await this.jwt.signAsync(payload);

    return {
      accessToken,
      user: this.buildUserPayload(user, tenant, branches, zones),
    };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { tenant: true },
    });
    if (!user) throw new UnauthorizedException("Usuario inválido");

    const [branches, zones] = await Promise.all([
      this.getAccessibleBranches(user.tenantId, user.id, user.allBranches),
      this.getAccessibleZones(user.tenantId, user.id, user.allZones ?? true),
    ]);

    return this.buildUserPayload(user, user.tenant, branches, zones);
  }

  async quickSwitch(
    tenantId: string,
    actorUserId: string,
    dto: QuickSwitchPinDto,
    branchId?: string,
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
    });
    if (!tenant || tenant.status === "SUSPENDED") {
      throw new ForbiddenException("Establecimiento suspendido. Contacta a soporte.");
    }
    if (
      tenant.subscriptionEndsAt &&
      tenant.subscriptionEndsAt.getTime() < Date.now()
    ) {
      throw new ForbiddenException(
        "La suscripción del establecimiento ha vencido. Contacta a soporte.",
      );
    }

    const candidates = await this.prisma.user.findMany({
      where: {
        tenantId,
        isActive: true,
        quickPinHash: { not: null },
      },
    });

    let matched: (typeof candidates)[number] | null = null;
    for (const candidate of candidates) {
      if (candidate.quickPinHash && (await bcrypt.compare(dto.pin, candidate.quickPinHash))) {
        matched = candidate;
        break;
      }
    }
    if (!matched) {
      throw new UnauthorizedException("PIN rápido inválido");
    }

    const [branches, zones] = await Promise.all([
      this.getAccessibleBranches(matched.tenantId, matched.id, matched.allBranches),
      this.getAccessibleZones(matched.tenantId, matched.id, matched.allZones ?? true),
    ]);
    if (branches.length === 0) {
      throw new ForbiddenException("Este integrante no tiene sede activa asignada");
    }
    if (branchId && !branches.some((b) => b.id === branchId)) {
      throw new ForbiddenException("Este integrante no tiene acceso a esta sede");
    }

    const payload = { sub: matched.id, tenantId: matched.tenantId, role: matched.role };
    const accessToken = await this.jwt.signAsync(payload);

    await this.audit?.log({
      tenantId,
      branchId: branchId ?? branches[0]?.id,
      userId: matched.id,
      action: "AUTH_QUICK_SWITCH",
      entity: "User",
      entityId: matched.id,
      metadata: {
        previousUserId: actorUserId,
        targetName: matched.name,
        targetRole: matched.role,
      },
    });

    return {
      accessToken,
      user: this.buildUserPayload(matched, tenant, branches, zones),
    };
  }

  async verifyPin(tenantId: string, dto: VerifyPinDto, branchId?: string) {
    const owners = await this.prisma.user.findMany({
      where: {
        tenantId,
        role: "OWNER",
        isActive: true,
        pinHash: { not: null },
        ...(branchId
          ? {
              OR: [
                { allBranches: true },
                { branches: { some: { branchId } } },
              ],
            }
          : {}),
      },
    });
    for (const owner of owners) {
      if (owner.pinHash && (await bcrypt.compare(dto.pin, owner.pinHash))) {
        return { valid: true, authorizedById: owner.id, authorizedByName: owner.name };
      }
    }
    return { valid: false };
  }
}
