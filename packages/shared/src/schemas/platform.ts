import { z } from "zod";
import {
  BillingCycleSchema,
  PlanTypeSchema,
  SubscriptionPaymentMethodSchema,
  TenantStatusSchema,
} from "../enums";
import { BusinessModeSchema } from "../plans";

export const PlatformLoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});
export type PlatformLoginDto = z.infer<typeof PlatformLoginSchema>;

const CommercialFieldsSchema = {
  billingCycle: BillingCycleSchema.optional(),
  monthlyPriceCop: z.number().int().min(0).max(100000000).optional(),
  extraBranchPriceCop: z.number().int().min(0).max(50000000).optional(),
  setupFeeCop: z.number().int().min(0).max(100000000).optional(),
  customPlanLabel: z.string().trim().max(80).nullable().optional(),
  billingContactName: z.string().trim().max(120).nullable().optional(),
  billingContactPhone: z.string().trim().max(40).nullable().optional(),
  billingContactEmail: z.string().trim().max(120).nullable().optional(),
  commercialNotes: z.string().trim().max(1000).nullable().optional(),
};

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
  ...CommercialFieldsSchema,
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
  ...CommercialFieldsSchema,
});
export type UpdateTenantDto = z.infer<typeof UpdateTenantSchema>;

export const ResetOwnerCredentialsSchema = z.object({
  password: z.string().min(6).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
});
export type ResetOwnerCredentialsDto = z.infer<typeof ResetOwnerCredentialsSchema>;

export const RecordSubscriptionPaymentSchema = z.object({
  amountCop: z.number().int().positive().max(500000000),
  periodDays: z.number().int().min(1).max(730).default(30),
  method: SubscriptionPaymentMethodSchema.default("TRANSFER"),
  reference: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
  paidAt: z.string().datetime().optional(),
  activateTenant: z.boolean().default(true),
  extendSubscription: z.boolean().default(true),
});
export type RecordSubscriptionPaymentInput = z.infer<
  typeof RecordSubscriptionPaymentSchema
>;
