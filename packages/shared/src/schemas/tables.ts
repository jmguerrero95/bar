import { z } from "zod";
import { TableShapeSchema } from "../enums";

export const UpdateTableStatusSchema = z.object({
  status: z.enum(["OCCUPIED", "PAYING"]),
});
export type UpdateTableStatusDto = z.infer<typeof UpdateTableStatusSchema>;

export const CreateTableSchema = z.object({
  name: z.string().min(1, "El nombre es obligatorio"),
  number: z.number().int().min(1, "El número debe ser mayor o igual a 1"),
  capacity: z.number().int().min(1).max(50).default(4),
  zone: z.string().min(1, "La zona es obligatoria").default("Salón Principal"),
  zoneId: z.string().min(1).max(64).optional().nullable(),
  posX: z.number().int().min(0).max(23).optional().nullable(),
  posY: z.number().int().min(0).max(15).optional().nullable(),
  width: z.number().int().min(1).max(6).default(1),
  height: z.number().int().min(1).max(6).default(1),
  shape: TableShapeSchema.default("SQUARE"),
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
  zoneId: z.string().min(1).max(64).optional().nullable(),
  posX: z.number().int().min(0).max(23).optional().nullable(),
  posY: z.number().int().min(0).max(15).optional().nullable(),
  width: z.number().int().min(1).max(6).optional(),
  height: z.number().int().min(1).max(6).optional(),
  shape: TableShapeSchema.optional(),
  isVip: z.boolean().optional(),
  minConsumptionCop: z.number().int().min(0).optional(),
  depositCop: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateTableDto = z.infer<typeof UpdateTableSchema>;

export const JoinTablesGroupSchema = z.object({
  primaryTableId: z.string().min(1).max(64),
  tableIds: z.array(z.string().min(1).max(64)).min(2).max(12),
  name: z.string().trim().min(1).max(60).optional(),
  minConsumptionCop: z.number().int().min(0).optional(),
});
export type JoinTablesGroupDto = z.infer<typeof JoinTablesGroupSchema>;

export const DetachTableFromGroupSchema = z.object({
  tableId: z.string().min(1).max(64),
});
export type DetachTableFromGroupDto = z.infer<typeof DetachTableFromGroupSchema>;
