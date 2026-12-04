-- V4.0: Events, Artists/DJs Agenda, Event Ticketing & P&L, Live Occupancy & VIP Table Reservations
-- Idempotent migration safe for fresh DBs and live production databases.

DO $$ BEGIN
  CREATE TYPE "TalentCategory" AS ENUM ('DJ', 'SINGER', 'BAND', 'LIVE_SHOW', 'HOST', 'OTHER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "BookingStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'PERFORMED', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "EventStatus" AS ENUM ('PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "EventExpenseSource" AS ENUM ('BANK_TRANSFER', 'MAIN_SAFE', 'SHIFT_CASH', 'SUPPLIER_CREDIT');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ReservationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'SEATED', 'NO_SHOW', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "branches"
  ADD COLUMN IF NOT EXISTS "maxCapacity" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "currentOccupancy" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "eventId" TEXT;

ALTER TABLE "cover_tickets"
  ALTER COLUMN "cashShiftId" DROP NOT NULL;

ALTER TABLE "cover_tickets"
  ADD COLUMN IF NOT EXISTS "eventId" TEXT,
  ADD COLUMN IF NOT EXISTS "ticketTierId" TEXT,
  ADD COLUMN IF NOT EXISTS "checkedInAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "venue_events" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "eventDate" TIMESTAMP(3) NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "status" "EventStatus" NOT NULL DEFAULT 'PLANNED',
  "maxCapacity" INTEGER NOT NULL DEFAULT 0,
  "currentOccupancy" INTEGER NOT NULL DEFAULT 0,
  "vipMinConsumptionOverrideCop" INTEGER,
  "vipDepositOverrideCop" INTEGER,
  "coverCommissionOverridePct" INTEGER,
  "vipCommissionOverridePct" INTEGER,
  "notes" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "venue_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "talent_bookings" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "eventId" TEXT,
  "artistName" TEXT NOT NULL,
  "category" "TalentCategory" NOT NULL DEFAULT 'DJ',
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3),
  "soundcheckAt" TIMESTAMP(3),
  "contactName" TEXT,
  "contactPhone" TEXT,
  "contactDoc" TEXT,
  "managerUserId" TEXT,
  "agreedFeeCop" INTEGER NOT NULL DEFAULT 0,
  "paidCop" INTEGER NOT NULL DEFAULT 0,
  "status" "BookingStatus" NOT NULL DEFAULT 'CONFIRMED',
  "riderNotes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "talent_bookings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "event_expenses" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "eventId" TEXT,
  "talentBookingId" TEXT,
  "concept" TEXT NOT NULL,
  "amountCop" INTEGER NOT NULL,
  "paymentSource" "EventExpenseSource" NOT NULL DEFAULT 'BANK_TRANSFER',
  "reference" TEXT,
  "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recordedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "event_expenses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "event_ticket_tiers" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "priceCop" INTEGER NOT NULL DEFAULT 0,
  "consumableCop" INTEGER NOT NULL DEFAULT 0,
  "quota" INTEGER NOT NULL DEFAULT 0,
  "soldCount" INTEGER NOT NULL DEFAULT 0,
  "validUntil" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "event_ticket_tiers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "table_reservations" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "eventId" TEXT,
  "tableId" TEXT,
  "promoterId" TEXT,
  "customerName" TEXT NOT NULL,
  "customerPhone" TEXT NOT NULL,
  "customerDoc" TEXT,
  "partySize" INTEGER NOT NULL DEFAULT 4,
  "reservedFor" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "depositCop" INTEGER NOT NULL DEFAULT 0,
  "depositMethod" TEXT,
  "depositPaid" BOOLEAN NOT NULL DEFAULT false,
  "status" "ReservationStatus" NOT NULL DEFAULT 'PENDING',
  "orderId" TEXT,
  "notes" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "table_reservations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "orders_tenantId_branchId_eventId_idx" ON "orders"("tenantId", "branchId", "eventId");
CREATE INDEX IF NOT EXISTS "cover_tickets_tenantId_branchId_eventId_idx" ON "cover_tickets"("tenantId", "branchId", "eventId");
CREATE INDEX IF NOT EXISTS "cover_tickets_ticketTierId_idx" ON "cover_tickets"("ticketTierId");

CREATE INDEX IF NOT EXISTS "venue_events_tenantId_branchId_status_idx" ON "venue_events"("tenantId", "branchId", "status");
CREATE INDEX IF NOT EXISTS "venue_events_tenantId_branchId_eventDate_idx" ON "venue_events"("tenantId", "branchId", "eventDate");

CREATE INDEX IF NOT EXISTS "talent_bookings_tenantId_branchId_startsAt_idx" ON "talent_bookings"("tenantId", "branchId", "startsAt");
CREATE INDEX IF NOT EXISTS "talent_bookings_tenantId_branchId_eventId_idx" ON "talent_bookings"("tenantId", "branchId", "eventId");

CREATE INDEX IF NOT EXISTS "event_expenses_tenantId_branchId_eventId_idx" ON "event_expenses"("tenantId", "branchId", "eventId");
CREATE INDEX IF NOT EXISTS "event_expenses_tenantId_branchId_talentBookingId_idx" ON "event_expenses"("tenantId", "branchId", "talentBookingId");

CREATE UNIQUE INDEX IF NOT EXISTS "event_ticket_tiers_eventId_name_key" ON "event_ticket_tiers"("eventId", "name");
CREATE INDEX IF NOT EXISTS "event_ticket_tiers_tenantId_branchId_eventId_idx" ON "event_ticket_tiers"("tenantId", "branchId", "eventId");

CREATE UNIQUE INDEX IF NOT EXISTS "table_reservations_orderId_key" ON "table_reservations"("orderId");
CREATE INDEX IF NOT EXISTS "table_reservations_tenantId_branchId_reservedFor_idx" ON "table_reservations"("tenantId", "branchId", "reservedFor");
CREATE INDEX IF NOT EXISTS "table_reservations_tenantId_branchId_status_idx" ON "table_reservations"("tenantId", "branchId", "status");
CREATE INDEX IF NOT EXISTS "table_reservations_tenantId_branchId_eventId_idx" ON "table_reservations"("tenantId", "branchId", "eventId");

DO $$ BEGIN
  ALTER TABLE "event_ticket_tiers" ADD CONSTRAINT "event_ticket_tiers_consumable_le_price" CHECK ("consumableCop" >= 0 AND "consumableCop" <= "priceCop");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "orders" ADD CONSTRAINT "orders_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "venue_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "cover_tickets" ADD CONSTRAINT "cover_tickets_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "venue_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "cover_tickets" ADD CONSTRAINT "cover_tickets_ticketTierId_fkey" FOREIGN KEY ("ticketTierId") REFERENCES "event_ticket_tiers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "venue_events" ADD CONSTRAINT "venue_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "venue_events" ADD CONSTRAINT "venue_events_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "venue_events" ADD CONSTRAINT "venue_events_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "talent_bookings" ADD CONSTRAINT "talent_bookings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "talent_bookings" ADD CONSTRAINT "talent_bookings_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "talent_bookings" ADD CONSTRAINT "talent_bookings_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "venue_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "talent_bookings" ADD CONSTRAINT "talent_bookings_managerUserId_fkey" FOREIGN KEY ("managerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "event_expenses" ADD CONSTRAINT "event_expenses_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "event_expenses" ADD CONSTRAINT "event_expenses_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "event_expenses" ADD CONSTRAINT "event_expenses_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "venue_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "event_expenses" ADD CONSTRAINT "event_expenses_talentBookingId_fkey" FOREIGN KEY ("talentBookingId") REFERENCES "talent_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "event_expenses" ADD CONSTRAINT "event_expenses_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "event_ticket_tiers" ADD CONSTRAINT "event_ticket_tiers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "event_ticket_tiers" ADD CONSTRAINT "event_ticket_tiers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "event_ticket_tiers" ADD CONSTRAINT "event_ticket_tiers_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "venue_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "table_reservations" ADD CONSTRAINT "table_reservations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "table_reservations" ADD CONSTRAINT "table_reservations_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "table_reservations" ADD CONSTRAINT "table_reservations_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "venue_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "table_reservations" ADD CONSTRAINT "table_reservations_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "table_reservations" ADD CONSTRAINT "table_reservations_promoterId_fkey" FOREIGN KEY ("promoterId") REFERENCES "promoters"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "table_reservations" ADD CONSTRAINT "table_reservations_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "table_reservations" ADD CONSTRAINT "table_reservations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
