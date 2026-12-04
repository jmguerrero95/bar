import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import {
  FEATURE_META,
  resolveTenantFeatures,
  type PlanType,
  type TenantFeatureKey,
} from "@app/shared";
import { REQUIRED_FEATURE_KEY } from "./require-feature.decorator";

interface RequestWithFeatureUser {
  user?: {
    tenantPlan?: PlanType;
    tenantFeatures?: Record<string, unknown> | null;
    maxBranches?: number;
    dianEnabled?: boolean;
  };
}

@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<
      TenantFeatureKey | undefined
    >(REQUIRED_FEATURE_KEY, [context.getHandler(), context.getClass()]);
    if (!required) return true;

    const req = context.switchToHttp().getRequest<RequestWithFeatureUser>();
    const user = req.user;
    if (!user) return false;

    const resolved = resolveTenantFeatures(
      user.tenantPlan ?? "SMALL",
      user.tenantFeatures ?? null,
      {
        maxBranches: user.maxBranches ?? 1,
        dianEnabled: Boolean(user.dianEnabled),
      },
    );

    if (!resolved[required]) {
      const label =
        FEATURE_META.find((m) => m.key === required)?.label ?? required;
      throw new ForbiddenException(
        `El módulo '${label}' no está habilitado en tu plan actual.`,
      );
    }

    return true;
  }
}
