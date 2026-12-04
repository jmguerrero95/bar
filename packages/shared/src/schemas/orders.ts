import { z } from "zod";
import { OrderTypeSchema } from "../enums";

const MAX_COP = 2_000_000_000;

export const CreateOrderSchema = z.object({
  type: OrderTypeSchema,
  tableId: z.string().min(1).max(64).optional(),
  notes: z.string().max(300).optional(),
  promoterId: z.string().min(1).max(64).optional().nullable(),
  clientUuid: z.string().min(4).max(120).optional(),
  offlineCreatedAt: z.string().max(64).optional(),
});
export type CreateOrderDto = z.infer<typeof CreateOrderSchema>;

export const AddOrderItemInputSchema = z.object({
  productId: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(500).default(1),
  notes: z.string().max(200).optional(),
});
export type AddOrderItemInputDto = z.infer<typeof AddOrderItemInputSchema>;

export const AddOrderItemsSchema = z.object({
  items: z.array(AddOrderItemInputSchema).min(1).max(100),
});
export type AddOrderItemsDto = z.infer<typeof AddOrderItemsSchema>;

export const MoveTableSchema = z.object({
  targetTableId: z.string().min(1).max(64),
});
export type MoveTableDto = z.infer<typeof MoveTableSchema>;

export const MergeOrderSchema = z.object({
  targetOrderId: z.string().min(1).max(64),
});
export type MergeOrderDto = z.infer<typeof MergeOrderSchema>;

export const VoidItemSchema = z.object({
  adminPin: z.string().min(4).max(6),
  reason: z.string().trim().min(1).max(200),
});
export type VoidItemDto = z.infer<typeof VoidItemSchema>;

export const MarkRoundReadySchema = z.object({
  orderId: z.string().min(1).max(64),
  roundNumber: z.number().int().min(1).max(10000),
});
export type MarkRoundReadyDto = z.infer<typeof MarkRoundReadySchema>;

export const ApplyDiscountSchema = z.object({
  type: z.enum(["PERCENT", "AMOUNT"]),
  value: z.number().int().min(0).max(MAX_COP),
  reason: z.string().trim().min(2).max(200),
  adminPin: z.string().min(4).max(6),
});
export type ApplyDiscountDto = z.infer<typeof ApplyDiscountSchema>;

export const UpdateTipSchema = z.object({
  tipCop: z.number().int().min(0).max(MAX_COP),
});
export type UpdateTipDto = z.infer<typeof UpdateTipSchema>;

export const SplitOrderSchema = z.object({
  items: z
    .array(
      z.object({
        orderItemId: z.string().min(1).max(64),
        quantity: z.number().int().min(1).max(500),
      }),
    )
    .min(1)
    .max(200),
});
export type SplitOrderDto = z.infer<typeof SplitOrderSchema>;

export const WaiveVipPenaltySchema = z.object({
  adminPin: z.string().min(4).max(6),
  reason: z.string().trim().min(2, "Ingresa el motivo de exoneración").max(200),
});
export type WaiveVipPenaltyDto = z.infer<typeof WaiveVipPenaltySchema>;

export const ApplyVipPenaltySchema = z.object({
  penaltyCop: z.number().int().min(0).max(MAX_COP).optional(),
});
export type ApplyVipPenaltyDto = z.infer<typeof ApplyVipPenaltySchema>;

export const AssignPromoterSchema = z.object({
  promoterId: z.string().min(1).max(64).nullable(),
});
export type AssignPromoterDto = z.infer<typeof AssignPromoterSchema>;