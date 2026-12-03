import { z } from "zod";

export const PurchaseItemInputSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(1),
  unitCostCop: z.number().int().min(0),
});
export type PurchaseItemInputDto = z.infer<typeof PurchaseItemInputSchema>;

export const CreatePurchaseSchema = z.object({
  supplierName: z.string().trim().min(2, "Ingresa el nombre del proveedor").max(160),
  invoiceNumber: z.string().trim().max(60).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
  purchasedAt: z.string().datetime().optional(),
  items: z.array(PurchaseItemInputSchema).min(1, "Agrega al menos un producto a la compra"),
});
export type CreatePurchaseDto = z.infer<typeof CreatePurchaseSchema>;
