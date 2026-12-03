import { z } from "zod";

const DateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato de fecha inválido (YYYY-MM-DD)");

export const ReportQuerySchema = z.object({
  from: DateOnlySchema.optional(),
  to: DateOnlySchema.optional(),
  branchId: z.string().min(1).optional(),
  cashRegisterId: z.string().min(1).optional(),
});
export type ReportQueryDto = z.infer<typeof ReportQuerySchema>;
