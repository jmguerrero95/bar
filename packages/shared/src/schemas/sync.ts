import { z } from "zod";

export const SyncActionSchema = z.enum([
  "CREATE_ORDER",
  "ADD_ITEMS",
  "CANCEL_ORDER",
  "RECORD_PAYMENT",
]);
export type SyncAction = z.infer<typeof SyncActionSchema>;

export const SyncMutationSchema = z.object({
  idempotencyKey: z.string().min(4).max(120),
  action: SyncActionSchema,
  timestamp: z.string().min(4).max(60),
  payloadJson: z.record(z.unknown()),
});
export type SyncMutationDto = z.infer<typeof SyncMutationSchema>;

export const SyncBatchSchema = z.object({
  mutations: z.array(SyncMutationSchema).min(1).max(200),
});
export type SyncBatchDto = z.infer<typeof SyncBatchSchema>;
