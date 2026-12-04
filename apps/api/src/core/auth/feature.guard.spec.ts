import { describe, expect, it } from "vitest";
import { ExecutionContext, ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { FeatureGuard } from "./feature.guard";

function makeContext(user?: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => (() => undefined),
    getClass: () => class DummyController {},
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe("FeatureGuard", () => {
  it("allows route when no feature metadata is attached", () => {
    const reflector = {
      getAllAndOverride: () => undefined,
    } as unknown as Reflector;
    const guard = new FeatureGuard(reflector);
    expect(guard.canActivate(makeContext({ tenantPlan: "SMALL" }))).toBe(true);
  });

  it("denies SMALL tenant accessing MEDIUM/LARGE feature like nightclub", () => {
    const reflector = {
      getAllAndOverride: () => "nightclub",
    } as unknown as Reflector;
    const guard = new FeatureGuard(reflector);
    expect(() =>
      guard.canActivate(makeContext({ tenantPlan: "SMALL", maxBranches: 1 })),
    ).toThrow(ForbiddenException);
  });

  it("allows LARGE tenant or explicit feature override", () => {
    const reflector = {
      getAllAndOverride: () => "nightclub",
    } as unknown as Reflector;
    const guard = new FeatureGuard(reflector);
    expect(
      guard.canActivate(makeContext({ tenantPlan: "LARGE", maxBranches: 5 })),
    ).toBe(true);
    expect(
      guard.canActivate(
        makeContext({
          tenantPlan: "SMALL",
          maxBranches: 1,
          tenantFeatures: { nightclub: true },
        }),
      ),
    ).toBe(true);
  });
});
