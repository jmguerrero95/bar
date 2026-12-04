import { z } from "zod";
import {
  BottleKeepStatusSchema,
  PriceRuleModeSchema,
  PriceRuleScopeSchema,
  TableCallKindSchema,
} from "../enums";

export const CreateStockTransferSchema = z
  .object({
    productId: z.string().min(1),
    fromStationId: z.string().min(1).nullable().optional(),
    toStationId: z.string().min(1).nullable().optional(),
    quantity: z.number().int().min(1).max(10000),
    notes: z.string().trim().max(300).optional(),
  })
  .refine((v) => Boolean(v.fromStationId || v.toStationId), {
    message: "Debes indicar al menos una barra de origen o destino",
    path: ["toStationId"],
  })
  .refine((v) => (v.fromStationId ?? null) !== (v.toStationId ?? null), {
    message: "El origen y el destino no pueden ser iguales",
    path: ["toStationId"],
  });

const TimeHhmmSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida (formato HH:mm)");

export const CreatePriceRuleSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    branchId: z.string().min(1).nullable().optional(),
    scope: PriceRuleScopeSchema.default("CATEGORY"),
    categoryId: z.string().min(1).nullable().optional(),
    productId: z.string().min(1).nullable().optional(),
    mode: PriceRuleModeSchema.default("PERCENT_DISCOUNT"),
    value: z.number().int().min(0).max(50000000),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    startTime: TimeHhmmSchema,
    endTime: TimeHhmmSchema,
    priority: z.number().int().min(0).max(100).default(0),
    isActive: z.boolean().default(true),
  })
  .refine(
    (v) => v.mode !== "PERCENT_DISCOUNT" || (v.value >= 1 && v.value <= 100),
    {
      message: "El porcentaje de descuento debe estar entre 1% y 100%",
      path: ["value"],
    },
  )
  .refine((v) => v.scope !== "PRODUCT" || Boolean(v.productId), {
    message: "Selecciona un producto para esta regla",
    path: ["productId"],
  })
  .refine((v) => v.scope !== "CATEGORY" || Boolean(v.categoryId), {
    message: "Selecciona una categoría para esta regla",
    path: ["categoryId"],
  });

export const UpdatePriceRuleSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  branchId: z.string().min(1).nullable().optional(),
  scope: PriceRuleScopeSchema.optional(),
  categoryId: z.string().min(1).nullable().optional(),
  productId: z.string().min(1).nullable().optional(),
  mode: PriceRuleModeSchema.optional(),
  value: z.number().int().min(0).max(50000000).optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  startTime: TimeHhmmSchema.optional(),
  endTime: TimeHhmmSchema.optional(),
  priority: z.number().int().min(0).max(100).optional(),
  isActive: z.boolean().optional(),
});

export const UpdateTipConfigSchema = z
  .object({
    tipPoolEnabled: z.boolean(),
    tipWaiterPct: z.number().int().min(0).max(100),
    tipBartenderPct: z.number().int().min(0).max(100),
    tipCashierPct: z.number().int().min(0).max(100),
    tipHousePct: z.number().int().min(0).max(100),
  })
  .refine(
    (v) =>
      v.tipWaiterPct + v.tipBartenderPct + v.tipCashierPct + v.tipHousePct ===
      100,
    {
      message: "La suma de porcentajes de propina debe ser exactamente 100%",
      path: ["tipWaiterPct"],
    },
  );

export const CreateBottleKeepSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(5).max(40),
  customerDoc: z.string().trim().max(40).optional(),
  productId: z.string().min(1),
  orderId: z.string().min(1).nullable().optional(),
  remainingPct: z.number().int().min(5).max(100).default(50),
  remainingDesc: z.string().trim().max(80).optional(),
  expiryDays: z.number().int().min(1).max(180).default(30),
  notes: z.string().trim().max(400).optional(),
});

export const UpdateBottleKeepSchema = z.object({
  remainingPct: z.number().int().min(0).max(100).optional(),
  remainingDesc: z.string().trim().max(80).optional(),
  status: BottleKeepStatusSchema.optional(),
  notes: z.string().trim().max(400).optional(),
});

export const CreatePublicTableCallSchema = z.object({
  tableNumber: z.number().int().min(1).max(9999),
  kind: TableCallKindSchema.default("WAITER"),
  note: z.string().trim().max(160).optional(),
});

export type CreateStockTransferInput = z.infer<typeof CreateStockTransferSchema>;
export type CreatePriceRuleInput = z.infer<typeof CreatePriceRuleSchema>;
export type UpdatePriceRuleInput = z.infer<typeof UpdatePriceRuleSchema>;
export type UpdateTipConfigInput = z.infer<typeof UpdateTipConfigSchema>;
export type CreateBottleKeepInput = z.infer<typeof CreateBottleKeepSchema>;
export type UpdateBottleKeepInput = z.infer<typeof UpdateBottleKeepSchema>;
export type CreatePublicTableCallInput = z.infer<typeof CreatePublicTableCallSchema>;
