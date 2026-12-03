-- V2.5: Discotecas, Palcos VIP con Consumo Mínimo, Taquilla & Cover Consumible, Promotores RRPP y Menú Digital QR
-- Zero-data-loss idempotent migration

-- 1. Extend PrintJobKind enum with COVER_TICKET
ALTER TYPE "PrintJobKind" ADD VALUE IF NOT EXISTS 'COVER_TICKET';

-- 2. Create CoverStatus enum safely
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CoverStatus') THEN
    CREATE TYPE "CoverStatus" AS ENUM ('ACTIVE', 'EXHAUSTED', 'EXPIRED', 'CANCELLED');
  END IF;
END $$;

-- 3. VIP configuration on tables
ALTER TABLE "tables"
  ADD COLUMN IF NOT EXISTS "isVip" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "minConsumptionCop" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "depositCop" INTEGER NOT NULL DEFAULT 0;

-- 4. Promoters (RRPP)
CREATE TABLE IF NOT EXISTS "promoters" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT,
  "name" TEXT NOT NULL,
  "phone" TEXT,
  "docNumber" TEXT,
  "commissionCoverPct" INTEGER NOT NULL DEFAULT 10,
  "commissionVipPct" INTEGER NOT NULL DEFAULT 5,
  "commissionBottlePct" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "promoters_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "promoters_tenantId_docNumber_key"
  ON "promoters"("tenantId", "docNumber");
CREATE INDEX IF NOT EXISTS "promoters_tenantId_isActive_idx"
  ON "promoters"("tenantId", "isActive");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promoters_tenantId_fkey') THEN
    ALTER TABLE "promoters"
      ADD CONSTRAINT "promoters_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promoters_branchId_fkey') THEN
    ALTER TABLE "promoters"
      ADD CONSTRAINT "promoters_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 5. Order VIP min consumption & promoter attribution
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "minConsumptionCop" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "promoterId" TEXT;

CREATE INDEX IF NOT EXISTS "orders_tenantId_branchId_promoterId_idx"
  ON "orders"("tenantId", "branchId", "promoterId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_promoterId_fkey') THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_promoterId_fkey"
      FOREIGN KEY ("promoterId") REFERENCES "promoters"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 6. Cover tickets (Taquilla)
CREATE TABLE IF NOT EXISTS "cover_tickets" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "cashShiftId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "faceValueCop" INTEGER NOT NULL,
  "remainingBalanceCop" INTEGER NOT NULL,
  "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CASH',
  "status" "CoverStatus" NOT NULL DEFAULT 'ACTIVE',
  "soldById" TEXT NOT NULL,
  "promoterId" TEXT,
  "customerDoc" TEXT,
  "customerName" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cover_tickets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cover_tickets_branchId_code_key"
  ON "cover_tickets"("branchId", "code");
CREATE INDEX IF NOT EXISTS "cover_tickets_tenantId_branchId_status_idx"
  ON "cover_tickets"("tenantId", "branchId", "status");
CREATE INDEX IF NOT EXISTS "cover_tickets_tenantId_branchId_promoterId_idx"
  ON "cover_tickets"("tenantId", "branchId", "promoterId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_tickets_tenantId_fkey') THEN
    ALTER TABLE "cover_tickets"
      ADD CONSTRAINT "cover_tickets_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_tickets_branchId_fkey') THEN
    ALTER TABLE "cover_tickets"
      ADD CONSTRAINT "cover_tickets_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_tickets_cashShiftId_fkey') THEN
    ALTER TABLE "cover_tickets"
      ADD CONSTRAINT "cover_tickets_cashShiftId_fkey"
      FOREIGN KEY ("cashShiftId") REFERENCES "cash_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_tickets_soldById_fkey') THEN
    ALTER TABLE "cover_tickets"
      ADD CONSTRAINT "cover_tickets_soldById_fkey"
      FOREIGN KEY ("soldById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_tickets_promoterId_fkey') THEN
    ALTER TABLE "cover_tickets"
      ADD CONSTRAINT "cover_tickets_promoterId_fkey"
      FOREIGN KEY ("promoterId") REFERENCES "promoters"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 7. Cover redemptions (Consumo en barra / mesas)
CREATE TABLE IF NOT EXISTS "cover_redemptions" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "coverTicketId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "cashShiftId" TEXT NOT NULL,
  "amountCop" INTEGER NOT NULL,
  "redeemedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cover_redemptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "cover_redemptions_tenantId_branchId_coverTicketId_idx"
  ON "cover_redemptions"("tenantId", "branchId", "coverTicketId");
CREATE INDEX IF NOT EXISTS "cover_redemptions_orderId_idx"
  ON "cover_redemptions"("orderId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_redemptions_tenantId_fkey') THEN
    ALTER TABLE "cover_redemptions"
      ADD CONSTRAINT "cover_redemptions_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_redemptions_branchId_fkey') THEN
    ALTER TABLE "cover_redemptions"
      ADD CONSTRAINT "cover_redemptions_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_redemptions_coverTicketId_fkey') THEN
    ALTER TABLE "cover_redemptions"
      ADD CONSTRAINT "cover_redemptions_coverTicketId_fkey"
      FOREIGN KEY ("coverTicketId") REFERENCES "cover_tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_redemptions_orderId_fkey') THEN
    ALTER TABLE "cover_redemptions"
      ADD CONSTRAINT "cover_redemptions_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_redemptions_cashShiftId_fkey') THEN
    ALTER TABLE "cover_redemptions"
      ADD CONSTRAINT "cover_redemptions_cashShiftId_fkey"
      FOREIGN KEY ("cashShiftId") REFERENCES "cash_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cover_redemptions_redeemedById_fkey') THEN
    ALTER TABLE "cover_redemptions"
      ADD CONSTRAINT "cover_redemptions_redeemedById_fkey"
      FOREIGN KEY ("redeemedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
