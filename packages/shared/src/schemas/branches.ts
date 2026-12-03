import { z } from "zod";

export const CreateBranchSchema = z.object({
  name: z.string().min(2, "El nombre de la sede es obligatorio"),
  code: z
    .string()
    .min(2, "El código debe tener al menos 2 caracteres")
    .regex(/^[a-z0-9-]+$/, "Solo se permiten minúsculas, números y guiones"),
  city: z.string().min(2, "La ciudad es obligatoria").default("Principal"),
  address: z.string().optional(),
  phone: z.string().optional(),
});
export type CreateBranchDto = z.infer<typeof CreateBranchSchema>;

export const UpdateBranchSchema = z.object({
  name: z.string().min(2, "El nombre de la sede es obligatorio").optional(),
  city: z.string().min(2, "La ciudad es obligatoria").optional(),
  address: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateBranchDto = z.infer<typeof UpdateBranchSchema>;

export const CreateCashRegisterSchema = z.object({
  name: z.string().min(2, "El nombre de la caja es obligatorio"),
});
export type CreateCashRegisterDto = z.infer<typeof CreateCashRegisterSchema>;

export const UpdateCashRegisterSchema = z.object({
  name: z.string().min(2, "El nombre de la caja es obligatorio").optional(),
  isActive: z.boolean().optional(),
});
export type UpdateCashRegisterDto = z.infer<typeof UpdateCashRegisterSchema>;

export const CreateStationSchema = z.object({
  name: z.string().min(2, "El nombre de la estación es obligatorio"),
  key: z
    .string()
    .min(2, "La clave debe tener al menos 2 caracteres")
    .regex(/^[A-Z0-9_]+$/, "La clave solo admite mayúsculas, números y guión bajo"),
  sortOrder: z.number().int().default(0),
});
export type CreateStationDto = z.infer<typeof CreateStationSchema>;

export const UpdateStationSchema = z.object({
  name: z.string().min(2, "El nombre de la estación es obligatorio").optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateStationDto = z.infer<typeof UpdateStationSchema>;
