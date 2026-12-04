import { z } from "zod";

export const TelegramScopeSchema = z.enum(["TENANT", "BRANCH"]);
export type TelegramScope = z.infer<typeof TelegramScopeSchema>;

export const UpdateTelegramConfigSchema = z.object({
  scope: TelegramScopeSchema.optional(),
  telegramEnabled: z.boolean(),
  telegramBotToken: z.string().trim().max(255).nullable().optional(),
  telegramChatId: z.string().trim().max(120).nullable().optional(),
  telegramAlertOnShortage: z.boolean(),
  telegramAlertOnDiscounts: z.boolean(),
  telegramAlertOnVoids: z.boolean(),
  telegramAlertOnVipWaive: z.boolean(),
  telegramDiscountThresholdPct: z.number().int().min(0).max(100),
  telegramVoidThresholdCop: z.number().int().min(0).max(100_000_000),
});
export type UpdateTelegramConfigDto = z.infer<typeof UpdateTelegramConfigSchema>;

export const TestTelegramMessageSchema = z.object({
  scope: TelegramScopeSchema.optional(),
  telegramBotToken: z.string().trim().max(255).optional(),
  telegramChatId: z.string().trim().max(120).optional(),
});
export type TestTelegramMessageDto = z.infer<typeof TestTelegramMessageSchema>;
