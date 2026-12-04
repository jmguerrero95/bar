import { Injectable, UnauthorizedException, ForbiddenException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { resolveTenantFeatures } from "@app/shared";
import { PrismaService } from "../prisma/prisma.service";
import * as bcrypt from "bcrypt";
import { LoginDto, VerifyPinDto } from "./auth.dto";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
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

    const payload = { sub: user.id, tenantId: user.tenantId, role: user.role };
    const accessToken = await this.jwt.signAsync(payload);
    const tenantFeatures = resolveTenantFeatures(
      tenant.planType,
      tenant.features as Record<string, unknown> | null,
      { maxBranches: tenant.maxBranches, dianEnabled: tenant.dianEnabled },
    );

    return {
      accessToken,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        allBranches: user.allBranches,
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
        defaultBranchId: branches[0].id,
      },
    };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { tenant: true },
    });
    if (!user) throw new UnauthorizedException("Usuario inválido");

    const branches = await this.getAccessibleBranches(
      user.tenantId,
      user.id,
      user.allBranches,
    );

    const tenantFeatures = resolveTenantFeatures(
      user.tenant.planType,
      user.tenant.features as Record<string, unknown> | null,
      { maxBranches: user.tenant.maxBranches, dianEnabled: user.tenant.dianEnabled },
    );

    return {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      allBranches: user.allBranches,
      tenantId: user.tenantId,
      tenantName: user.tenant.name,
      tenantSlug: user.tenant.slug,
      tenantPlan: user.tenant.planType,
      tenantStatus: user.tenant.status,
      subscriptionEndsAt: user.tenant.subscriptionEndsAt?.toISOString() ?? null,
      tenantLimits: {
        maxBranches: user.tenant.maxBranches,
        maxDevices: user.tenant.maxDevices,
        maxStations: user.tenant.maxStations,
      },
      tenantFeatures,
      branches,
      defaultBranchId: branches[0]?.id ?? null,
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
