import { describe, expect, it } from "vitest";
import type { ConfigService } from "@nestjs/config";
import {
  getAllowedCorsOrigins,
  getDataEncryptionKey,
  validateProductionBootstrap,
} from "./env-security.util";

function mockConfig(values: Record<string, string | undefined>): ConfigService {
  return {
    get: <T = string>(key: string) => values[key] as T | undefined,
  } as unknown as ConfigService;
}

describe("env-security.util", () => {
  it("skips strict production secret validation in development", () => {
    const cfg = mockConfig({ NODE_ENV: "development" });
    expect(() => validateProductionBootstrap(cfg)).not.toThrow();
    expect(getAllowedCorsOrigins(cfg)).toBe(true);
    expect(getDataEncryptionKey(cfg, "DIAN_ENCRYPTION_KEY")).toBe(
      "barpos-default-dian-secret",
    );
  });

  it("rejects missing, short, default secrets or wildcard CORS in production", () => {
    const baseProd = {
      NODE_ENV: "production",
      JWT_SECRET: "a".repeat(32),
      DIAN_ENCRYPTION_KEY: "b".repeat(32),
      TELEGRAM_ENCRYPTION_KEY: "c".repeat(32),
      SUPER_ADMIN_PASSWORD: "SuperStrongPassword123!",
      CORS_ORIGIN: "https://pos.nightflow.co,https://admin.nightflow.co",
    };

    expect(() => validateProductionBootstrap(mockConfig(baseProd))).not.toThrow();
    expect(getAllowedCorsOrigins(mockConfig(baseProd))).toEqual([
      "https://pos.nightflow.co",
      "https://admin.nightflow.co",
    ]);

    expect(() =>
      validateProductionBootstrap(
        mockConfig({ ...baseProd, JWT_SECRET: "dev-secret-change-in-production" }),
      ),
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      validateProductionBootstrap(
        mockConfig({ ...baseProd, DIAN_ENCRYPTION_KEY: "short" }),
      ),
    ).toThrow(/DIAN_ENCRYPTION_KEY/);

    expect(() =>
      validateProductionBootstrap(
        mockConfig({ ...baseProd, SUPER_ADMIN_PASSWORD: "change-me-super-admin-password" }),
      ),
    ).toThrow(/SUPER_ADMIN_PASSWORD/);

    expect(() =>
      validateProductionBootstrap(mockConfig({ ...baseProd, CORS_ORIGIN: "*" })),
    ).toThrow(/CORS_ORIGIN/);
  });
});
