import { z } from "zod";

export const UserRoleValues = ["OWNER", "CASHIER", "WAITER", "BARTENDER"] as const;
export const UserRoleSchema = z.enum(UserRoleValues);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const TableStatusValues = ["FREE", "OCCUPIED", "PAYING"] as const;
export const TableStatusSchema = z.enum(TableStatusValues);
export type TableStatus = z.infer<typeof TableStatusSchema>;

export const OrderTypeValues = ["TABLE", "QUICK_BAR"] as const;
export const OrderTypeSchema = z.enum(OrderTypeValues);
export type OrderType = z.infer<typeof OrderTypeSchema>;

export const OrderStatusValues = ["OPEN", "PAID", "CANCELLED"] as const;
export const OrderStatusSchema = z.enum(OrderStatusValues);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const OrderItemStatusValues = ["PENDING", "READY", "DELIVERED", "VOIDED"] as const;
export const OrderItemStatusSchema = z.enum(OrderItemStatusValues);
export type OrderItemStatus = z.infer<typeof OrderItemStatusSchema>;

export const PaymentMethodValues = ["CASH", "NEQUI", "CARD", "OTHER"] as const;
export const PaymentMethodSchema = z.enum(PaymentMethodValues);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const CashShiftStatusValues = ["OPEN", "CLOSED"] as const;
export const CashShiftStatusSchema = z.enum(CashShiftStatusValues);
export type CashShiftStatus = z.infer<typeof CashShiftStatusSchema>;

export const CashMovementTypeValues = ["EXPENSE", "INCOME"] as const;
export const CashMovementTypeSchema = z.enum(CashMovementTypeValues);
export type CashMovementType = z.infer<typeof CashMovementTypeSchema>;

export const TenantStatusValues = ["TRIAL", "ACTIVE", "SUSPENDED"] as const;
export const TenantStatusSchema = z.enum(TenantStatusValues);
export type TenantStatus = z.infer<typeof TenantStatusSchema>;

export const PlanTypeValues = ["SMALL", "MEDIUM", "LARGE"] as const;
export const PlanTypeSchema = z.enum(PlanTypeValues);
export type PlanType = z.infer<typeof PlanTypeSchema>;

// Convenience const objects (matching Prisma enum style)
export const UserRole = {
  OWNER: "OWNER",
  CASHIER: "CASHIER",
  WAITER: "WAITER",
  BARTENDER: "BARTENDER",
} as const;

export const TableStatus = {
  FREE: "FREE",
  OCCUPIED: "OCCUPIED",
  PAYING: "PAYING",
} as const;

export const OrderType = {
  TABLE: "TABLE",
  QUICK_BAR: "QUICK_BAR",
} as const;

export const OrderStatus = {
  OPEN: "OPEN",
  PAID: "PAID",
  CANCELLED: "CANCELLED",
} as const;

export const OrderItemStatus = {
  PENDING: "PENDING",
  READY: "READY",
  DELIVERED: "DELIVERED",
  VOIDED: "VOIDED",
} as const;

export const PaymentMethod = {
  CASH: "CASH",
  NEQUI: "NEQUI",
  CARD: "CARD",
  OTHER: "OTHER",
} as const;

export const CashShiftStatus = {
  OPEN: "OPEN",
  CLOSED: "CLOSED",
} as const;

export const CashMovementType = {
  EXPENSE: "EXPENSE",
  INCOME: "INCOME",
} as const;