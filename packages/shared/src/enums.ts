import { z } from "zod";

export const UserRoleValues = ["OWNER", "CASHIER", "WAITER", "BARTENDER"] as const;
export const UserRoleSchema = z.enum(UserRoleValues);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const TableStatusValues = ["FREE", "OCCUPIED", "PAYING"] as const;
export const TableStatusSchema = z.enum(TableStatusValues);
export type TableStatus = z.infer<typeof TableStatusSchema>;

export const TableShapeValues = ["SQUARE", "ROUND", "RECT", "VIP_BOOTH"] as const;
export const TableShapeSchema = z.enum(TableShapeValues);
export type TableShape = z.infer<typeof TableShapeSchema>;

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

export const PlanTypeValues = [
  "SMALL",
  "MEDIUM",
  "NIGHTCLUB",
  "LARGE",
  "CUSTOM",
] as const;
export const PlanTypeSchema = z.enum(PlanTypeValues);
export type PlanType = z.infer<typeof PlanTypeSchema>;

export const BillingCycleValues = ["MONTHLY", "QUARTERLY", "ANNUAL"] as const;
export const BillingCycleSchema = z.enum(BillingCycleValues);
export type BillingCycle = z.infer<typeof BillingCycleSchema>;

export const SubscriptionPaymentMethodValues = [
  "TRANSFER",
  "NEQUI",
  "CARD",
  "CASH",
  "OTHER",
] as const;
export const SubscriptionPaymentMethodSchema = z.enum(
  SubscriptionPaymentMethodValues,
);
export type SubscriptionPaymentMethod = z.infer<
  typeof SubscriptionPaymentMethodSchema
>;

export const PrinterTypeValues = ["NETWORK", "USB", "BROWSER"] as const;
export const PrinterTypeSchema = z.enum(PrinterTypeValues);
export type PrinterType = z.infer<typeof PrinterTypeSchema>;

export const PrinterRoleValues = ["CASHIER", "STATION"] as const;
export const PrinterRoleSchema = z.enum(PrinterRoleValues);
export type PrinterRole = z.infer<typeof PrinterRoleSchema>;

export const PrintJobKindValues = [
  "STATION_TICKET",
  "PRECHECK",
  "RECEIPT",
  "Z_REPORT",
  "TEST",
  "COVER_TICKET",
] as const;
export const PrintJobKindSchema = z.enum(PrintJobKindValues);
export type PrintJobKind = z.infer<typeof PrintJobKindSchema>;

export const CoverStatusValues = [
  "ACTIVE",
  "EXHAUSTED",
  "EXPIRED",
  "CANCELLED",
] as const;
export const CoverStatusSchema = z.enum(CoverStatusValues);
export type CoverStatus = z.infer<typeof CoverStatusSchema>;

export const TalentCategoryValues = [
  "DJ",
  "SINGER",
  "BAND",
  "LIVE_SHOW",
  "HOST",
  "OTHER",
] as const;
export const TalentCategorySchema = z.enum(TalentCategoryValues);
export type TalentCategory = z.infer<typeof TalentCategorySchema>;

export const BookingStatusValues = [
  "DRAFT",
  "CONFIRMED",
  "PERFORMED",
  "CANCELLED",
] as const;
export const BookingStatusSchema = z.enum(BookingStatusValues);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

export const EventStatusValues = [
  "PLANNED",
  "ACTIVE",
  "COMPLETED",
  "CANCELLED",
] as const;
export const EventStatusSchema = z.enum(EventStatusValues);
export type EventStatus = z.infer<typeof EventStatusSchema>;

export const EventExpenseSourceValues = [
  "BANK_TRANSFER",
  "MAIN_SAFE",
  "SHIFT_CASH",
  "SUPPLIER_CREDIT",
] as const;
export const EventExpenseSourceSchema = z.enum(EventExpenseSourceValues);
export type EventExpenseSource = z.infer<typeof EventExpenseSourceSchema>;

export const ReservationStatusValues = [
  "PENDING",
  "CONFIRMED",
  "SEATED",
  "NO_SHOW",
  "CANCELLED",
] as const;
export const ReservationStatusSchema = z.enum(ReservationStatusValues);
export type ReservationStatus = z.infer<typeof ReservationStatusSchema>;

export const PriceRuleScopeValues = ["ALL", "CATEGORY", "PRODUCT"] as const;
export const PriceRuleScopeSchema = z.enum(PriceRuleScopeValues);
export type PriceRuleScope = z.infer<typeof PriceRuleScopeSchema>;

export const PriceRuleModeValues = [
  "PERCENT_DISCOUNT",
  "FIXED_PRICE",
  "FIXED_SURCHARGE",
] as const;
export const PriceRuleModeSchema = z.enum(PriceRuleModeValues);
export type PriceRuleMode = z.infer<typeof PriceRuleModeSchema>;

export const BottleKeepStatusValues = [
  "STORED",
  "RETRIEVED",
  "EXPIRED",
  "DISCARDED",
] as const;
export const BottleKeepStatusSchema = z.enum(BottleKeepStatusValues);
export type BottleKeepStatus = z.infer<typeof BottleKeepStatusSchema>;

export const TableCallKindValues = ["WAITER", "BILL", "ICE_GLASSES"] as const;
export const TableCallKindSchema = z.enum(TableCallKindValues);
export type TableCallKind = z.infer<typeof TableCallKindSchema>;

export const TableCallStatusValues = [
  "PENDING",
  "ACKNOWLEDGED",
  "RESOLVED",
] as const;
export const TableCallStatusSchema = z.enum(TableCallStatusValues);
export type TableCallStatus = z.infer<typeof TableCallStatusSchema>;

export const AuditActionValues = [
  "USER_CREATED",
  "USER_UPDATED",
  "USER_ACTIVATED",
  "USER_DEACTIVATED",
  "USER_ROLE_CHANGED",
  "PIN_CHANGED",
  "PASSWORD_CHANGED",
  "TABLE_CREATED",
  "TABLE_UPDATED",
  "TABLE_ACTIVATED",
  "TABLE_DEACTIVATED",
  "PRODUCT_PRICE_CHANGED",
  "ORDER_DISCOUNT_APPLIED",
  "PURCHASE_RECORDED",
  "DIAN_CONFIG_UPDATED",
  "DIAN_CREDIT_NOTE_ISSUED",
  "COVER_EMITTED",
  "COVER_REDEEMED",
  "VIP_PENALTY_APPLIED",
  "VIP_PENALTY_WAIVED",
  "PROMOTER_CREATED",
  "PROMOTER_UPDATED",
  "ZONE_CREATED",
  "ZONE_UPDATED",
  "FLOOR_LAYOUT_SAVED",
  "TABLE_GROUP_JOINED",
  "TABLE_GROUP_DETACHED",
  "AUTH_QUICK_SWITCH",
  "EVENT_CREATED",
  "EVENT_UPDATED",
  "EVENT_STATUS_CHANGED",
  "EVENT_TICKET_ISSUED",
  "EVENT_TICKET_CHECKIN",
  "TALENT_BOOKED",
  "TALENT_UPDATED",
  "EVENT_EXPENSE_RECORDED",
  "RESERVATION_CREATED",
  "RESERVATION_UPDATED",
  "RESERVATION_CHECKED_IN",
  "STOCK_TRANSFERRED",
  "PRICE_RULE_CREATED",
  "PRICE_RULE_UPDATED",
  "TIP_CONFIG_UPDATED",
  "BOTTLE_KEEP_STORED",
  "BOTTLE_KEEP_RETRIEVED",
  "BOTTLE_KEEP_UPDATED",
  "TABLE_CALL_RESOLVED",
] as const;
export const AuditActionSchema = z.enum(AuditActionValues);
export type AuditAction = z.infer<typeof AuditActionSchema>;

export const PrintJobStatusValues = ["PENDING", "SENT", "PRINTED", "FAILED"] as const;
export const PrintJobStatusSchema = z.enum(PrintJobStatusValues);
export type PrintJobStatus = z.infer<typeof PrintJobStatusSchema>;

export const DianEnvironmentValues = ["SANDBOX", "PRODUCTION"] as const;
export const DianEnvironmentSchema = z.enum(DianEnvironmentValues);
export type DianEnvironment = z.infer<typeof DianEnvironmentSchema>;

export const DianStatusValues = [
  "NOT_APPLICABLE",
  "PENDING",
  "ISSUED",
  "FAILED",
  "RETRY",
] as const;
export const DianStatusSchema = z.enum(DianStatusValues);
export type DianStatus = z.infer<typeof DianStatusSchema>;

export const DianTaxTypeValues = ["ICO", "IVA", "EXEMPT"] as const;
export const DianTaxTypeSchema = z.enum(DianTaxTypeValues);
export type DianTaxType = z.infer<typeof DianTaxTypeSchema>;

export const CustomerDocTypeValues = ["CC", "NIT", "CE", "PASAPORTE"] as const;
export const CustomerDocTypeSchema = z.enum(CustomerDocTypeValues);
export type CustomerDocType = z.infer<typeof CustomerDocTypeSchema>;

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

export const PrinterType = {
  NETWORK: "NETWORK",
  USB: "USB",
  BROWSER: "BROWSER",
} as const;

export const PrinterRole = {
  CASHIER: "CASHIER",
  STATION: "STATION",
} as const;

export const PrintJobKind = {
  STATION_TICKET: "STATION_TICKET",
  PRECHECK: "PRECHECK",
  RECEIPT: "RECEIPT",
  Z_REPORT: "Z_REPORT",
  TEST: "TEST",
  COVER_TICKET: "COVER_TICKET",
} as const;

export const CoverStatus = {
  ACTIVE: "ACTIVE",
  EXHAUSTED: "EXHAUSTED",
  EXPIRED: "EXPIRED",
  CANCELLED: "CANCELLED",
} as const;

export const PrintJobStatus = {
  PENDING: "PENDING",
  SENT: "SENT",
  PRINTED: "PRINTED",
  FAILED: "FAILED",
} as const;

export const TalentCategory = {
  DJ: "DJ",
  SINGER: "SINGER",
  BAND: "BAND",
  LIVE_SHOW: "LIVE_SHOW",
  HOST: "HOST",
  OTHER: "OTHER",
} as const;

export const BookingStatus = {
  DRAFT: "DRAFT",
  CONFIRMED: "CONFIRMED",
  PERFORMED: "PERFORMED",
  CANCELLED: "CANCELLED",
} as const;

export const EventStatus = {
  PLANNED: "PLANNED",
  ACTIVE: "ACTIVE",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
} as const;

export const EventExpenseSource = {
  BANK_TRANSFER: "BANK_TRANSFER",
  MAIN_SAFE: "MAIN_SAFE",
  SHIFT_CASH: "SHIFT_CASH",
  SUPPLIER_CREDIT: "SUPPLIER_CREDIT",
} as const;

export const ReservationStatus = {
  PENDING: "PENDING",
  CONFIRMED: "CONFIRMED",
  SEATED: "SEATED",
  NO_SHOW: "NO_SHOW",
  CANCELLED: "CANCELLED",
} as const;

export const PriceRuleScope = {
  ALL: "ALL",
  CATEGORY: "CATEGORY",
  PRODUCT: "PRODUCT",
} as const;

export const PriceRuleMode = {
  PERCENT_DISCOUNT: "PERCENT_DISCOUNT",
  FIXED_PRICE: "FIXED_PRICE",
  FIXED_SURCHARGE: "FIXED_SURCHARGE",
} as const;

export const BottleKeepStatus = {
  STORED: "STORED",
  RETRIEVED: "RETRIEVED",
  EXPIRED: "EXPIRED",
  DISCARDED: "DISCARDED",
} as const;

export const TableCallKind = {
  WAITER: "WAITER",
  BILL: "BILL",
  ICE_GLASSES: "ICE_GLASSES",
} as const;

export const TableCallStatus = {
  PENDING: "PENDING",
  ACKNOWLEDGED: "ACKNOWLEDGED",
  RESOLVED: "RESOLVED",
} as const;

export const PlanType = {
  SMALL: "SMALL",
  MEDIUM: "MEDIUM",
  NIGHTCLUB: "NIGHTCLUB",
  LARGE: "LARGE",
  CUSTOM: "CUSTOM",
} as const;

export const BillingCycle = {
  MONTHLY: "MONTHLY",
  QUARTERLY: "QUARTERLY",
  ANNUAL: "ANNUAL",
} as const;

export const SubscriptionPaymentMethod = {
  TRANSFER: "TRANSFER",
  NEQUI: "NEQUI",
  CARD: "CARD",
  CASH: "CASH",
  OTHER: "OTHER",
} as const;
