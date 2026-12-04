import { z } from "zod";
import { PaymentMethodSchema } from "../enums";
import { CreateCustomerSchema } from "./customers";

export const PaymentInputSchema = z.object({
  method: PaymentMethodSchema,
  amountCop: z.number().int().min(0).max(2_000_000_000),
  reference: z.string().trim().max(120).optional(),
});
export type PaymentInputDto = z.infer<typeof PaymentInputSchema>;

export const CreatePaymentsSchema = z.object({
  payments: z.array(PaymentInputSchema).min(1).max(20),
  cashRegisterId: z.string().min(1).max(64).optional(),
  customerId: z.string().min(1).max(64).optional().nullable(),
  customer: CreateCustomerSchema.optional(),
  clientUuid: z.string().min(8).max(100).optional(),
});
export type CreatePaymentsDto = z.infer<typeof CreatePaymentsSchema>;
