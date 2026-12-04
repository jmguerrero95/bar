import { z } from "zod";
import { TableShapeSchema } from "../enums";

export const FloorLandmarkKindValues = ["BAR", "DJ", "STAGE", "ENTRANCE", "RESTROOMS"] as const;
export const FloorLandmarkKindSchema = z.enum(FloorLandmarkKindValues);
export type FloorLandmarkKind = z.infer<typeof FloorLandmarkKindSchema>;

export const FloorLandmarkSchema = z.object({
  id: z.string().min(1).max(64),
  kind: FloorLandmarkKindSchema,
  label: z.string().trim().min(1).max(40),
  posX: z.number().int().min(0).max(23),
  posY: z.number().int().min(0).max(15),
  width: z.number().int().min(1).max(12).default(2),
  height: z.number().int().min(1).max(8).default(1),
});
export type FloorLandmarkDto = z.infer<typeof FloorLandmarkSchema>;

export const CreateZoneSchema = z.object({
  name: z.string().trim().min(1, "El nombre de la zona es obligatorio").max(60),
  floorNumber: z.number().int().min(1).max(20).default(1),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color hex inválido")
    .default("#F59E0B"),
  sortOrder: z.number().int().min(0).max(999).default(0),
  defaultStationId: z.string().min(1).max(64).nullable().optional(),
});
export type CreateZoneDto = z.infer<typeof CreateZoneSchema>;

export const UpdateZoneSchema = z.object({
  name: z.string().trim().min(1, "El nombre de la zona es obligatorio").max(60).optional(),
  floorNumber: z.number().int().min(1).max(20).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color hex inválido")
    .optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  defaultStationId: z.string().min(1).max(64).nullable().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateZoneDto = z.infer<typeof UpdateZoneSchema>;

export const SaveFloorLayoutSchema = z.object({
  landmarks: z.array(FloorLandmarkSchema).max(30),
  tables: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        posX: z.number().int().min(0).max(23).nullable(),
        posY: z.number().int().min(0).max(15).nullable(),
        width: z.number().int().min(1).max(6).default(1),
        height: z.number().int().min(1).max(6).default(1),
        shape: TableShapeSchema.default("SQUARE"),
      }),
    )
    .max(150),
});
export type SaveFloorLayoutDto = z.infer<typeof SaveFloorLayoutSchema>;
