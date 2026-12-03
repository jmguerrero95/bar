import { z } from "zod";

export const CreatePromoterSchema = z.object({
  name: z.string().trim().min(2, "Nombre mínimo de 2 caracteres").max(120),
  phone: z.string().trim().max(30).optional().nullable(),
  docNumber: z.string().trim().max(30).optional().nullable(),
  branchId: z.string().min(1).optional().nullable(),
  commissionCoverPct: z.number().int().min(0).max(100).default(10),
  commissionVipPct: z.number().int().min(0).max(100).default(5),
  commissionBottlePct: z.number().int().min(0).max(100).default(0),
});
export type CreatePromoterDto = z.infer<typeof CreatePromoterSchema>;

export const UpdatePromoterSchema = CreatePromoterSchema.partial().extend({
  isActive: z.boolean().optional(),
});
export type UpdatePromoterDto = z.infer<typeof UpdatePromoterSchema>;
