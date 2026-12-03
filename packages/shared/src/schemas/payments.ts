import { z } from "zod";
import { PaymentMethodSchema } from "../enums";
import { CreateCustomerSchema } from "./customers";

export const PaymentInputSchema = z.object({
  method: PaymentMethodSchema,
  amountCop: z.number().int().min(0),
  reference: z.string().optional(),
});
export type PaymentInputDto = z.infer<typeof PaymentInputSchema>;

export const CreatePaymentsSchema = z.object({
  payments: z.array(PaymentInputSchema).min(1),
  cashRegisterId: z.string().min(1).optional(),
  customerId: z.string().min(1).optional().nullable(),
  customer: CreateCustomerSchema.optional(),
});
export type CreatePaymentsDto = z.infer<typeof CreatePaymentsSchema>;
