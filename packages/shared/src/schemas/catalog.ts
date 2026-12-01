import { z } from "zod";

export const CreateProductSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().min(1),
  priceCop: z.number().int().min(0),
  trackInventory: z.boolean().default(true),
  stock: z.number().int().default(0),
  minStock: z.number().int().default(5),
  sendToKds: z.boolean().default(true),
});
export type CreateProductDto = z.infer<typeof CreateProductSchema>;

export const UpdateProductSchema = z.object({
  categoryId: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  priceCop: z.number().int().min(0).optional(),
  trackInventory: z.boolean().optional(),
  stock: z.number().int().optional(),
  minStock: z.number().int().optional(),
  sendToKds: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateProductDto = z.infer<typeof UpdateProductSchema>;

export const AdjustStockSchema = z.object({
  stock: z.number().int().min(0),
});

export const UpdateCategorySchema = z.object({
  name: z.string().min(1).optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateCategoryDto = z.infer<typeof UpdateCategorySchema>;
export type AdjustStockDto = z.infer<typeof AdjustStockSchema>;

export const CreateCategorySchema = z.object({
  name: z.string().min(1),
  sortOrder: z.number().int().default(0),
});
export type CreateCategoryDto = z.infer<typeof CreateCategorySchema>;