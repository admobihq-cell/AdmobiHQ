-- The campaign or billing record a support case is about. The label is a snapshot taken when the case was opened.
ALTER TABLE "support_cases"
  ADD COLUMN IF NOT EXISTS "related_type" TEXT,
  ADD COLUMN IF NOT EXISTS "related_id" INTEGER,
  ADD COLUMN IF NOT EXISTS "related_label" TEXT;
