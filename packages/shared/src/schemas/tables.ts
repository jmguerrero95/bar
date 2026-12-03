import { z } from "zod";

export const UpdateTableStatusSchema = z.object({
  status: z.enum(["OCCUPIED", "PAYING"]),
});
export type UpdateTableStatusDto = z.infer<typeof UpdateTableStatusSchema>;

export const CreateTableSchema = z.object({
  name: z.string().min(1, "El nombre es obligatorio"),
  number: z.number().int().min(1, "El número debe ser mayor o igual a 1"),
  capacity: z.number().int().min(1).max(50).default(4),
  zone: z.string().min(1, "La zona es obligatoria").default("Salón Principal"),
  isVip: z.boolean().default(false),
  minConsumptionCop: z.number().int().min(0).default(0),
  depositCop: z.number().int().min(0).default(0),
});
export type CreateTableDto = z.infer<typeof CreateTableSchema>;

export const UpdateTableSchema = z.object({
  name: z.string().min(1, "El nombre es obligatorio").optional(),
  number: z.number().int().min(1, "El número debe ser mayor o igual a 1").optional(),
  capacity: z.number().int().min(1).max(50).optional(),
  zone: z.string().min(1, "La zona es obligatoria").optional(),
  isVip: z.boolean().optional(),
  minConsumptionCop: z.number().int().min(0).optional(),
  depositCop: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateTableDto = z.infer<typeof UpdateTableSchema>;
