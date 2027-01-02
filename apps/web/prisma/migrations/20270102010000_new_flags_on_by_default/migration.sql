-- The six flags from customer lifecycle and ops controls start on. Ops can still switch each one off.
-- One that was already on once keeps what ops chose. first_enabled_at is the launch date: nothing is sent about
-- campaigns that ended before it.
INSERT INTO "platform_flags" ("key", "enabled", "first_enabled_at", "updated_at")
SELECT key, true, now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC'
FROM unnest(ARRAY['lifecycle_messages', 'campaign_reports', 'invoice_payments', 'artwork_changes', 'campaign_copies', 'holiday_greetings']) AS key
ON CONFLICT ("key") DO UPDATE
SET "enabled" = true, "first_enabled_at" = EXCLUDED."first_enabled_at", "updated_at" = EXCLUDED."updated_at"
WHERE "platform_flags"."first_enabled_at" IS NULL;
