-- Ops books a campaign for a customer without an account. Additive: nullable columns, one new table,
-- and three author columns that may now be empty.
ALTER TABLE "campaigns"
  ALTER COLUMN "clerk_user_id" DROP NOT NULL,
  ADD COLUMN "booked_by_ops_id" TEXT,
  ADD COLUMN "booked_by_ops_email" TEXT,
  ADD COLUMN "lead_id" INTEGER,
  ADD COLUMN "ops_hold_until" TIMESTAMP(3),
  ADD COLUMN "hold_reminded_at" TIMESTAMP(3),
  ADD COLUMN "hold_lapsed_at" TIMESTAMP(3),
  ADD COLUMN "artwork_reminded_at" TIMESTAMP(3);

CREATE INDEX "campaigns_ops_hold_until_idx" ON "campaigns"("ops_hold_until");

ALTER TABLE "media_assets"
  ALTER COLUMN "created_by_clerk_user_id" DROP NOT NULL,
  ADD COLUMN "uploaded_by_label" TEXT;

ALTER TABLE "payments" ALTER COLUMN "created_by" DROP NOT NULL;

ALTER TABLE "advertiser_invitations"
  ALTER COLUMN "invited_by_clerk_user_id" DROP NOT NULL,
  ADD COLUMN "makes_owner" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "booking_links" (
    "id" SERIAL NOT NULL,
    "campaign_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "booking_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "booking_links_token_hash_key" ON "booking_links"("token_hash");
CREATE INDEX "booking_links_campaign_id_idx" ON "booking_links"("campaign_id");

ALTER TABLE "booking_links" ADD CONSTRAINT "booking_links_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
