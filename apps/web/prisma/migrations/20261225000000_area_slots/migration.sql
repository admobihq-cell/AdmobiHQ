-- Selling plays by area and time of day. Additive only: two new tables and nullable campaign columns.
ALTER TABLE "campaigns"
  ADD COLUMN IF NOT EXISTS "slot_seconds" INTEGER,
  ADD COLUMN IF NOT EXISTS "dayparts" TEXT,
  ADD COLUMN IF NOT EXISTS "bikes" INTEGER,
  ADD COLUMN IF NOT EXISTS "bike_sides" INTEGER,
  ADD COLUMN IF NOT EXISTS "plays_booked" INTEGER,
  ADD COLUMN IF NOT EXISTS "slots_held_until" TIMESTAMP(3);

CREATE TABLE "area_capacity" (
    "market" TEXT NOT NULL,
    "daypart" TEXT NOT NULL,
    "screen_hours" DECIMAL(8,2) NOT NULL,
    "updated_by_email" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "area_capacity_pkey" PRIMARY KEY ("market","daypart")
);

CREATE TABLE "slot_bookings" (
    "id" SERIAL NOT NULL,
    "campaign_id" INTEGER NOT NULL,
    "market" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "daypart" TEXT NOT NULL,
    "plays" INTEGER NOT NULL,
    "units" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "slot_bookings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "slot_bookings_day_market_daypart_idx" ON "slot_bookings"("day", "market", "daypart");
CREATE UNIQUE INDEX "slot_bookings_campaign_id_day_market_daypart_key" ON "slot_bookings"("campaign_id", "day", "market", "daypart");

ALTER TABLE "slot_bookings" ADD CONSTRAINT "slot_bookings_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
