import { z } from "zod";
import { DianEnvironmentSchema, DianTaxTypeSchema } from "../enums";

export const DianConfigSchema = z.object({
  dianEnabled: z.boolean().default(false),
  dianEnvironment: DianEnvironmentSchema.default("SANDBOX"),
  dianApiKey: z.string().trim().optional().nullable(),
  dianCompanyId: z.string().trim().optional().nullable(),
  dianLegalName: z.string().trim().optional().nullable(),
  dianNit: z.string().trim().optional().nullable(),
  dianTaxType: DianTaxTypeSchema.default("ICO"),
  dianTaxRate: z.number().int().min(0).max(50).default(8),
  dianPrefix: z.string().trim().max(10).optional().nullable(),
  dianResolution: z.string().trim().max(40).optional().nullable(),
  dianResolutionDate: z.string().optional().nullable(),
  dianRangeFrom: z.number().int().min(1).optional().nullable(),
  dianRangeTo: z.number().int().min(1).optional().nullable(),
  dianTechnicalKey: z.string().trim().optional().nullable(),
  dianNextNumber: z.number().int().min(1).optional(),
});
export type DianConfigDto = z.infer<typeof DianConfigSchema>;

export const DianCreditNoteSchema = z.object({
  reason: z.string().trim().min(3, "Ingresa el motivo de la nota crédito").max(250),
});
export type DianCreditNoteDto = z.infer<typeof DianCreditNoteSchema>;
