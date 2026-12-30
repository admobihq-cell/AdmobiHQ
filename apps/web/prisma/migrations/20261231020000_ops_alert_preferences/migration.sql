-- What each member of staff changed on Settings → My alerts. New table, nothing else changes.
CREATE TABLE "ops_alert_preferences" (
  "clerk_user_id" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ops_alert_preferences_pkey" PRIMARY KEY ("clerk_user_id", "type", "channel")
);
