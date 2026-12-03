import { z } from "zod";
import { CustomerDocTypeSchema } from "../enums";

export const CreateCustomerSchema = z.object({
  docType: CustomerDocTypeSchema.default("CC"),
  docNumber: z.string().trim().min(4).max(30),
  name: z.string().trim().min(2).max(160),
  email: z.string().trim().email().optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  address: z.string().trim().max(200).optional().or(z.literal("")),
});
export type CreateCustomerDto = z.infer<typeof CreateCustomerSchema>;

export const UpdateCustomerSchema = CreateCustomerSchema.partial();
export type UpdateCustomerDto = z.infer<typeof UpdateCustomerSchema>;
