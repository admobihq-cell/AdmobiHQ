-- The ops Media Manager: folders, stars and private files next to the pictures already there.
-- Additive: new tables, new columns, and four columns that may now be empty. Existing rows stay as they are.
CREATE TABLE "ops_media_folders" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "created_by_email" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ops_media_folders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ops_media_folders_name_key" ON "ops_media_folders"("name");

ALTER TABLE "ops_media_assets"
  ALTER COLUMN "alt" DROP NOT NULL,
  ALTER COLUMN "url" DROP NOT NULL,
  ALTER COLUMN "width" DROP NOT NULL,
  ALTER COLUMN "height" DROP NOT NULL,
  ADD COLUMN "cloudinary_public_id" TEXT,
  ADD COLUMN "resource_type" TEXT NOT NULL DEFAULT 'image',
  ADD COLUMN "duration_seconds" DECIMAL(8,2),
  ADD COLUMN "original_filename" TEXT,
  ADD COLUMN "folder_id" INTEGER;
CREATE UNIQUE INDEX "ops_media_assets_cloudinary_public_id_key" ON "ops_media_assets"("cloudinary_public_id");
CREATE INDEX "ops_media_assets_folder_id_idx" ON "ops_media_assets"("folder_id");
ALTER TABLE "ops_media_assets" ADD CONSTRAINT "ops_media_assets_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "ops_media_folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ops_media_stars" (
    "ops_media_asset_id" INTEGER NOT NULL,
    "clerk_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ops_media_stars_pkey" PRIMARY KEY ("ops_media_asset_id", "clerk_user_id")
);
CREATE INDEX "ops_media_stars_clerk_user_id_idx" ON "ops_media_stars"("clerk_user_id");
ALTER TABLE "ops_media_stars" ADD CONSTRAINT "ops_media_stars_ops_media_asset_id_fkey" FOREIGN KEY ("ops_media_asset_id") REFERENCES "ops_media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
