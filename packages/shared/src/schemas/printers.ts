import { z } from "zod";
import { PrinterRoleSchema, PrinterTypeSchema } from "../enums";

export const CreatePrinterSchema = z.object({
  name: z.string().min(1, "El nombre de la impresora es obligatorio"),
  type: PrinterTypeSchema,
  host: z.string().nullable().optional(),
  port: z.number().int().min(1).max(65535).default(9100),
  widthMm: z.union([z.literal(58), z.literal(80)]).default(80),
  role: PrinterRoleSchema,
  stationId: z.string().min(1).nullable().optional(),
  openCashDrawer: z.boolean().default(false),
});
export type CreatePrinterDto = z.infer<typeof CreatePrinterSchema>;

export const UpdatePrinterSchema = z.object({
  name: z.string().min(1, "El nombre de la impresora es obligatorio").optional(),
  type: PrinterTypeSchema.optional(),
  host: z.string().nullable().optional(),
  port: z.number().int().min(1).max(65535).optional(),
  widthMm: z.union([z.literal(58), z.literal(80)]).optional(),
  role: PrinterRoleSchema.optional(),
  stationId: z.string().min(1).nullable().optional(),
  openCashDrawer: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
export type UpdatePrinterDto = z.infer<typeof UpdatePrinterSchema>;
