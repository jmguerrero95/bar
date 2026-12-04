import { ConfigService } from "@nestjs/config";
import { assertProdSecret } from "../config/env-security.util";

export function getJwtSecret(config: ConfigService): string {
  const secret = config.get<string>("JWT_SECRET");
  const nodeEnv = config.get<string>("NODE_ENV") ?? "development";
  if (nodeEnv === "production") {
    return assertProdSecret("JWT_SECRET", secret, 32);
  }
  return secret && secret.length >= 1 ? secret : "dev-secret";
}