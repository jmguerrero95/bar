import { z } from "zod";
import { CashMovementTypeSchema } from "../enums";

const MAX_COP = 2_000_000_000;

export const OpenShiftSchema = z.object({
  baseCashCop: z.number().int().min(0).max(MAX_COP),
  cashRegisterId: z.string().min(1).max(64).optional(),
});
export type OpenShiftDto = z.infer<typeof OpenShiftSchema>;

export const CreateMovementSchema = z.object({
  type: CashMovementTypeSchema,
  amountCop: z.number().int().min(1, "El monto debe ser mayor a 0").max(MAX_COP),
  reason: z.string().trim().min(1).max(200),
  cashRegisterId: z.string().min(1).max(64).optional(),
});
export type CreateMovementDto = z.infer<typeof CreateMovementSchema>;

export const BottleCountInputSchema = z.object({
  productId: z.string().min(1).max(64),
  countedStock: z.number().int().min(0).max(100000),
});
export type BottleCountInputDto = z.infer<typeof BottleCountInputSchema>;

export const CloseShiftSchema = z.object({
  countedCashCop: z.number().int().min(0).max(MAX_COP),
  countedNequiCop: z.number().int().min(0).max(MAX_COP),
  countedCardCop: z.number().int().min(0).max(MAX_COP),
  notes: z.string().max(400).optional(),
  cashRegisterId: z.string().min(1).max(64).optional(),
  bottleCounts: z.array(BottleCountInputSchema).max(500).optional(),
});
export type CloseShiftDto = z.infer<typeof CloseShiftSchema>;
