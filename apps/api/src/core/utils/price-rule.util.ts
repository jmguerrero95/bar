import type { PriceRuleMode, PriceRuleScope } from "@app/shared";

export interface EvaluablePriceRule {
  id: string;
  name: string;
  scope: PriceRuleScope | string;
  categoryId: string | null;
  productId: string | null;
  mode: PriceRuleMode | string;
  value: number;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  priority: number;
  isActive: boolean;
}

const DAY_INDEX_BY_SHORT: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const BOGOTA_PARTS_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Bogota",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function getBogotaDayAndTime(now: Date = new Date()): {
  dayOfWeek: number;
  hhmm: string;
} {
  const parts = BOGOTA_PARTS_FMT.formatToParts(now);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === "24" ? "00" : (map.hour ?? "00").padStart(2, "0");
  const minute = (map.minute ?? "00").padStart(2, "0");
  const dayOfWeek = DAY_INDEX_BY_SHORT[map.weekday ?? ""] ?? now.getDay();
  return { dayOfWeek, hhmm: `${hour}:${minute}` };
}

/**
 * EN: Evaluates whether a scheduled price rule (Happy Hour / Late Night Surcharge) is currently
 *     active in America/Bogota wall clock, supporting overnight ranges (e.g. 23:00 -> 04:00).
 * ES: Evalúa si una regla de precio programado aplica ahora mismo en hora Bogotá,
 *     soportando rangos que cruzan medianoche (ej. 23:00 -> 04:00).
 */
export function isPriceRuleActiveNow(
  rule: Pick<
    EvaluablePriceRule,
    "isActive" | "daysOfWeek" | "startTime" | "endTime"
  >,
  now: Date = new Date(),
): boolean {
  if (!rule.isActive) return false;
  const { dayOfWeek, hhmm } = getBogotaDayAndTime(now);
  const days = rule.daysOfWeek ?? [];
  const matchesDay = (d: number) => days.length === 0 || days.includes(d);

  if (rule.startTime <= rule.endTime) {
    return matchesDay(dayOfWeek) && hhmm >= rule.startTime && hhmm <= rule.endTime;
  }

  // Overnight window: after startTime on today, OR before endTime when yesterday was scheduled.
  if (hhmm >= rule.startTime && matchesDay(dayOfWeek)) {
    return true;
  }
  const yesterday = (dayOfWeek + 6) % 7;
  return hhmm <= rule.endTime && matchesDay(yesterday);
}

const SCOPE_RANK: Record<string, number> = {
  PRODUCT: 3,
  CATEGORY: 2,
  ALL: 1,
};

/**
 * EN: Resolves the effective unit price using specificity precedence (PRODUCT > CATEGORY > ALL)
 *     followed by priority descending, clamping the final price to >= 0 integer COP.
 * ES: Calcula el precio efectivo según especificidad (PRODUCT > CATEGORY > ALL) y prioridad,
 *     garantizando siempre un valor entero COP >= 0.
 */
export function resolveEffectivePriceCop(
  basePriceCop: number,
  product: { id: string; categoryId: string },
  rules: EvaluablePriceRule[],
  now: Date = new Date(),
): {
  priceCop: number;
  regularPriceCop: number;
  appliedRuleName: string | null;
} {
  const matching = rules.filter((r) => {
    if (!isPriceRuleActiveNow(r, now)) return false;
    if (r.scope === "PRODUCT") return r.productId === product.id;
    if (r.scope === "CATEGORY") return r.categoryId === product.categoryId;
    return r.scope === "ALL";
  });

  if (matching.length === 0) {
    return {
      priceCop: basePriceCop,
      regularPriceCop: basePriceCop,
      appliedRuleName: null,
    };
  }

  matching.sort((a, b) => {
    const scopeDiff = (SCOPE_RANK[b.scope] ?? 0) - (SCOPE_RANK[a.scope] ?? 0);
    if (scopeDiff !== 0) return scopeDiff;
    return b.priority - a.priority;
  });

  const best = matching[0];
  let priceCop = basePriceCop;
  if (best.mode === "PERCENT_DISCOUNT") {
    priceCop = Math.round((basePriceCop * (100 - best.value)) / 100);
  } else if (best.mode === "FIXED_PRICE") {
    priceCop = best.value;
  } else if (best.mode === "FIXED_SURCHARGE") {
    priceCop = basePriceCop + best.value;
  }

  return {
    priceCop: Math.max(0, priceCop),
    regularPriceCop: basePriceCop,
    appliedRuleName: best.name,
  };
}
