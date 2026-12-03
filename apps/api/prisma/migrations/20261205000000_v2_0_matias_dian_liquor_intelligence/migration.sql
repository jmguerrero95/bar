-- V2.0: Facturación Electrónica DIAN (MATIAS API) + Inteligencia de Licor, Combos, Fraccionamiento y Costeo Real
-- Zero-data-loss idempotent migration

-- 1. DIAN configuration columns on tenants
ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "dianEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "dianEnvironment" TEXT NOT NULL DEFAULT 'SANDBOX',
  ADD COLUMN IF NOT EXISTS "dianApiKey" TEXT,
  ADD COLUMN IF NOT EXISTS "dianCompanyId" TEXT,
  ADD COLUMN IF NOT EXISTS "dianLegalName" TEXT,
  ADD COLUMN IF NOT EXISTS "dianNit" TEXT,
  ADD COLUMN IF NOT EXISTS "dianTaxType" TEXT NOT NULL DEFAULT 'ICO',
  ADD COLUMN IF NOT EXISTS "dianTaxRate" INTEGER NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS "dianPrefix" TEXT,
  ADD COLUMN IF NOT EXISTS "dianResolution" TEXT,
  ADD COLUMN IF NOT EXISTS "dianResolutionDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "dianRangeFrom" INTEGER,
  ADD COLUMN IF NOT EXISTS "dianRangeTo" INTEGER,
  ADD COLUMN IF NOT EXISTS "dianTechnicalKey" TEXT,
  ADD COLUMN IF NOT EXISTS "dianNextNumber" INTEGER NOT NULL DEFAULT 1;

-- 2. DIAN override columns on branches
ALTER TABLE "branches"
  ADD COLUMN IF NOT EXISTS "dianEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "dianEnvironment" TEXT NOT NULL DEFAULT 'SANDBOX',
  ADD COLUMN IF NOT EXISTS "dianApiKey" TEXT,
  ADD COLUMN IF NOT EXISTS "dianCompanyId" TEXT,
  ADD COLUMN IF NOT EXISTS "dianLegalName" TEXT,
  ADD COLUMN IF NOT EXISTS "dianNit" TEXT,
  ADD COLUMN IF NOT EXISTS "dianTaxType" TEXT NOT NULL DEFAULT 'ICO',
  ADD COLUMN IF NOT EXISTS "dianTaxRate" INTEGER NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS "dianPrefix" TEXT,
  ADD COLUMN IF NOT EXISTS "dianResolution" TEXT,
  ADD COLUMN IF NOT EXISTS "dianResolutionDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "dianRangeFrom" INTEGER,
  ADD COLUMN IF NOT EXISTS "dianRangeTo" INTEGER,
  ADD COLUMN IF NOT EXISTS "dianTechnicalKey" TEXT,
  ADD COLUMN IF NOT EXISTS "dianNextNumber" INTEGER NOT NULL DEFAULT 1;

-- 3. Customers directory
CREATE TABLE IF NOT EXISTS "customers" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "docType" TEXT NOT NULL DEFAULT 'CC',
  "docNumber" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "address" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "customers_tenantId_docType_docNumber_key"
  ON "customers"("tenantId", "docType", "docNumber");
CREATE INDEX IF NOT EXISTS "customers_tenantId_name_idx"
  ON "customers"("tenantId", "name");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customers_tenantId_fkey') THEN
    ALTER TABLE "customers"
      ADD CONSTRAINT "customers_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Order fiscal & customer fields + OrderItem historical unitCostCop
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "customerId" TEXT,
  ADD COLUMN IF NOT EXISTS "dianStatus" TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN IF NOT EXISTS "dianCude" TEXT,
  ADD COLUMN IF NOT EXISTS "dianQrCode" TEXT,
  ADD COLUMN IF NOT EXISTS "dianNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "dianIssuedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "dianError" TEXT,
  ADD COLUMN IF NOT EXISTS "dianRetryCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "dianCreditNoteNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "dianCreditNoteCude" TEXT;

CREATE INDEX IF NOT EXISTS "orders_tenantId_dianStatus_idx"
  ON "orders"("tenantId", "dianStatus");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_customerId_fkey') THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_customerId_fkey"
      FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "order_items"
  ADD COLUMN IF NOT EXISTS "unitCostCop" INTEGER NOT NULL DEFAULT 0;

-- 5. Product intelligence & BranchProduct openPortions
ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "costCop" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "isCombo" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "isPortion" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "parentProductId" TEXT,
  ADD COLUMN IF NOT EXISTS "portionsPerBottle" INTEGER,
  ADD COLUMN IF NOT EXISTS "trackBottleCount" BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_parentProductId_fkey') THEN
    ALTER TABLE "products"
      ADD CONSTRAINT "products_parentProductId_fkey"
      FOREIGN KEY ("parentProductId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "branch_products"
  ADD COLUMN IF NOT EXISTS "openPortions" INTEGER NOT NULL DEFAULT 0;

-- 6. Combo components
CREATE TABLE IF NOT EXISTS "combo_components" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "comboProductId" TEXT NOT NULL,
  "componentProductId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "combo_components_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "combo_components_comboProductId_componentProductId_key"
  ON "combo_components"("comboProductId", "componentProductId");
CREATE INDEX IF NOT EXISTS "combo_components_tenantId_comboProductId_idx"
  ON "combo_components"("tenantId", "comboProductId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'combo_components_tenantId_fkey') THEN
    ALTER TABLE "combo_components"
      ADD CONSTRAINT "combo_components_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'combo_components_comboProductId_fkey') THEN
    ALTER TABLE "combo_components"
      ADD CONSTRAINT "combo_components_comboProductId_fkey"
      FOREIGN KEY ("comboProductId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'combo_components_componentProductId_fkey') THEN
    ALTER TABLE "combo_components"
      ADD CONSTRAINT "combo_components_componentProductId_fkey"
      FOREIGN KEY ("componentProductId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- 7. Purchase invoices & items
CREATE TABLE IF NOT EXISTS "purchase_invoices" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "invoiceNumber" TEXT,
  "notes" TEXT,
  "totalCop" INTEGER NOT NULL,
  "purchasedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_invoices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "purchase_invoices_tenantId_branchId_purchasedAt_idx"
  ON "purchase_invoices"("tenantId", "branchId", "purchasedAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_invoices_tenantId_fkey') THEN
    ALTER TABLE "purchase_invoices"
      ADD CONSTRAINT "purchase_invoices_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_invoices_branchId_fkey') THEN
    ALTER TABLE "purchase_invoices"
      ADD CONSTRAINT "purchase_invoices_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_invoices_userId_fkey') THEN
    ALTER TABLE "purchase_invoices"
      ADD CONSTRAINT "purchase_invoices_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "purchase_items" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "purchaseInvoiceId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unitCostCop" INTEGER NOT NULL,
  "totalCostCop" INTEGER NOT NULL,
  CONSTRAINT "purchase_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "purchase_items_tenantId_purchaseInvoiceId_idx"
  ON "purchase_items"("tenantId", "purchaseInvoiceId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_items_tenantId_fkey') THEN
    ALTER TABLE "purchase_items"
      ADD CONSTRAINT "purchase_items_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_items_purchaseInvoiceId_fkey') THEN
    ALTER TABLE "purchase_items"
      ADD CONSTRAINT "purchase_items_purchaseInvoiceId_fkey"
      FOREIGN KEY ("purchaseInvoiceId") REFERENCES "purchase_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_items_productId_fkey') THEN
    ALTER TABLE "purchase_items"
      ADD CONSTRAINT "purchase_items_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- 8. Blind bottle counts at shift close
CREATE TABLE IF NOT EXISTS "shift_bottle_counts" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "cashShiftId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "expectedStock" INTEGER NOT NULL,
  "countedStock" INTEGER NOT NULL,
  "discrepancyUnits" INTEGER NOT NULL,
  "discrepancyCostCop" INTEGER NOT NULL,
  "discrepancySaleCop" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shift_bottle_counts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "shift_bottle_counts_cashShiftId_productId_key"
  ON "shift_bottle_counts"("cashShiftId", "productId");
CREATE INDEX IF NOT EXISTS "shift_bottle_counts_tenantId_branchId_cashShiftId_idx"
  ON "shift_bottle_counts"("tenantId", "branchId", "cashShiftId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_bottle_counts_tenantId_fkey') THEN
    ALTER TABLE "shift_bottle_counts"
      ADD CONSTRAINT "shift_bottle_counts_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_bottle_counts_branchId_fkey') THEN
    ALTER TABLE "shift_bottle_counts"
      ADD CONSTRAINT "shift_bottle_counts_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_bottle_counts_cashShiftId_fkey') THEN
    ALTER TABLE "shift_bottle_counts"
      ADD CONSTRAINT "shift_bottle_counts_cashShiftId_fkey"
      FOREIGN KEY ("cashShiftId") REFERENCES "cash_shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_bottle_counts_productId_fkey') THEN
    ALTER TABLE "shift_bottle_counts"
      ADD CONSTRAINT "shift_bottle_counts_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
