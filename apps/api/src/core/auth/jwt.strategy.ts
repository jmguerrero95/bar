import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import { ConfigService } from "@nestjs/config";
import { resolveTenantFeatures } from "@app/shared";
import { getJwtSecret } from "./jwt-secret.util";
import { PrismaService } from "../prisma/prisma.service";

export interface JwtPayload {
  sub: string;
  tenantId?: string;
  role?: string;
  isPlatformAdmin?: boolean;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(config),
    });
  }

  async validate(payload: JwtPayload) {
    if (payload.isPlatformAdmin === true) {
      throw new UnauthorizedException("Token de plataforma inválido para local");
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { tenant: true },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException("Usuario inválido");
    }
    if (payload.tenantId && payload.tenantId !== user.tenantId) {
      throw new UnauthorizedException("Token inconsistente con el local");
    }
    if (user.tenant.status === "SUSPENDED") {
      throw new ForbiddenException(
        "Establecimiento suspendido. Contacta a soporte.",
      );
    }
    if (
      user.tenant.subscriptionEndsAt &&
      user.tenant.subscriptionEndsAt.getTime() < Date.now()
    ) {
      throw new ForbiddenException(
        "La suscripción del establecimiento ha vencido. Contacta a soporte.",
      );
    }

    const tenantFeatures = resolveTenantFeatures(
      user.tenant.planType,
      user.tenant.features as Record<string, unknown> | null,
      {
        maxBranches: user.tenant.maxBranches,
        dianEnabled: user.tenant.dianEnabled,
      },
    );

    return {
      id: user.id,
      tenantId: user.tenantId,
      role: user.role,
      allBranches: user.allBranches,
      allZones: user.allZones,
      name: user.name,
      username: user.username,
      tenantName: user.tenant.name,
      tenantPlan: user.tenant.planType,
      maxBranches: user.tenant.maxBranches,
      dianEnabled: user.tenant.dianEnabled,
      tenantFeatures,
    };
  }
}
