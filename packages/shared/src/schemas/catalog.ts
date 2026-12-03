import { z } from "zod";

export const ComboComponentInputSchema = z.object({
  componentProductId: z.string().min(1),
  quantity: z.number().int().min(1).max(100),
});
export type ComboComponentInputDto = z.infer<typeof ComboComponentInputSchema>;

export const CreateProductSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().min(1),
  priceCop: z.number().int().min(0),
  costCop: z.number().int().min(0).default(0),
  trackInventory: z.boolean().default(true),
  stock: z.number().int().default(0),
  minStock: z.number().int().default(5),
  sendToKds: z.boolean().default(true),
  stationKey: z
    .string()
    .regex(/^[A-Z0-9_]+$/)
    .default("BAR"),
  isCombo: z.boolean().default(false),
  isPortion: z.boolean().default(false),
  parentProductId: z.string().min(1).nullable().optional(),
  portionsPerBottle: z.number().int().min(2).max(200).nullable().optional(),
  trackBottleCount: z.boolean().default(false),
  comboComponents: z.array(ComboComponentInputSchema).optional(),
});
export type CreateProductDto = z.infer<typeof CreateProductSchema>;

export const UpdateProductSchema = z.object({
  categoryId: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  priceCop: z.number().int().min(0).optional(),
  costCop: z.number().int().min(0).optional(),
  trackInventory: z.boolean().optional(),
  stock: z.number().int().optional(),
  minStock: z.number().int().optional(),
  sendToKds: z.boolean().optional(),
  stationKey: z
    .string()
    .regex(/^[A-Z0-9_]+$/)
    .optional(),
  isCombo: z.boolean().optional(),
  isPortion: z.boolean().optional(),
  parentProductId: z.string().min(1).nullable().optional(),
  portionsPerBottle: z.number().int().min(2).max(200).nullable().optional(),
  trackBottleCount: z.boolean().optional(),
  comboComponents: z.array(ComboComponentInputSchema).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateProductDto = z.infer<typeof UpdateProductSchema>;

export const UpdateBranchProductSchema = z.object({
  priceCopOverride: z.number().int().min(0).nullable().optional(),
  stock: z.number().int().optional(),
  minStock: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  stationId: z.string().min(1).nullable().optional(),
});
export type UpdateBranchProductDto = z.infer<typeof UpdateBranchProductSchema>;

export const AdjustStockSchema = z.object({
  stock: z.number().int().min(0),
});
export type AdjustStockDto = z.infer<typeof AdjustStockSchema>;

export const UpdateCategorySchema = z.object({
  name: z.string().min(1).optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateCategoryDto = z.infer<typeof UpdateCategorySchema>;

export const CreateCategorySchema = z.object({
  name: z.string().min(1),
  sortOrder: z.number().int().default(0),
});
export type CreateCategoryDto = z.infer<typeof CreateCategorySchema>;
