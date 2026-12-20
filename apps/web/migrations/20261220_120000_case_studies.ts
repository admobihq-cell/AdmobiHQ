import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Generated, not hand-typed: `payload migrate:create` prompts interactively and its JSON
// snapshots predate the "cms" schema, so this is drizzle-kit's generateMigration diff of
// Payload's schema with and without the case-studies collection. It only creates
// case-study objects, plus the lock-table column every collection gets.
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
CREATE TYPE "cms"."enum_case_studies_industry" AS ENUM('retail', 'fmcg', 'finance', 'telecom', 'beauty', 'events', 'government_ngo', 'other');
CREATE TYPE "cms"."enum_case_studies_format" AS ENUM('taxi_top', 'delivery_bike', 'both');
CREATE TYPE "cms"."enum_case_studies_status" AS ENUM('draft', 'published');
CREATE TYPE "cms"."enum__case_studies_v_version_industry" AS ENUM('retail', 'fmcg', 'finance', 'telecom', 'beauty', 'events', 'government_ngo', 'other');
CREATE TYPE "cms"."enum__case_studies_v_version_format" AS ENUM('taxi_top', 'delivery_bike', 'both');
CREATE TYPE "cms"."enum__case_studies_v_version_status" AS ENUM('draft', 'published');
CREATE TABLE "cms"."case_studies_gallery" (
	"_order" integer NOT NULL,
	"_parent_id" integer NOT NULL,
	"id" varchar PRIMARY KEY NOT NULL,
	"image_id" integer
);

CREATE TABLE "cms"."case_studies_zones" (
	"_order" integer NOT NULL,
	"_parent_id" integer NOT NULL,
	"id" varchar PRIMARY KEY NOT NULL,
	"zone" varchar,
	"plays" numeric
);

CREATE TABLE "cms"."case_studies" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" varchar,
	"slug" varchar,
	"summary" varchar,
	"brand_name" varchar,
	"logo_id" integer,
	"client_descriptor" varchar,
	"industry" "cms"."enum_case_studies_industry",
	"cover_image_id" integer,
	"flight_start" timestamp(3) with time zone,
	"flight_end" timestamp(3) with time zone,
	"format" "cms"."enum_case_studies_format",
	"vehicles" numeric,
	"markets" varchar,
	"plays_counted" numeric,
	"screen_hours" numeric,
	"impressions_low" numeric,
	"impressions_likely" numeric,
	"impressions_high" numeric,
	"stats_source" varchar DEFAULT 'Admobi proof-of-play records',
	"stats_checked_on" timestamp(3) with time zone,
	"brief" jsonb,
	"what_we_ran" jsonb,
	"quote_text" varchar,
	"quote_name" varchar,
	"quote_role" varchar,
	"how_we_measured" varchar DEFAULT 'Plays and hours on screen are counted from the vehicles'' play records. Impressions are an estimate modelled from traffic data, shown as a likely figure with a low to high range; they are not counted. Plays count plays, not people.',
	"published_at" timestamp(3) with time zone,
	"seo_title" varchar,
	"seo_description" varchar,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"_status" "cms"."enum_case_studies_status" DEFAULT 'draft'
);

CREATE TABLE "cms"."_case_studies_v_version_gallery" (
	"_order" integer NOT NULL,
	"_parent_id" integer NOT NULL,
	"id" serial PRIMARY KEY NOT NULL,
	"image_id" integer,
	"_uuid" varchar
);

CREATE TABLE "cms"."_case_studies_v_version_zones" (
	"_order" integer NOT NULL,
	"_parent_id" integer NOT NULL,
	"id" serial PRIMARY KEY NOT NULL,
	"zone" varchar,
	"plays" numeric,
	"_uuid" varchar
);

CREATE TABLE "cms"."_case_studies_v" (
	"id" serial PRIMARY KEY NOT NULL,
	"parent_id" integer,
	"version_title" varchar,
	"version_slug" varchar,
	"version_summary" varchar,
	"version_brand_name" varchar,
	"version_logo_id" integer,
	"version_client_descriptor" varchar,
	"version_industry" "cms"."enum__case_studies_v_version_industry",
	"version_cover_image_id" integer,
	"version_flight_start" timestamp(3) with time zone,
	"version_flight_end" timestamp(3) with time zone,
	"version_format" "cms"."enum__case_studies_v_version_format",
	"version_vehicles" numeric,
	"version_markets" varchar,
	"version_plays_counted" numeric,
	"version_screen_hours" numeric,
	"version_impressions_low" numeric,
	"version_impressions_likely" numeric,
	"version_impressions_high" numeric,
	"version_stats_source" varchar DEFAULT 'Admobi proof-of-play records',
	"version_stats_checked_on" timestamp(3) with time zone,
	"version_brief" jsonb,
	"version_what_we_ran" jsonb,
	"version_quote_text" varchar,
	"version_quote_name" varchar,
	"version_quote_role" varchar,
	"version_how_we_measured" varchar DEFAULT 'Plays and hours on screen are counted from the vehicles'' play records. Impressions are an estimate modelled from traffic data, shown as a likely figure with a low to high range; they are not counted. Plays count plays, not people.',
	"version_published_at" timestamp(3) with time zone,
	"version_seo_title" varchar,
	"version_seo_description" varchar,
	"version_updated_at" timestamp(3) with time zone,
	"version_created_at" timestamp(3) with time zone,
	"version__status" "cms"."enum__case_studies_v_version_status" DEFAULT 'draft',
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"latest" boolean
);

ALTER TABLE "cms"."payload_locked_documents_rels" ADD COLUMN "case_studies_id" integer;
ALTER TABLE "cms"."case_studies_gallery" ADD CONSTRAINT "case_studies_gallery_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "cms"."media"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cms"."case_studies_gallery" ADD CONSTRAINT "case_studies_gallery_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."case_studies"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "cms"."case_studies_zones" ADD CONSTRAINT "case_studies_zones_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."case_studies"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "cms"."case_studies" ADD CONSTRAINT "case_studies_logo_id_media_id_fk" FOREIGN KEY ("logo_id") REFERENCES "cms"."media"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cms"."case_studies" ADD CONSTRAINT "case_studies_cover_image_id_media_id_fk" FOREIGN KEY ("cover_image_id") REFERENCES "cms"."media"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cms"."_case_studies_v_version_gallery" ADD CONSTRAINT "_case_studies_v_version_gallery_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "cms"."media"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cms"."_case_studies_v_version_gallery" ADD CONSTRAINT "_case_studies_v_version_gallery_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."_case_studies_v"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "cms"."_case_studies_v_version_zones" ADD CONSTRAINT "_case_studies_v_version_zones_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "cms"."_case_studies_v"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "cms"."_case_studies_v" ADD CONSTRAINT "_case_studies_v_parent_id_case_studies_id_fk" FOREIGN KEY ("parent_id") REFERENCES "cms"."case_studies"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cms"."_case_studies_v" ADD CONSTRAINT "_case_studies_v_version_logo_id_media_id_fk" FOREIGN KEY ("version_logo_id") REFERENCES "cms"."media"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "cms"."_case_studies_v" ADD CONSTRAINT "_case_studies_v_version_cover_image_id_media_id_fk" FOREIGN KEY ("version_cover_image_id") REFERENCES "cms"."media"("id") ON DELETE set null ON UPDATE no action;
CREATE INDEX "case_studies_gallery_order_idx" ON "cms"."case_studies_gallery" USING btree ("_order");
CREATE INDEX "case_studies_gallery_parent_id_idx" ON "cms"."case_studies_gallery" USING btree ("_parent_id");
CREATE INDEX "case_studies_gallery_image_idx" ON "cms"."case_studies_gallery" USING btree ("image_id");
CREATE INDEX "case_studies_zones_order_idx" ON "cms"."case_studies_zones" USING btree ("_order");
CREATE INDEX "case_studies_zones_parent_id_idx" ON "cms"."case_studies_zones" USING btree ("_parent_id");
CREATE UNIQUE INDEX "case_studies_slug_idx" ON "cms"."case_studies" USING btree ("slug");
CREATE INDEX "case_studies_logo_idx" ON "cms"."case_studies" USING btree ("logo_id");
CREATE INDEX "case_studies_cover_image_idx" ON "cms"."case_studies" USING btree ("cover_image_id");
CREATE INDEX "case_studies_updated_at_idx" ON "cms"."case_studies" USING btree ("updated_at");
CREATE INDEX "case_studies_created_at_idx" ON "cms"."case_studies" USING btree ("created_at");
CREATE INDEX "case_studies__status_idx" ON "cms"."case_studies" USING btree ("_status");
CREATE INDEX "_case_studies_v_version_gallery_order_idx" ON "cms"."_case_studies_v_version_gallery" USING btree ("_order");
CREATE INDEX "_case_studies_v_version_gallery_parent_id_idx" ON "cms"."_case_studies_v_version_gallery" USING btree ("_parent_id");
CREATE INDEX "_case_studies_v_version_gallery_image_idx" ON "cms"."_case_studies_v_version_gallery" USING btree ("image_id");
CREATE INDEX "_case_studies_v_version_zones_order_idx" ON "cms"."_case_studies_v_version_zones" USING btree ("_order");
CREATE INDEX "_case_studies_v_version_zones_parent_id_idx" ON "cms"."_case_studies_v_version_zones" USING btree ("_parent_id");
CREATE INDEX "_case_studies_v_parent_idx" ON "cms"."_case_studies_v" USING btree ("parent_id");
CREATE INDEX "_case_studies_v_version_version_slug_idx" ON "cms"."_case_studies_v" USING btree ("version_slug");
CREATE INDEX "_case_studies_v_version_version_logo_idx" ON "cms"."_case_studies_v" USING btree ("version_logo_id");
CREATE INDEX "_case_studies_v_version_version_cover_image_idx" ON "cms"."_case_studies_v" USING btree ("version_cover_image_id");
CREATE INDEX "_case_studies_v_version_version_updated_at_idx" ON "cms"."_case_studies_v" USING btree ("version_updated_at");
CREATE INDEX "_case_studies_v_version_version_created_at_idx" ON "cms"."_case_studies_v" USING btree ("version_created_at");
CREATE INDEX "_case_studies_v_version_version__status_idx" ON "cms"."_case_studies_v" USING btree ("version__status");
CREATE INDEX "_case_studies_v_created_at_idx" ON "cms"."_case_studies_v" USING btree ("created_at");
CREATE INDEX "_case_studies_v_updated_at_idx" ON "cms"."_case_studies_v" USING btree ("updated_at");
CREATE INDEX "_case_studies_v_latest_idx" ON "cms"."_case_studies_v" USING btree ("latest");
ALTER TABLE "cms"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_case_studies_fk" FOREIGN KEY ("case_studies_id") REFERENCES "cms"."case_studies"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "payload_locked_documents_rels_case_studies_id_idx" ON "cms"."payload_locked_documents_rels" USING btree ("case_studies_id");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "cms"."payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_case_studies_fk";
  DROP INDEX IF EXISTS "cms"."payload_locked_documents_rels_case_studies_id_idx";
  ALTER TABLE "cms"."payload_locked_documents_rels" DROP COLUMN IF EXISTS "case_studies_id";
  DROP TABLE IF EXISTS "cms"."case_studies_gallery" CASCADE;
  DROP TABLE IF EXISTS "cms"."case_studies_zones" CASCADE;
  DROP TABLE IF EXISTS "cms"."_case_studies_v_version_gallery" CASCADE;
  DROP TABLE IF EXISTS "cms"."_case_studies_v_version_zones" CASCADE;
  DROP TABLE IF EXISTS "cms"."_case_studies_v" CASCADE;
  DROP TABLE IF EXISTS "cms"."case_studies" CASCADE;
  DROP TYPE IF EXISTS "cms"."enum_case_studies_industry";
  DROP TYPE IF EXISTS "cms"."enum_case_studies_format";
  DROP TYPE IF EXISTS "cms"."enum_case_studies_status";
  DROP TYPE IF EXISTS "cms"."enum__case_studies_v_version_industry";
  DROP TYPE IF EXISTS "cms"."enum__case_studies_v_version_format";
  DROP TYPE IF EXISTS "cms"."enum__case_studies_v_version_status";`)
}
