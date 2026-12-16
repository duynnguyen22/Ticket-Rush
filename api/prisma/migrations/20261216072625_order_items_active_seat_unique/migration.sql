-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "released_at" TIMESTAMPTZ(3);

-- Fix C (Week 5): at most one active ticket per seat, enforced by the database.
-- Partial unique index: released items (expired / cancelled orders, Week 6) don't count.
-- Prisma cannot express partial indexes; `prisma migrate dev` ignores it in diffs.
CREATE UNIQUE INDEX "uq_order_items_active_seat"
  ON "order_items"("seat_id")
  WHERE "released_at" IS NULL;
