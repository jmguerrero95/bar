-- V1.5 Enterprise Core: Multi-Branch, Multi-Register, Multi-Station KDS & Printing

-- 1. New Enums
CREATE TYPE "PrinterType" AS ENUM ('NETWORK', 'USB', 'BROWSER');
CREATE TYPE "PrinterRole" AS ENUM ('CASHIER', 'STATION');
CREATE TYPE "PrintJobKind" AS ENUM ('STATION_TICKET', 'PRECHECK', 'RECEIPT', 'Z_REPORT', 'TEST');
CREATE TYPE "PrintJobStatus" AS ENUM ('PENDING', 'SENT', 'PRINTED', 'FAILED');

-- 2. Alter existing base tables (add scalar columns without breaking existing rows)
ALTER TABLE "tenants" ADD COLUMN "maxBranches" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "users" ADD COLUMN "allBranches" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN "stationKey" TEXT NOT NULL DEFAULT 'BAR';
ALTER TABLE "cash_shifts" ADD COLUMN "grossPaymentsCop" INTEGER NOT NULL DEFAULT 0;

-- 3. New Tables
CREATE TABLE "branches" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "city" TEXT NOT NULL DEFAULT 'Principal',
    "address" TEXT,
    "phone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "printAgentTokenHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "user_branches" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_branches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cash_registers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_registers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "stations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "branch_products" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "priceCopOverride" INTEGER,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "minStock" INTEGER NOT NULL DEFAULT 5,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "stationId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "branch_products_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "printers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PrinterType" NOT NULL,
    "host" TEXT,
    "port" INTEGER NOT NULL DEFAULT 9100,
    "widthMm" INTEGER NOT NULL DEFAULT 80,
    "role" "PrinterRole" NOT NULL,
    "stationId" TEXT,
    "openCashDrawer" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "printers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "print_jobs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "printerId" TEXT,
    "kind" "PrintJobKind" NOT NULL,
    "status" "PrintJobStatus" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "print_jobs_pkey" PRIMARY KEY ("id")
);

-- 4. Backfill Branches, Registers, Stations, UserBranches and BranchProducts for existing tenants
INSERT INTO "branches" ("id", "tenantId", "name", "code", "city", "isActive", "createdAt", "updatedAt")
SELECT
    'br_' || md5(t."id" || ':principal'),
    t."id",
    'Sede Principal',
    'principal',
    'Principal',
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "tenants" t;

INSERT INTO "cash_registers" ("id", "tenantId", "branchId", "name", "isActive", "createdAt", "updatedAt")
SELECT
    'cr_' || md5(b."id" || ':main'),
    b."tenantId",
    b."id",
    'Caja Principal',
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "branches" b;

INSERT INTO "stations" ("id", "tenantId", "branchId", "name", "key", "sortOrder", "isActive", "createdAt", "updatedAt")
SELECT
    'st_' || md5(b."id" || ':BAR'),
    b."tenantId",
    b."id",
    'Barra Principal',
    'BAR',
    0,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "branches" b;

INSERT INTO "user_branches" ("id", "tenantId", "userId", "branchId", "createdAt")
SELECT
    'ub_' || md5(u."id" || ':' || b."id"),
    u."tenantId",
    u."id",
    b."id",
    CURRENT_TIMESTAMP
FROM "users" u
JOIN "branches" b ON b."tenantId" = u."tenantId" AND b."code" = 'principal';

UPDATE "users" SET "allBranches" = true WHERE "role" = 'OWNER';

INSERT INTO "branch_products" ("id", "tenantId", "branchId", "productId", "stock", "minStock", "isActive", "stationId", "updatedAt")
SELECT
    'bp_' || md5(b."id" || ':' || p."id"),
    p."tenantId",
    b."id",
    p."id",
    p."stock",
    p."minStock",
    p."isActive",
    s."id",
    CURRENT_TIMESTAMP
FROM "products" p
JOIN "branches" b ON b."tenantId" = p."tenantId" AND b."code" = 'principal'
JOIN "stations" s ON s."branchId" = b."id" AND s."key" = 'BAR';

-- 5. Add branchId / cashRegisterId / stationId as nullable first, backfill, then enforce NOT NULL
ALTER TABLE "tables" ADD COLUMN "branchId" TEXT;
ALTER TABLE "cash_shifts" ADD COLUMN "branchId" TEXT;
ALTER TABLE "cash_shifts" ADD COLUMN "cashRegisterId" TEXT;
ALTER TABLE "cash_movements" ADD COLUMN "branchId" TEXT;
ALTER TABLE "orders" ADD COLUMN "branchId" TEXT;
ALTER TABLE "order_items" ADD COLUMN "branchId" TEXT;
ALTER TABLE "order_items" ADD COLUMN "stationId" TEXT;
ALTER TABLE "payments" ADD COLUMN "branchId" TEXT;
ALTER TABLE "void_logs" ADD COLUMN "branchId" TEXT;
ALTER TABLE "audit_logs" ADD COLUMN "branchId" TEXT;

UPDATE "tables" tb
SET "branchId" = b."id"
FROM "branches" b
WHERE b."tenantId" = tb."tenantId" AND b."code" = 'principal';

UPDATE "cash_shifts" cs
SET
    "branchId" = b."id",
    "cashRegisterId" = cr."id",
    "grossPaymentsCop" = COALESCE((
        SELECT SUM(p."amountCop")
        FROM "payments" p
        WHERE p."cashShiftId" = cs."id"
    ), 0)
FROM "branches" b
JOIN "cash_registers" cr ON cr."branchId" = b."id"
WHERE b."tenantId" = cs."tenantId" AND b."code" = 'principal';

UPDATE "cash_movements" cm
SET "branchId" = b."id"
FROM "branches" b
WHERE b."tenantId" = cm."tenantId" AND b."code" = 'principal';

UPDATE "orders" o
SET "branchId" = b."id"
FROM "branches" b
WHERE b."tenantId" = o."tenantId" AND b."code" = 'principal';

UPDATE "order_items" oi
SET
    "branchId" = b."id",
    "stationId" = s."id"
FROM "branches" b
JOIN "stations" s ON s."branchId" = b."id" AND s."key" = 'BAR'
WHERE b."tenantId" = oi."tenantId" AND b."code" = 'principal';

UPDATE "payments" p
SET "branchId" = b."id"
FROM "branches" b
WHERE b."tenantId" = p."tenantId" AND b."code" = 'principal';

UPDATE "void_logs" vl
SET "branchId" = b."id"
FROM "branches" b
WHERE b."tenantId" = vl."tenantId" AND b."code" = 'principal';

UPDATE "audit_logs" al
SET "branchId" = b."id"
FROM "branches" b
WHERE b."tenantId" = al."tenantId" AND b."code" = 'principal';

ALTER TABLE "tables" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "cash_shifts" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "cash_shifts" ALTER COLUMN "cashRegisterId" SET NOT NULL;
ALTER TABLE "cash_movements" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "orders" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "order_items" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "payments" ALTER COLUMN "branchId" SET NOT NULL;
ALTER TABLE "void_logs" ALTER COLUMN "branchId" SET NOT NULL;

-- 6. Replace old unique index on tables and create all new indexes & constraints
DROP INDEX "tables_tenantId_number_key";

CREATE INDEX "branches_tenantId_idx" ON "branches"("tenantId");
CREATE UNIQUE INDEX "branches_tenantId_code_key" ON "branches"("tenantId", "code");

CREATE INDEX "user_branches_tenantId_branchId_idx" ON "user_branches"("tenantId", "branchId");
CREATE UNIQUE INDEX "user_branches_userId_branchId_key" ON "user_branches"("userId", "branchId");

CREATE INDEX "cash_registers_tenantId_branchId_idx" ON "cash_registers"("tenantId", "branchId");
CREATE UNIQUE INDEX "cash_registers_branchId_name_key" ON "cash_registers"("branchId", "name");

CREATE INDEX "stations_tenantId_branchId_idx" ON "stations"("tenantId", "branchId");
CREATE UNIQUE INDEX "stations_branchId_key_key" ON "stations"("branchId", "key");

CREATE INDEX "branch_products_tenantId_branchId_idx" ON "branch_products"("tenantId", "branchId");
CREATE UNIQUE INDEX "branch_products_branchId_productId_key" ON "branch_products"("branchId", "productId");

CREATE INDEX "printers_tenantId_branchId_idx" ON "printers"("tenantId", "branchId");
CREATE INDEX "print_jobs_tenantId_branchId_createdAt_idx" ON "print_jobs"("tenantId", "branchId", "createdAt");

CREATE INDEX "tables_tenantId_branchId_idx" ON "tables"("tenantId", "branchId");
CREATE UNIQUE INDEX "tables_branchId_number_key" ON "tables"("branchId", "number");

CREATE INDEX "orders_tenantId_branchId_status_idx" ON "orders"("tenantId", "branchId", "status");
CREATE INDEX "order_items_tenantId_branchId_stationId_status_idx" ON "order_items"("tenantId", "branchId", "stationId", "status");
CREATE INDEX "payments_tenantId_branchId_idx" ON "payments"("tenantId", "branchId");
CREATE INDEX "cash_shifts_tenantId_branchId_status_idx" ON "cash_shifts"("tenantId", "branchId", "status");
CREATE INDEX "cash_shifts_cashRegisterId_status_idx" ON "cash_shifts"("cashRegisterId", "status");
CREATE INDEX "cash_movements_tenantId_branchId_idx" ON "cash_movements"("tenantId", "branchId");
CREATE INDEX "void_logs_tenantId_branchId_createdAt_idx" ON "void_logs"("tenantId", "branchId", "createdAt");
CREATE INDEX "audit_logs_tenantId_branchId_createdAt_idx" ON "audit_logs"("tenantId", "branchId", "createdAt");

-- 7. Foreign Keys
ALTER TABLE "branches" ADD CONSTRAINT "branches_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "stations" ADD CONSTRAINT "stations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stations" ADD CONSTRAINT "stations_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "branch_products" ADD CONSTRAINT "branch_products_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "branch_products" ADD CONSTRAINT "branch_products_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "branch_products" ADD CONSTRAINT "branch_products_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "branch_products" ADD CONSTRAINT "branch_products_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "printers" ADD CONSTRAINT "printers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "printers" ADD CONSTRAINT "printers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "printers" ADD CONSTRAINT "printers_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_printerId_fkey" FOREIGN KEY ("printerId") REFERENCES "printers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "tables" ADD CONSTRAINT "tables_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cash_shifts" ADD CONSTRAINT "cash_shifts_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cash_shifts" ADD CONSTRAINT "cash_shifts_cashRegisterId_fkey" FOREIGN KEY ("cashRegisterId") REFERENCES "cash_registers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "void_logs" ADD CONSTRAINT "void_logs_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
