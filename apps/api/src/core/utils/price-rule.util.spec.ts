import { describe, expect, it } from "vitest";
import {
  isPriceRuleActiveNow,
  resolveEffectivePriceCop,
  type EvaluablePriceRule,
} from "./price-rule.util";

describe("price-rule.util (Happy Hour & Scheduled Pricing)", () => {
  it("evaluates same-day and overnight midnight-crossing time windows in Bogota timezone", () => {
    const happyHour: EvaluablePriceRule = {
      id: "r-hh",
      name: "Happy Hour 5-8pm",
      scope: "CATEGORY",
      categoryId: "cat-cocktails",
      productId: null,
      mode: "PERCENT_DISCOUNT",
      value: 20,
      daysOfWeek: [4, 5], // Thu, Fri
      startTime: "17:00",
      endTime: "20:00",
      priority: 10,
      isActive: true,
    };

    // Thursday 18:30 Bogota -> active
    const thu1830 = new Date("2026-12-03T18:30:00.000-05:00");
    expect(isPriceRuleActiveNow(happyHour, thu1830)).toBe(true);

    // Thursday 21:00 Bogota -> inactive
    const thu2100 = new Date("2026-12-03T21:00:00.000-05:00");
    expect(isPriceRuleActiveNow(happyHour, thu2100)).toBe(false);

    // Overnight surcharge: Friday/Saturday 23:00 -> 04:00 next morning
    const overnight: EvaluablePriceRule = {
      id: "r-late",
      name: "Recargo Madrugada",
      scope: "ALL",
      categoryId: null,
      productId: null,
      mode: "FIXED_SURCHARGE",
      value: 2000,
      daysOfWeek: [5], // Friday night into Saturday 04:00
      startTime: "23:00",
      endTime: "04:00",
      priority: 5,
      isActive: true,
    };

    // Saturday 01:30 Bogota (after Friday 23:00 start) -> active
    const sat0130 = new Date("2026-12-05T01:30:00.000-05:00");
    expect(isPriceRuleActiveNow(overnight, sat0130)).toBe(true);

    // Sunday 01:30 Bogota (Saturday was not scheduled) -> inactive
    const sun0130 = new Date("2026-12-06T01:30:00.000-05:00");
    expect(isPriceRuleActiveNow(overnight, sun0130)).toBe(false);
  });

  it("applies PRODUCT > CATEGORY > ALL specificity precedence and mode math", () => {
    const now = new Date("2026-12-04T18:00:00.000-05:00"); // Friday 18:00
    const rules: EvaluablePriceRule[] = [
      {
        id: "r-all",
        name: "Global 10%",
        scope: "ALL",
        categoryId: null,
        productId: null,
        mode: "PERCENT_DISCOUNT",
        value: 10,
        daysOfWeek: [],
        startTime: "00:00",
        endTime: "23:59",
        priority: 50,
        isActive: true,
      },
      {
        id: "r-cat",
        name: "Cervezas 20%",
        scope: "CATEGORY",
        categoryId: "cat-beer",
        productId: null,
        mode: "PERCENT_DISCOUNT",
        value: 20,
        daysOfWeek: [],
        startTime: "00:00",
        endTime: "23:59",
        priority: 1,
        isActive: true,
      },
      {
        id: "r-prod",
        name: "Promo Poker Fija",
        scope: "PRODUCT",
        categoryId: null,
        productId: "prod-poker",
        mode: "FIXED_PRICE",
        value: 7000,
        daysOfWeek: [],
        startTime: "00:00",
        endTime: "23:59",
        priority: 0,
        isActive: true,
      },
    ];

    const pokerRes = resolveEffectivePriceCop(
      10000,
      { id: "prod-poker", categoryId: "cat-beer" },
      rules,
      now,
    );
    expect(pokerRes.priceCop).toBe(7000);
    expect(pokerRes.regularPriceCop).toBe(10000);
    expect(pokerRes.appliedRuleName).toBe("Promo Poker Fija");

    const clubRes = resolveEffectivePriceCop(
      12000,
      { id: "prod-club", categoryId: "cat-beer" },
      rules,
      now,
    );
    expect(clubRes.priceCop).toBe(9600);
    expect(clubRes.appliedRuleName).toBe("Cervezas 20%");
  });
});
