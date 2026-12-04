import { BadRequestException } from "@nestjs/common";

const BOGOTA_TZ = "America/Bogota";
const BOGOTA_DATE_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: BOGOTA_TZ });
const MS_PER_DAY = 86_400_000;

/**
 * EN: Formats current date or timestamp in YYYY-MM-DD using Colombia local time (UTC-5).
 *     Bar shifts cross midnight, so operational day boundaries follow Bogotá wall clock instead of UTC.
 * ES: Formatea la fecha actual o dada en YYYY-MM-DD en hora local de Colombia (UTC-5),
 *     evitando desfases contables en cierres nocturnos después de medianoche UTC.
 */
export function todayBogota(): string {
  return BOGOTA_DATE_FMT.format(new Date());
}

export function bogotaDateKey(date: Date): string {
  return BOGOTA_DATE_FMT.format(date);
}

export function resolveBogotaDateRange(
  from?: string,
  to?: string,
  maxDays = 366,
): { fromStr: string; toStr: string; start: Date; end: Date } {
  const today = todayBogota();
  const fromStr = from ?? today;
  const toStr = to ?? fromStr;
  const start = new Date(`${fromStr}T00:00:00.000-05:00`);
  const end = new Date(`${toStr}T23:59:59.999-05:00`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    throw new BadRequestException("Rango de fechas inválido");
  }
  const diffDays = (end.getTime() - start.getTime()) / MS_PER_DAY;
  if (diffDays > maxDays) {
    throw new BadRequestException(`El rango máximo permitido es de ${maxDays} días`);
  }
  return { fromStr, toStr, start, end };
}

/**
 * EN: Resolves COGS using the historical unitCostCop captured on sale so later supplier cost changes
 *     do not rewrite past profit margins, falling back to current product cost for legacy rows (= 0).
 * ES: Calcula el costo unitario usando el snapshot histórico unitCostCop guardado al vender para no
 *     alterar márgenes pasados; recurre al costo actual del producto solo en filas legadas sin snapshot.
 */
export function resolveItemUnitCostCop(item: {
  unitCostCop: number | null;
  product: { costCop: number };
}): number {
  return (item.unitCostCop && item.unitCostCop > 0 ? item.unitCostCop : item.product.costCop) ?? 0;
}

export function computeGrossMarginPct(grossProfitCop: number, netSalesCop: number): number {
  return netSalesCop > 0 ? Number(((grossProfitCop / netSalesCop) * 100).toFixed(1)) : 0;
}

export function sumShiftDiscrepancyCop(shift: {
  discrepancyCashCop: number | null;
  discrepancyNequiCop: number | null;
  discrepancyCardCop: number | null;
}): number {
  return (
    (shift.discrepancyCashCop ?? 0) +
    (shift.discrepancyNequiCop ?? 0) +
    (shift.discrepancyCardCop ?? 0)
  );
}
