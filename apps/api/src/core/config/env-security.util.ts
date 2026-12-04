import { ConfigService } from "@nestjs/config";

const FORBIDDEN_DEFAULTS = new Set([
  "dev-secret",
  "dev-secret-change-in-production",
  "change-me-in-production-use-a-long-random-string",
  "change-me-super-admin-password",
  "barpos-default-dian-secret",
  "bar-tomadero-dev-telegram-key",
]);

export function assertProdSecret(
  name: string,
  value: string | undefined,
  minLen: number,
): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed || trimmed.length < minLen || FORBIDDEN_DEFAULTS.has(trimmed)) {
    throw new Error(
      `[SecurityBootstrap] Variable crítica ${name} ausente o insegura en producción (mínimo ${minLen} caracteres).`,
    );
  }
  return trimmed;
}

export function getDataEncryptionKey(
  config: ConfigService | undefined,
  envName: "DIAN_ENCRYPTION_KEY" | "TELEGRAM_ENCRYPTION_KEY",
): string {
  const nodeEnv = config?.get<string>("NODE_ENV") ?? process.env.NODE_ENV;
  const raw =
    config?.get<string>(envName) ?? process.env[envName];
  if (nodeEnv === "production") {
    return assertProdSecret(envName, raw, 32);
  }
  const jwt = config?.get<string>("JWT_SECRET") ?? process.env.JWT_SECRET;
  const devFallback =
    envName === "DIAN_ENCRYPTION_KEY"
      ? "barpos-default-dian-secret"
      : "bar-tomadero-dev-telegram-key";
  return raw?.trim() || jwt?.trim() || devFallback;
}

export function getAllowedCorsOrigins(
  config?: ConfigService,
): string[] | boolean {
  const nodeEnv = config?.get<string>("NODE_ENV") ?? process.env.NODE_ENV;
  const raw = (
    config?.get<string>("CORS_ORIGIN") ??
    process.env.CORS_ORIGIN ??
    ""
  ).trim();
  const list = raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (nodeEnv === "production") {
    if (list.length === 0 || list.includes("*")) {
      throw new Error(
        "[SecurityBootstrap] CORS_ORIGIN debe definir orígenes explícitos en producción (sin '*').",
      );
    }
    return list;
  }

  return list.length > 0 ? list : true;
}

export function getGatewayCorsOriginOption(): string[] | boolean {
  const nodeEnv = process.env.NODE_ENV;
  const raw = (process.env.CORS_ORIGIN ?? "").trim();
  const list = raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (nodeEnv === "production") {
    return list.filter((origin) => origin !== "*");
  }
  return list.length > 0 ? list : true;
}

export function validateProductionBootstrap(config: ConfigService): void {
  if (config.get<string>("NODE_ENV") !== "production") return;
  assertProdSecret("JWT_SECRET", config.get<string>("JWT_SECRET"), 32);
  assertProdSecret(
    "DIAN_ENCRYPTION_KEY",
    config.get<string>("DIAN_ENCRYPTION_KEY"),
    32,
  );
  assertProdSecret(
    "TELEGRAM_ENCRYPTION_KEY",
    config.get<string>("TELEGRAM_ENCRYPTION_KEY"),
    32,
  );
  assertProdSecret(
    "SUPER_ADMIN_PASSWORD",
    config.get<string>("SUPER_ADMIN_PASSWORD"),
    16,
  );
  getAllowedCorsOrigins(config);
}
