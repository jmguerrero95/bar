-- V3.2 Enterprise Hardening: Concurrency Partial Unique Indexes, Payment Idempotency & Financial Integrity

-- 1. Payment offline/retry idempotency column & unique key
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "clientUuid" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "payments_tenantId_branchId_clientUuid_key"
  ON "payments"("tenantId", "branchId", "clientUuid");

-- 2. Partial unique indexes preventing race conditions at PostgreSQL engine level
CREATE UNIQUE INDEX IF NOT EXISTS "orders_one_open_per_table_key"
  ON "orders"("tableId")
  WHERE "tableId" IS NOT NULL AND "status" = 'OPEN';

CREATE UNIQUE INDEX IF NOT EXISTS "cash_shifts_one_open_per_register_key"
  ON "cash_shifts"("cashRegisterId")
  WHERE "status" = 'OPEN';

CREATE UNIQUE INDEX IF NOT EXISTS "orders_branch_dian_number_key"
  ON "orders"("branchId", "dianNumber")
  WHERE "dianNumber" IS NOT NULL;

-- 3. Financial and balance CHECK constraints (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_tickets_remaining_non_negative') THEN
    ALTER TABLE "cover_tickets"
      ADD CONSTRAINT "cover_tickets_remaining_non_negative"
      CHECK ("remainingBalanceCop" >= 0 AND "remainingBalanceCop" <= "faceValueCop");
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_amounts_non_negative') THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_amounts_non_negative"
      CHECK ("subtotalCop" >= 0 AND "discountCop" >= 0 AND "tipCop" >= 0 AND "totalCop" >= 0 AND "paidCop" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_amount_non_negative') THEN
    ALTER TABLE "payments"
      ADD CONSTRAINT "payments_amount_non_negative"
      CHECK ("amountCop" >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_items_quantity_positive') THEN
    ALTER TABLE "order_items"
      ADD CONSTRAINT "order_items_quantity_positive"
      CHECK ("quantity" > 0 AND "unitPriceCop" >= 0 AND "totalPriceCop" >= 0);
  END IF;
END $$;

-- 4. Financial/Audit FK onDelete RESTRICT hardening
ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_orderId_fkey";
ALTER TABLE "payments" ADD CONSTRAINT "payments_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "cash_movements" DROP CONSTRAINT IF EXISTS "cash_movements_cashShiftId_fkey";
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_cashShiftId_fkey"
  FOREIGN KEY ("cashShiftId") REFERENCES "cash_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "void_logs" DROP CONSTRAINT IF EXISTS "void_logs_orderId_fkey";
ALTER TABLE "void_logs" ADD CONSTRAINT "void_logs_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "void_logs" DROP CONSTRAINT IF EXISTS "void_logs_orderItemId_fkey";
ALTER TABLE "void_logs" ADD CONSTRAINT "void_logs_orderItemId_fkey"
  FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "cover_redemptions" DROP CONSTRAINT IF EXISTS "cover_redemptions_orderId_fkey";
ALTER TABLE "cover_redemptions" ADD CONSTRAINT "cover_redemptions_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
