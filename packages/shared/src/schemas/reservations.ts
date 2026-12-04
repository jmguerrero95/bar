import { z } from "zod";
import { ReservationStatusSchema } from "../enums";

export const ReservationDepositMethodSchema = z.enum([
  "CASH",
  "NEQUI",
  "CARD",
  "TRANSFER",
]);

export const CreateReservationSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(5).max(40),
  customerDoc: z.string().trim().max(40).optional(),
  partySize: z.number().int().min(1).max(50).default(4),
  reservedFor: z.string().datetime(),
  expiresAt: z.string().datetime().nullable().optional(),
  tableId: z.string().min(1).nullable().optional(),
  eventId: z.string().min(1).nullable().optional(),
  promoterId: z.string().min(1).nullable().optional(),
  depositCop: z.number().int().min(0).max(50000000).default(0),
  depositMethod: ReservationDepositMethodSchema.nullable().optional(),
  depositPaid: z.boolean().default(false),
  notes: z.string().trim().max(500).optional(),
});

export const UpdateReservationSchema = CreateReservationSchema.partial().extend({
  status: ReservationStatusSchema.optional(),
});

export const CheckInReservationSchema = z.object({
  tableId: z.string().min(1).optional(),
  notes: z.string().trim().max(500).optional(),
});

export type CreateReservationInput = z.infer<typeof CreateReservationSchema>;
export type UpdateReservationInput = z.infer<typeof UpdateReservationSchema>;
export type CheckInReservationInput = z.infer<typeof CheckInReservationSchema>;
