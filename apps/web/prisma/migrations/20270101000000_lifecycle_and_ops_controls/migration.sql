-- Customer messages, reports, invoice payments, artwork changes, saved views, account controls, SOS escalation
-- and holiday greetings. Additive: new tables and nullable columns, and one column that may now be empty.

-- New columns
ALTER TABLE "advertiser_orgs" ADD COLUMN "report_recipients_set_at" TIMESTAMP(3);

ALTER TABLE "platform_flags" ADD COLUMN "first_enabled_at" TIMESTAMP(3);

ALTER TABLE "campaigns"
  ADD COLUMN "continues_campaign_id" INTEGER,
  ADD COLUMN "continues_mode" TEXT;
-- By hand.
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_continues_mode_check" CHECK ("continues_mode" IN ('extend', 'add_budget'));
CREATE INDEX "campaigns_continues_campaign_id_idx" ON "campaigns"("continues_campaign_id");
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_continues_campaign_id_fkey" FOREIGN KEY ("continues_campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "payments" ADD COLUMN "billing_document_id" INTEGER;
CREATE INDEX "payments_billing_document_id_idx" ON "payments"("billing_document_id");
ALTER TABLE "payments" ADD CONSTRAINT "payments_billing_document_id_fkey" FOREIGN KEY ("billing_document_id") REFERENCES "billing_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "billing_documents"
  ADD COLUMN "decided_at" TIMESTAMP(3),
  ADD COLUMN "decided_by" TEXT,
  ADD COLUMN "decline_reason" TEXT;

ALTER TABLE "billing_document_payments"
  ADD COLUMN "payment_id" INTEGER,
  ADD COLUMN "provider_ref" TEXT;
CREATE UNIQUE INDEX "billing_document_payments_payment_id_key" ON "billing_document_payments"("payment_id");
CREATE UNIQUE INDEX "billing_document_payments_provider_ref_key" ON "billing_document_payments"("provider_ref");
ALTER TABLE "billing_document_payments" ADD CONSTRAINT "billing_document_payments_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "safety_incidents"
  ALTER COLUMN "driver_clerk_user_id" DROP NOT NULL,
  ADD COLUMN "reported_place" TEXT,
  ADD COLUMN "logged_by_clerk_id" TEXT,
  ADD COLUMN "logged_by_name" TEXT,
  ADD COLUMN "client_request_id" TEXT,
  ADD COLUMN "escalated_at" TIMESTAMP(3),
  ADD COLUMN "admins_alerted_at" TIMESTAMP(3);
CREATE UNIQUE INDEX "safety_incidents_client_request_id_key" ON "safety_incidents"("client_request_id");

-- Artwork changes
CREATE TABLE "campaign_creative_changes" (
    "id" SERIAL NOT NULL,
    "campaign_id" INTEGER NOT NULL,
    "old_creative_id" INTEGER,
    "old_name" TEXT NOT NULL,
    "media_asset_id" INTEGER,
    "new_name" TEXT NOT NULL,
    "slot" TEXT NOT NULL DEFAULT 'all',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requested_by" TEXT NOT NULL,
    "reviewed_by_email" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_reason" TEXT,
    "loaded_by_email" TEXT,
    "loaded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_creative_changes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "campaign_creative_changes_campaign_id_idx" ON "campaign_creative_changes"("campaign_id");
CREATE INDEX "campaign_creative_changes_status_idx" ON "campaign_creative_changes"("status");
CREATE INDEX "campaign_creative_changes_old_creative_id_idx" ON "campaign_creative_changes"("old_creative_id");
CREATE INDEX "campaign_creative_changes_media_asset_id_idx" ON "campaign_creative_changes"("media_asset_id");
-- By hand: one open change per campaign.
CREATE UNIQUE INDEX "campaign_creative_changes_one_open_key" ON "campaign_creative_changes"("campaign_id") WHERE "status" IN ('pending', 'approved');
ALTER TABLE "campaign_creative_changes" ADD CONSTRAINT "campaign_creative_changes_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campaign_creative_changes" ADD CONSTRAINT "campaign_creative_changes_old_creative_id_fkey" FOREIGN KEY ("old_creative_id") REFERENCES "campaign_creatives"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "campaign_creative_changes" ADD CONSTRAINT "campaign_creative_changes_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Notification choices and the send ledger
CREATE TABLE "notification_preferences" (
    "audience" TEXT NOT NULL,
    "clerk_user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("audience","clerk_user_id","type","channel")
);

CREATE TABLE "notification_sends" (
    "id" SERIAL NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "clerk_user_id" TEXT,
    "org_id" INTEGER,
    "campaign_id" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'claimed',
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "claimed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "notification_sends_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "notification_sends_dedupe_key_key" ON "notification_sends"("dedupe_key");
CREATE INDEX "notification_sends_kind_status_idx" ON "notification_sends"("kind", "status");
CREATE INDEX "notification_sends_org_id_kind_sent_at_idx" ON "notification_sends"("org_id", "kind", "sent_at");
CREATE INDEX "notification_sends_clerk_user_id_idx" ON "notification_sends"("clerk_user_id");

-- Feedback, reports and share links
CREATE TABLE "campaign_feedback" (
    "id" SERIAL NOT NULL,
    "campaign_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "recipient_key" TEXT NOT NULL,
    "score" INTEGER,
    "comment" TEXT,
    "submitted_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_feedback_pkey" PRIMARY KEY ("id"),
    -- By hand.
    CONSTRAINT "campaign_feedback_score_range" CHECK ("score" BETWEEN 1 AND 5)
);
CREATE UNIQUE INDEX "campaign_feedback_token_hash_key" ON "campaign_feedback"("token_hash");
CREATE UNIQUE INDEX "campaign_feedback_campaign_id_recipient_key_key" ON "campaign_feedback"("campaign_id", "recipient_key");
ALTER TABLE "campaign_feedback" ADD CONSTRAINT "campaign_feedback_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "report_share_links" (
    "id" SERIAL NOT NULL,
    "campaign_id" INTEGER NOT NULL,
    "org_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "report_share_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "report_share_links_token_hash_key" ON "report_share_links"("token_hash");
CREATE INDEX "report_share_links_campaign_id_idx" ON "report_share_links"("campaign_id");
CREATE INDEX "report_share_links_org_id_idx" ON "report_share_links"("org_id");
ALTER TABLE "report_share_links" ADD CONSTRAINT "report_share_links_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "report_share_links" ADD CONSTRAINT "report_share_links_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "advertiser_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "org_report_recipients" (
    "org_id" INTEGER NOT NULL,
    "clerk_user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,

    CONSTRAINT "org_report_recipients_pkey" PRIMARY KEY ("org_id","clerk_user_id","kind")
);
ALTER TABLE "org_report_recipients" ADD CONSTRAINT "org_report_recipients_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "advertiser_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Saved views
CREATE TABLE "saved_views" (
    "id" SERIAL NOT NULL,
    "audience" TEXT NOT NULL,
    "clerk_user_id" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" JSONB NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saved_views_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "saved_views_audience_clerk_user_id_page_name_key" ON "saved_views"("audience", "clerk_user_id", "page", "name");
-- By hand: one default per person and page.
CREATE UNIQUE INDEX "saved_views_one_default_key" ON "saved_views"("audience", "clerk_user_id", "page") WHERE "is_default";

-- Account controls
CREATE TABLE "account_restrictions" (
    "id" SERIAL NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "public_message" TEXT,
    "ends_at" TIMESTAMP(3),
    "email_hash" TEXT,
    "phone_hash" TEXT,
    "created_by_clerk_id" TEXT NOT NULL,
    "created_by_email" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lifted_at" TIMESTAMP(3),
    "lifted_by_email" TEXT,

    CONSTRAINT "account_restrictions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "account_restrictions_subject_type_subject_id_idx" ON "account_restrictions"("subject_type", "subject_id");
CREATE INDEX "account_restrictions_email_hash_idx" ON "account_restrictions"("email_hash");
CREATE INDEX "account_restrictions_phone_hash_idx" ON "account_restrictions"("phone_hash");
-- By hand: one unlifted restriction of each kind.
CREATE UNIQUE INDEX "account_restrictions_one_active_key" ON "account_restrictions"("subject_type", "subject_id", "kind") WHERE "lifted_at" IS NULL;

CREATE TABLE "account_notes" (
    "id" SERIAL NOT NULL,
    "subject_type" TEXT NOT NULL,
    "subject_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'note',
    "body" TEXT NOT NULL,
    "author_clerk_id" TEXT NOT NULL,
    "author_email" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_notes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "account_notes_subject_type_subject_id_created_at_idx" ON "account_notes"("subject_type", "subject_id", "created_at");

-- Holiday greetings
CREATE TABLE "holiday_greetings" (
    "id" SERIAL NOT NULL,
    "holiday_key" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "date_confirmed_at" TIMESTAMP(3),
    "date_confirmed_by" TEXT,
    "channels" TEXT[],
    "audiences" TEXT[],
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "email_subject" TEXT,
    "email_body" TEXT,
    "reminded_week_at" TIMESTAMP(3),
    "reminded_day_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'planned',
    "started_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "broadcast_id" INTEGER,
    "updated_by_email" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "holiday_greetings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "holiday_greetings_holiday_key_year_key" ON "holiday_greetings"("holiday_key", "year");
CREATE INDEX "holiday_greetings_status_date_idx" ON "holiday_greetings"("status", "date");
CREATE INDEX "holiday_greetings_broadcast_id_idx" ON "holiday_greetings"("broadcast_id");
ALTER TABLE "holiday_greetings" ADD CONSTRAINT "holiday_greetings_broadcast_id_fkey" FOREIGN KEY ("broadcast_id") REFERENCES "announcement_broadcasts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
