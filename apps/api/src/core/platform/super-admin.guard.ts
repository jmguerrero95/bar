import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import { getJwtSecret } from "../auth/jwt-secret.util";

export interface PlatformAdminPayload {
  sub: string;
  username: string;
  role: string;
  isPlatformAdmin?: boolean;
}

export interface PlatformAdminRequest {
  headers: Record<string, string | string[] | undefined>;
  platformAdmin?: PlatformAdminPayload;
}

@Injectable()
export class SuperAdminGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PlatformAdminRequest>();
    const rawHeader = request.headers.authorization;
    const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const token = (header ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) throw new UnauthorizedException("Token de plataforma requerido");

    try {
      const payload = await this.jwt.verifyAsync<PlatformAdminPayload>(token, {
        secret: getJwtSecret(this.config),
      });
      if (payload.isPlatformAdmin !== true || payload.role !== "SUPER_ADMIN") {
        throw new Error("not a platform admin");
      }
      request.platformAdmin = payload;
      return true;
    } catch {
      throw new UnauthorizedException("Token de plataforma inválido");
    }
  }
}
