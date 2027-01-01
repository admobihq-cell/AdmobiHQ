-- Pictures on greetings and announcements, the ops picture library, and holidays that repeat every year.
-- Additive: a new table and new columns.
ALTER TABLE "holiday_greetings"
  ADD COLUMN "image_url" TEXT,
  ADD COLUMN "image_alt" TEXT,
  ADD COLUMN "repeats_yearly" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "announcement_broadcasts" ADD COLUMN "image_alt" TEXT;
ALTER TABLE "announcement_deliveries" ADD COLUMN "image_alt" TEXT;

CREATE TABLE "ops_media_assets" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "alt" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "created_by_email" TEXT NOT NULL,
    "archived_at" TIMESTAMP(3),
    "archived_by_email" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ops_media_assets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ops_media_assets_url_key" ON "ops_media_assets"("url");
CREATE INDEX "ops_media_assets_archived_at_created_at_idx" ON "ops_media_assets"("archived_at", "created_at");
