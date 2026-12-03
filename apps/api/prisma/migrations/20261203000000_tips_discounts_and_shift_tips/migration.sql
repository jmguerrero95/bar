-- Voluntary tips and discount reasons on orders, plus shift-level tip totals.
ALTER TABLE "orders" ADD COLUMN "discountReason" TEXT;
ALTER TABLE "orders" ADD COLUMN "tipCop" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "cash_shifts" ADD COLUMN "tipsCop" INTEGER NOT NULL DEFAULT 0;
