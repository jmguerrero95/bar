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

export const QuickSwitchPinSchema = z.object({
  pin: z.string().regex(/^\d{4,6}$/, "El PIN rápido debe tener entre 4 y 6 dígitos"),
});
export type QuickSwitchPinDto = z.infer<typeof QuickSwitchPinSchema>;