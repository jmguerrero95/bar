-- V3.0.0: Offline PWA Sync Idempotency & Telegram Proactive Alerts

ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "telegramEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "telegramBotToken" TEXT,
  ADD COLUMN IF NOT EXISTS "telegramChatId" TEXT,
  ADD COLUMN IF NOT EXISTS "telegramAlertOnShortage" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "telegramAlertOnDiscounts" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "telegramAlertOnVoids" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "telegramAlertOnVipWaive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "telegramDiscountThresholdPct" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS "telegramVoidThresholdCop" INTEGER NOT NULL DEFAULT 30000;

ALTER TABLE "branches"
  ADD COLUMN IF NOT EXISTS "telegramEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "telegramBotToken" TEXT,
  ADD COLUMN IF NOT EXISTS "telegramChatId" TEXT,
  ADD COLUMN IF NOT EXISTS "telegramAlertOnShortage" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "telegramAlertOnDiscounts" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "telegramAlertOnVoids" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "telegramAlertOnVipWaive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "telegramDiscountThresholdPct" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS "telegramVoidThresholdCop" INTEGER NOT NULL DEFAULT 30000;

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "clientUuid" TEXT,
  ADD COLUMN IF NOT EXISTS "offlineCreatedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "orders_tenantId_branchId_clientUuid_key"
  ON "orders"("tenantId", "branchId", "clientUuid");

ALTER TABLE "order_items"
  ADD COLUMN IF NOT EXISTS "clientUuid" TEXT,
  ADD COLUMN IF NOT EXISTS "offlineCreatedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "order_items_tenantId_branchId_clientUuid_idx"
  ON "order_items"("tenantId", "branchId", "clientUuid");

ALTER TABLE "cash_movements"
  ADD COLUMN IF NOT EXISTS "clientUuid" TEXT;

CREATE INDEX IF NOT EXISTS "cash_movements_tenantId_branchId_clientUuid_idx"
  ON "cash_movements"("tenantId", "branchId", "clientUuid");
