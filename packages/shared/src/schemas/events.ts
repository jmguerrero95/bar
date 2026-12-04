import { z } from "zod";
import {
  BookingStatusSchema,
  EventExpenseSourceSchema,
  EventStatusSchema,
  PaymentMethodSchema,
  TalentCategorySchema,
} from "../enums";

export const CreateVenueEventSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  eventDate: z.string().datetime(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  maxCapacity: z.number().int().min(0).max(50000).default(0),
  vipMinConsumptionOverrideCop: z.number().int().min(0).max(100000000).nullable().optional(),
  vipDepositOverrideCop: z.number().int().min(0).max(100000000).nullable().optional(),
  coverCommissionOverridePct: z.number().int().min(0).max(50).nullable().optional(),
  vipCommissionOverridePct: z.number().int().min(0).max(50).nullable().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const UpdateVenueEventSchema = CreateVenueEventSchema.partial();

export const ChangeEventStatusSchema = z.object({
  status: EventStatusSchema,
});

export const CreateEventTicketTierSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    priceCop: z.number().int().min(0).max(50000000),
    consumableCop: z.number().int().min(0).max(50000000).default(0),
    quota: z.number().int().min(0).max(100000).default(0),
    validUntil: z.string().datetime().nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.consumableCop <= v.priceCop, {
    message: "El saldo consumible no puede superar el precio de la boleta",
    path: ["consumableCop"],
  });

export const UpdateEventTicketTierSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    priceCop: z.number().int().min(0).max(50000000).optional(),
    consumableCop: z.number().int().min(0).max(50000000).optional(),
    quota: z.number().int().min(0).max(100000).optional(),
    validUntil: z.string().datetime().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.priceCop === undefined ||
      v.consumableCop === undefined ||
      v.consumableCop <= v.priceCop,
    {
      message: "El saldo consumible no puede superar el precio de la boleta",
      path: ["consumableCop"],
    },
  );

export const IssueEventTicketSchema = z.object({
  ticketTierId: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
  paymentMethod: PaymentMethodSchema.default("CASH"),
  cashRegisterId: z.string().min(1).optional(),
  chargeToShift: z.boolean().default(true),
  promoterId: z.string().min(1).optional(),
  customerName: z.string().trim().max(120).optional(),
  customerDoc: z.string().trim().max(40).optional(),
});

export const CheckInTicketSchema = z.object({
  code: z.string().trim().min(2).max(40),
});

export const CreateTalentBookingSchema = z.object({
  eventId: z.string().min(1).nullable().optional(),
  artistName: z.string().trim().min(2).max(120),
  category: TalentCategorySchema.default("DJ"),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable().optional(),
  soundcheckAt: z.string().datetime().nullable().optional(),
  contactName: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  contactDoc: z.string().trim().max(40).optional(),
  managerUserId: z.string().min(1).nullable().optional(),
  agreedFeeCop: z.number().int().min(0).max(500000000).default(0),
  status: BookingStatusSchema.default("CONFIRMED"),
  riderNotes: z.string().trim().max(1000).optional(),
});

export const UpdateTalentBookingSchema = CreateTalentBookingSchema.partial();

export const CreateEventExpenseSchema = z
  .object({
    eventId: z.string().min(1).nullable().optional(),
    talentBookingId: z.string().min(1).nullable().optional(),
    concept: z.string().trim().min(2).max(160),
    amountCop: z.number().int().positive().max(500000000),
    paymentSource: EventExpenseSourceSchema.default("BANK_TRANSFER"),
    reference: z.string().trim().max(120).optional(),
    paidAt: z.string().datetime().optional(),
  })
  .refine((v) => Boolean(v.eventId || v.talentBookingId), {
    message: "Asocia el gasto a un evento o a un artista",
    path: ["eventId"],
  });

export const UpdateOccupancySchema = z.object({
  delta: z.number().int().min(-50).max(50).optional(),
  reset: z.boolean().optional(),
  maxCapacity: z.number().int().min(0).max(50000).optional(),
});

export type CreateVenueEventInput = z.infer<typeof CreateVenueEventSchema>;
export type UpdateVenueEventInput = z.infer<typeof UpdateVenueEventSchema>;
export type ChangeEventStatusInput = z.infer<typeof ChangeEventStatusSchema>;
export type CreateEventTicketTierInput = z.infer<typeof CreateEventTicketTierSchema>;
export type UpdateEventTicketTierInput = z.infer<typeof UpdateEventTicketTierSchema>;
export type IssueEventTicketInput = z.infer<typeof IssueEventTicketSchema>;
export type CheckInTicketInput = z.infer<typeof CheckInTicketSchema>;
export type CreateTalentBookingInput = z.infer<typeof CreateTalentBookingSchema>;
export type UpdateTalentBookingInput = z.infer<typeof UpdateTalentBookingSchema>;
export type CreateEventExpenseInput = z.infer<typeof CreateEventExpenseSchema>;
export type UpdateOccupancyInput = z.infer<typeof UpdateOccupancySchema>;
