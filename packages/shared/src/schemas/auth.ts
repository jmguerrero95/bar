import { z } from "zod";

export const LoginSchema = z.object({
  tenantSlug: z.string().min(1),
  username: z.string().min(1),
  password: z.string().min(1),
});
export type LoginDto = z.infer<typeof LoginSchema>;

export const VerifyPinSchema = z.object({
  pin: z.string().min(4).max(6),
});
export type VerifyPinDto = z.infer<typeof VerifyPinSchema>;