-- Deleted advertiser organizations are kept as tombstones (see AdvertiserOrg.deleted_at).
ALTER TABLE "advertiser_orgs" ADD COLUMN "deleted_at" TIMESTAMP(3);
