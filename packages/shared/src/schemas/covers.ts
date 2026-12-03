import { z } from "zod";

export const CreateCoverSchema = z.object({
  faceValueCop: z.number().int().min(1000, "El valor del cover debe ser mínimo $1.000 COP"),
  quantity: z.number().int().min(1).max(50).default(1),
  paymentMethod: z.enum(["CASH", "NEQUI", "CARD"]).default("CASH"),
  cashRegisterId: z.string().min(1).optional(),
  promoterId: z.string().min(1).optional().nullable(),
  customerDoc: z.string().trim().max(30).optional().nullable(),
  customerName: z.string().trim().max(120).optional().nullable(),
});
export type CreateCoverDto = z.infer<typeof CreateCoverSchema>;

export const RedeemCoverSchema = z.object({
  code: z.string().trim().min(4, "Código inválido").max(12),
});
export type RedeemCoverDto = z.infer<typeof RedeemCoverSchema>;
