import { z } from "zod";
import { UserRoleSchema } from "../enums";

const UsernameSchema = z
  .string()
  .min(3, "El usuario debe tener al menos 3 caracteres")
  .regex(/^[a-z0-9-]+$/, "Solo se permiten minúsculas, números y guiones");

const PinSchema = z
  .string()
  .regex(/^\d{4,6}$/, "El PIN debe tener entre 4 y 6 dígitos numéricos");

export const CreateUserSchema = z.object({
  name: z.string().min(2, "El nombre debe tener al menos 2 caracteres"),
  username: UsernameSchema,
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres"),
  role: UserRoleSchema,
  pin: PinSchema.optional(),
  quickPin: PinSchema.optional().nullable(),
  allBranches: z.boolean().optional(),
  branchIds: z.array(z.string().min(1)).optional(),
  allZones: z.boolean().optional(),
  zoneIds: z.array(z.string().min(1)).optional(),
});
export type CreateUserDto = z.infer<typeof CreateUserSchema>;

export const UpdateUserSchema = z.object({
  name: z.string().min(2, "El nombre debe tener al menos 2 caracteres").optional(),
  role: UserRoleSchema.optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres").optional(),
  pin: PinSchema.nullable().optional(),
  quickPin: PinSchema.nullable().optional(),
  allBranches: z.boolean().optional(),
  branchIds: z.array(z.string().min(1)).optional(),
  allZones: z.boolean().optional(),
  zoneIds: z.array(z.string().min(1)).optional(),
});
export type UpdateUserDto = z.infer<typeof UpdateUserSchema>;
