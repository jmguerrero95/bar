-- V3.5 Pro Floor Ops: Multi-Floor Zones, 2D Floor Map, Waiter Zone Scoping, Physical Table Groups, Personal Sub-Tabs & Quick PIN Switch

-- 1. Enum TableShape (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'TableShape') THEN
    CREATE TYPE "TableShape" AS ENUM ('SQUARE', 'ROUND', 'RECT', 'VIP_BOOTH');
  END IF;
END $$;

-- 2. Zones table
CREATE TABLE IF NOT EXISTS "zones" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "floorNumber" INTEGER NOT NULL DEFAULT 1,
  "color" TEXT NOT NULL DEFAULT '#F59E0B',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "defaultStationId" TEXT,
  "landmarks" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "zones_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "zones_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "zones_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "zones_defaultStationId_fkey" FOREIGN KEY ("defaultStationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "zones_branchId_name_key" ON "zones"("branchId", "name");
CREATE INDEX IF NOT EXISTS "zones_tenantId_branchId_idx" ON "zones"("tenantId", "branchId");

-- 3. UserZone table
CREATE TABLE IF NOT EXISTS "user_zones" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "zoneId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_zones_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_zones_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_zones_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_zones_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_zones_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "zones"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_zones_userId_zoneId_key" ON "user_zones"("userId", "zoneId");
CREATE INDEX IF NOT EXISTS "user_zones_tenantId_branchId_idx" ON "user_zones"("tenantId", "branchId");

-- 4. TableGroup table
CREATE TABLE IF NOT EXISTS "table_groups" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "primaryTableId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  CONSTRAINT "table_groups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "table_groups_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "table_groups_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "table_groups_tenantId_branchId_status_idx" ON "table_groups"("tenantId", "branchId", "status");

-- 5. Users additions (waiter zone access + quick PIN switch)
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "quickPinHash" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "allZones" BOOLEAN NOT NULL DEFAULT true;

-- 6. Tables additions (zoneId, 2D floor layout, physical group)
ALTER TABLE "tables" ADD COLUMN IF NOT EXISTS "zoneId" TEXT;
ALTER TABLE "tables" ADD COLUMN IF NOT EXISTS "posX" INTEGER;
ALTER TABLE "tables" ADD COLUMN IF NOT EXISTS "posY" INTEGER;
ALTER TABLE "tables" ADD COLUMN IF NOT EXISTS "width" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "tables" ADD COLUMN IF NOT EXISTS "height" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "tables" ADD COLUMN IF NOT EXISTS "shape" "TableShape" NOT NULL DEFAULT 'SQUARE';
ALTER TABLE "tables" ADD COLUMN IF NOT EXISTS "tableGroupId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tables_zoneId_fkey') THEN
    ALTER TABLE "tables" ADD CONSTRAINT "tables_zoneId_fkey"
      FOREIGN KEY ("zoneId") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tables_tableGroupId_fkey') THEN
    ALTER TABLE "tables" ADD CONSTRAINT "tables_tableGroupId_fkey"
      FOREIGN KEY ("tableGroupId") REFERENCES "table_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "tables_zoneId_idx" ON "tables"("zoneId");
CREATE INDEX IF NOT EXISTS "tables_tableGroupId_idx" ON "tables"("tableGroupId");

-- 7. Orders additions (personal sub-tabs + table group linkage)
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "tableGroupId" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "tabName" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "isSubTab" BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_tableGroupId_fkey') THEN
    ALTER TABLE "orders" ADD CONSTRAINT "orders_tableGroupId_fkey"
      FOREIGN KEY ("tableGroupId") REFERENCES "table_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "orders_tenantId_branchId_tableId_status_idx" ON "orders"("tenantId", "branchId", "tableId", "status");
CREATE INDEX IF NOT EXISTS "orders_tableGroupId_idx" ON "orders"("tableGroupId");

-- 8. Backfill Zone rows from existing Table.zone strings (idempotent)
INSERT INTO "zones" ("id", "tenantId", "branchId", "name", "floorNumber", "color", "sortOrder")
SELECT DISTINCT
  md5(t."branchId" || ':' || t."zone") AS "id",
  t."tenantId",
  t."branchId",
  t."zone",
  1 AS "floorNumber",
  CASE
    WHEN lower(t."zone") LIKE '%vip%' OR lower(t."zone") LIKE '%palco%' THEN '#A855F7'
    WHEN lower(t."zone") LIKE '%terraza%' THEN '#10B981'
    ELSE '#F59E0B'
  END AS "color",
  ROW_NUMBER() OVER (PARTITION BY t."branchId" ORDER BY MIN(t."number")) AS "sortOrder"
FROM "tables" t
GROUP BY t."tenantId", t."branchId", t."zone"
ON CONFLICT ("branchId", "name") DO NOTHING;

UPDATE "tables" t
SET "zoneId" = z."id"
FROM "zones" z
WHERE z."branchId" = t."branchId"
  AND z."name" = t."zone"
  AND t."zoneId" IS NULL;

-- 9. Update partial unique index on orders so 1 primary order + N personal sub-tabs can coexist on a table
DROP INDEX IF EXISTS "orders_one_open_per_table_key";
CREATE UNIQUE INDEX IF NOT EXISTS "orders_one_open_per_table_key"
  ON "orders"("tableId")
  WHERE "tableId" IS NOT NULL AND "status" = 'OPEN' AND "isSubTab" = false;
