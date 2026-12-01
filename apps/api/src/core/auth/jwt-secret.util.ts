import { ConfigService } from "@nestjs/config";

const INSECURE = new Set(["dev-secret", "change-me-in-production-use-a-long-random-string"]);

export function getJwtSecret(config: ConfigService): string {
  const secret = config.get<string>("JWT_SECRET");
  const nodeEnv = config.get<string>("NODE_ENV") ?? "development";
  if (nodeEnv === "production") {
    if (!secret || secret.length < 16 || INSECURE.has(secret)) {
      throw new Error("JWT_SECRET must be set to a secure value (>=16 chars) in production");
    }
    return secret;
  }
  return secret && secret.length >= 1 ? secret : "dev-secret";
}