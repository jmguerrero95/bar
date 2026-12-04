import { SetMetadata } from "@nestjs/common";
import type { TenantFeatureKey } from "@app/shared";

export const REQUIRED_FEATURE_KEY = "requiredFeature";
export const RequireFeature = (feature: TenantFeatureKey) =>
  SetMetadata(REQUIRED_FEATURE_KEY, feature);
