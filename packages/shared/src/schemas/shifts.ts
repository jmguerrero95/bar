import { z } from "zod";
import { CashMovementTypeSchema } from "../enums";

export const OpenShiftSchema = z.object({
  baseCashCop: z.number().int().min(0),
  cashRegisterId: z.string().min(1).optional(),
});
export type OpenShiftDto = z.infer<typeof OpenShiftSchema>;

export const CreateMovementSchema = z.object({
  type: CashMovementTypeSchema,
  amountCop: z.number().int().min(1, "El monto debe ser mayor a 0"),
  reason: z.string().min(1),
  cashRegisterId: z.string().min(1).optional(),
});
export type CreateMovementDto = z.infer<typeof CreateMovementSchema>;

export const BottleCountInputSchema = z.object({
  productId: z.string().min(1),
  countedStock: z.number().int().min(0),
});
export type BottleCountInputDto = z.infer<typeof BottleCountInputSchema>;

export const CloseShiftSchema = z.object({
  countedCashCop: z.number().int().min(0),
  countedNequiCop: z.number().int().min(0),
  countedCardCop: z.number().int().min(0),
  notes: z.string().optional(),
  cashRegisterId: z.string().min(1).optional(),
  bottleCounts: z.array(BottleCountInputSchema).optional(),
});
export type CloseShiftDto = z.infer<typeof CloseShiftSchema>;
