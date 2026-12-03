import { Injectable, UnauthorizedException, ForbiddenException } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import { ConfigService } from "@nestjs/config";
import { getJwtSecret } from "./jwt-secret.util";
import { PrismaService } from "../prisma/prisma.service";

export interface JwtPayload {
  sub: string;
  tenantId: string;
  role: string;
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
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { tenant: true },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException("Usuario inválido");
    }
    if (user.tenant.status === "SUSPENDED") {
      throw new ForbiddenException("Establecimiento suspendido. Contacta a soporte.");
    }
    return {
      id: user.id,
      tenantId: user.tenantId,
      role: user.role,
      allBranches: user.allBranches,
      name: user.name,
      username: user.username,
      tenantName: user.tenant.name,
      tenantFeatures: user.tenant.features,
      tenantPlan: user.tenant.planType,
    };
  }
}
