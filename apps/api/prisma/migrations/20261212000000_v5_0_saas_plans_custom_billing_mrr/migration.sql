-- V5.0: Commercial SaaS Plans (SMALL, MEDIUM, NIGHTCLUB, LARGE, CUSTOM), Custom Billing & MRR
-- Idempotent migration safe for fresh DBs and live production databases.

ALTER TYPE "PlanType" ADD VALUE IF NOT EXISTS 'NIGHTCLUB';
ALTER TYPE "PlanType" ADD VALUE IF NOT EXISTS 'CUSTOM';

DO $$ BEGIN
  CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY', 'QUARTERLY', 'ANNUAL');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SubscriptionPaymentMethod" AS ENUM ('TRANSFER', 'NEQUI', 'CARD', 'CASH', 'OTHER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "billingCycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN IF NOT EXISTS "monthlyPriceCop" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "extraBranchPriceCop" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "setupFeeCop" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "customPlanLabel" TEXT,
  ADD COLUMN IF NOT EXISTS "billingContactName" TEXT,
  ADD COLUMN IF NOT EXISTS "billingContactPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "billingContactEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "commercialNotes" TEXT;

CREATE TABLE IF NOT EXISTS "subscription_payments" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "amountCop" INTEGER NOT NULL,
  "periodDays" INTEGER NOT NULL DEFAULT 30,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "method" "SubscriptionPaymentMethod" NOT NULL DEFAULT 'TRANSFER',
  "reference" TEXT,
  "notes" TEXT,
  "recordedBy" TEXT NOT NULL,
  "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "subscription_payments_tenantId_paidAt_idx" ON "subscription_payments"("tenantId", "paidAt");
CREATE INDEX IF NOT EXISTS "subscription_payments_paidAt_idx" ON "subscription_payments"("paidAt");

DO $$ BEGIN
  ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_positive_amount" CHECK ("amountCop" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_positive_days" CHECK ("periodDays" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
