-- Pause switches (Settings → Pause switches) reuse platform_flags. Additive: three nullable columns.
ALTER TABLE "platform_flags"
  ADD COLUMN "reason" TEXT,
  ADD COLUMN "message" TEXT,
  ADD COLUMN "remind_at" TIMESTAMP(3);
