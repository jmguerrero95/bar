-- V4.5: Bars Stock Transfers, Happy Hour Price Rules, Tip Pool, Bottle Keep & Interactive QR Menu Calls
-- Idempotent migration safe for fresh DBs and live production databases.

DO $$ BEGIN
  CREATE TYPE "PriceRuleScope" AS ENUM ('ALL', 'CATEGORY', 'PRODUCT');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "PriceRuleMode" AS ENUM ('PERCENT_DISCOUNT', 'FIXED_PRICE', 'FIXED_SURCHARGE');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "BottleKeepStatus" AS ENUM ('STORED', 'RETRIEVED', 'EXPIRED', 'DISCARDED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "TableCallKind" AS ENUM ('WAITER', 'BILL', 'ICE_GLASSES');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "TableCallStatus" AS ENUM ('PENDING', 'ACKNOWLEDGED', 'RESOLVED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "branches"
  ADD COLUMN IF NOT EXISTS "tipPoolEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "tipWaiterPct" INTEGER NOT NULL DEFAULT 70,
  ADD COLUMN IF NOT EXISTS "tipBartenderPct" INTEGER NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS "tipCashierPct" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "tipHousePct" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "station_stocks" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "stationId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "stock" INTEGER NOT NULL DEFAULT 0,
  "minStock" INTEGER NOT NULL DEFAULT 2,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "station_stocks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "stock_transfers" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "fromStationId" TEXT,
  "toStationId" TEXT,
  "productId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "notes" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "price_rules" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT,
  "name" TEXT NOT NULL,
  "scope" "PriceRuleScope" NOT NULL DEFAULT 'CATEGORY',
  "categoryId" TEXT,
  "productId" TEXT,
  "mode" "PriceRuleMode" NOT NULL DEFAULT 'PERCENT_DISCOUNT',
  "value" INTEGER NOT NULL,
  "daysOfWeek" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "price_rules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "bottle_keeps" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "customerPhone" TEXT NOT NULL,
  "customerDoc" TEXT,
  "productId" TEXT NOT NULL,
  "orderId" TEXT,
  "remainingPct" INTEGER NOT NULL DEFAULT 50,
  "remainingDesc" TEXT,
  "status" "BottleKeepStatus" NOT NULL DEFAULT 'STORED',
  "storedById" TEXT NOT NULL,
  "retrievedById" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "storedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "retrievedAt" TIMESTAMP(3),
  "notes" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bottle_keeps_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "table_calls" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "tableId" TEXT NOT NULL,
  "tableName" TEXT NOT NULL,
  "kind" "TableCallKind" NOT NULL DEFAULT 'WAITER',
  "note" TEXT,
  "status" "TableCallStatus" NOT NULL DEFAULT 'PENDING',
  "acknowledgedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "table_calls_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "station_stocks_stationId_productId_key" ON "station_stocks"("stationId", "productId");
CREATE INDEX IF NOT EXISTS "station_stocks_tenantId_branchId_idx" ON "station_stocks"("tenantId", "branchId");

CREATE INDEX IF NOT EXISTS "stock_transfers_tenantId_branchId_createdAt_idx" ON "stock_transfers"("tenantId", "branchId", "createdAt");

CREATE INDEX IF NOT EXISTS "price_rules_tenantId_isActive_idx" ON "price_rules"("tenantId", "isActive");
CREATE INDEX IF NOT EXISTS "price_rules_tenantId_branchId_isActive_idx" ON "price_rules"("tenantId", "branchId", "isActive");

CREATE UNIQUE INDEX IF NOT EXISTS "bottle_keeps_branchId_code_key" ON "bottle_keeps"("branchId", "code");
CREATE INDEX IF NOT EXISTS "bottle_keeps_tenantId_branchId_status_idx" ON "bottle_keeps"("tenantId", "branchId", "status");
CREATE INDEX IF NOT EXISTS "bottle_keeps_tenantId_branchId_customerPhone_idx" ON "bottle_keeps"("tenantId", "branchId", "customerPhone");

CREATE INDEX IF NOT EXISTS "table_calls_tenantId_branchId_status_createdAt_idx" ON "table_calls"("tenantId", "branchId", "status", "createdAt");

DO $$ BEGIN
  ALTER TABLE "station_stocks" ADD CONSTRAINT "station_stocks_non_negative" CHECK ("stock" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_positive_qty" CHECK ("quantity" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "bottle_keeps" ADD CONSTRAINT "bottle_keeps_pct_range" CHECK ("remainingPct" >= 0 AND "remainingPct" <= 100);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "station_stocks" ADD CONSTRAINT "station_stocks_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "station_stocks" ADD CONSTRAINT "station_stocks_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "station_stocks" ADD CONSTRAINT "station_stocks_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "station_stocks" ADD CONSTRAINT "station_stocks_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_fromStationId_fkey" FOREIGN KEY ("fromStationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_toStationId_fkey" FOREIGN KEY ("toStationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "price_rules" ADD CONSTRAINT "price_rules_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "price_rules" ADD CONSTRAINT "price_rules_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "price_rules" ADD CONSTRAINT "price_rules_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "price_rules" ADD CONSTRAINT "price_rules_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "bottle_keeps" ADD CONSTRAINT "bottle_keeps_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "bottle_keeps" ADD CONSTRAINT "bottle_keeps_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "bottle_keeps" ADD CONSTRAINT "bottle_keeps_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "bottle_keeps" ADD CONSTRAINT "bottle_keeps_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "bottle_keeps" ADD CONSTRAINT "bottle_keeps_storedById_fkey" FOREIGN KEY ("storedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "bottle_keeps" ADD CONSTRAINT "bottle_keeps_retrievedById_fkey" FOREIGN KEY ("retrievedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "table_calls" ADD CONSTRAINT "table_calls_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "table_calls" ADD CONSTRAINT "table_calls_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "table_calls" ADD CONSTRAINT "table_calls_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "table_calls" ADD CONSTRAINT "table_calls_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
