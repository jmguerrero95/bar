import { z } from "zod";
import { PlanTypeSchema, TenantStatusSchema } from "../enums";
import { BusinessModeSchema } from "../plans";

export const PlatformLoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});
export type PlatformLoginDto = z.infer<typeof PlatformLoginSchema>;

export const CreateTenantSchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2).regex(/^[a-z0-9-]+$/),
  businessMode: BusinessModeSchema.default("BAR_LOCAL"),
  planType: PlanTypeSchema.default("SMALL"),
  status: z.enum(["TRIAL", "ACTIVE"]).default("TRIAL"),
  maxDevices: z.number().int().min(1).max(100).default(3),
  maxStations: z.number().int().min(1).max(20).default(1),
  maxBranches: z.number().int().min(1).max(100).default(1),
  branchName: z.string().min(2).max(80).optional(),
  branchCity: z.string().min(2).max(60).optional(),
  branchAddress: z.string().max(160).optional(),
  branchPhone: z.string().max(40).optional(),
  subscriptionEndsAt: z.string().datetime().nullable().optional(),
  features: z.record(z.boolean()).optional(),
  ownerName: z.string().min(2),
  ownerUsername: z.string().min(3).regex(/^[a-z0-9-]+$/),
  ownerPassword: z.string().min(6),
  ownerPin: z.string().regex(/^\d{4,6}$/),
  seedTemplate: z.boolean().default(true),
});
export type CreateTenantDto = z.infer<typeof CreateTenantSchema>;

export const UpdateTenantSchema = z.object({
  name: z.string().min(2).optional(),
  status: TenantStatusSchema.optional(),
  planType: PlanTypeSchema.optional(),
  maxDevices: z.number().int().min(1).max(100).optional(),
  maxStations: z.number().int().min(1).max(20).optional(),
  maxBranches: z.number().int().min(1).max(100).optional(),
  subscriptionEndsAt: z.string().datetime().nullable().optional(),
  features: z.record(z.boolean()).optional(),
});
export type UpdateTenantDto = z.infer<typeof UpdateTenantSchema>;

export const ResetOwnerCredentialsSchema = z.object({
  password: z.string().min(6).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
});
export type ResetOwnerCredentialsDto = z.infer<typeof ResetOwnerCredentialsSchema>;
