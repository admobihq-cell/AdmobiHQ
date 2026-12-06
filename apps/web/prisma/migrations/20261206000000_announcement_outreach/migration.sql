-- Advertiser outreach via announcements (additive only).

-- CreateTable
CREATE TABLE "announcement_templates" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "intent" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "email_subject" TEXT NOT NULL,
    "email_body" TEXT NOT NULL,
    "default_channels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "archived_at" TIMESTAMP(3),
    "created_by_email" TEXT NOT NULL,
    "updated_by_email" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "announcement_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "announcement_templates_key_key" ON "announcement_templates"("key");

-- AlterTable
ALTER TABLE "announcement_broadcasts"
    ADD COLUMN "audience" TEXT NOT NULL DEFAULT 'apps',
    ADD COLUMN "org_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    ADD COLUMN "member_scope" TEXT,
    ADD COLUMN "channels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "template_id" INTEGER,
    ADD COLUMN "email_subject" TEXT,
    ADD COLUMN "email_body" TEXT,
    ADD COLUMN "email_sent_count" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "email_failed_count" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "announcement_broadcasts_audience_idx" ON "announcement_broadcasts"("audience");

-- AddForeignKey
ALTER TABLE "announcement_broadcasts" ADD CONSTRAINT "announcement_broadcasts_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "announcement_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed the starter templates. Safe to re-run; ops can edit or archive them.
INSERT INTO "announcement_templates"
    ("key", "name", "intent", "title", "body", "email_subject", "email_body", "default_channels", "created_by_email", "updated_by_email", "updated_at")
VALUES
    ('dormant_checkin', 'Dormant check-in', 'dormant',
     'We miss you, {{first_name}}',
     'It''s been a while since {{org_name}} ran a campaign. Anything in the way? Reply and we''ll help.',
     'Is something getting in the way, {{first_name}}?',
     E'Hi {{first_name}},\n\nWe noticed {{org_name}} hasn''t run a campaign on Admobi in a while.\n\nIf something got in the way, whether pricing, setup or a campaign that didn''t go as planned, just reply to this email and we''ll help you sort it out.\n\nThe Admobi team',
     ARRAY['in_app','push','email'], 'system', 'system', CURRENT_TIMESTAMP),
    ('short_of_funds', 'Short of funds', 'short_of_funds',
     'Top up to keep {{org_name}} running',
     'Your campaign budgets are higher than your wallet balance, so they may pause. Top up, or reply if you need a hand.',
     'Your Admobi balance is short',
     E'Hi {{first_name}},\n\nThe budgets on {{org_name}}''s campaigns are higher than your wallet balance, so they may pause before they finish.\n\nTop up your wallet to keep them running. If something about topping up isn''t working, just reply to this email and we''ll help you sort it out.\n\nThe Admobi team',
     ARRAY['in_app','push','email'], 'system', 'system', CURRENT_TIMESTAMP),
    ('rejected_repeatedly', 'Rejected repeatedly', 'rejected_repeatedly',
     'Let''s get your campaign approved',
     'A few of {{org_name}}''s campaigns have been sent back. Reply and we''ll walk you through what to change.',
     'Help getting your campaign approved',
     E'Hi {{first_name}},\n\nA few of {{org_name}}''s campaigns have been sent back for changes, and we''d like to help you get them live.\n\nJust reply to this email and we''ll walk you through exactly what to change.\n\nThe Admobi team',
     ARRAY['in_app','push','email'], 'system', 'system', CURRENT_TIMESTAMP),
    ('spend_down', 'Spend down', 'spend_down',
     'Is everything OK, {{first_name}}?',
     '{{org_name}}''s spend has dropped recently. If something isn''t working, tell us and we''ll help.',
     'Checking in on {{org_name}}''s campaigns',
     E'Hi {{first_name}},\n\nWe noticed {{org_name}}''s spend on Admobi has dropped recently, and wanted to check that everything is working for you.\n\nIf something isn''t, just reply to this email and we''ll help you sort it out.\n\nThe Admobi team',
     ARRAY['in_app','push','email'], 'system', 'system', CURRENT_TIMESTAMP),
    ('general_help', 'Need a hand?', 'general',
     'Need a hand, {{first_name}}?',
     'We''re here if you have questions about your campaigns or account. Reply to this message anytime.',
     'We''re here to help',
     E'Hi {{first_name}},\n\nWe''re here if you have any questions about {{org_name}}''s campaigns or your account.\n\nJust reply to this email and we''ll help you sort it out.\n\nThe Admobi team',
     ARRAY['in_app','push','email'], 'system', 'system', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
