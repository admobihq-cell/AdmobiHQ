-- Admobi's own details (Settings → Company & billing), and a copy of them on each sent document.
CREATE TABLE "company_settings" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "details" JSONB NOT NULL,
  "updated_by_email" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "company_settings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "company_settings_one_row" CHECK ("id" = 1)
);

ALTER TABLE "billing_documents" ADD COLUMN "seller" JSONB;
ALTER TABLE "invoices" ADD COLUMN "seller" JSONB;

-- Documents already sent keep printing what they print today (ADMOBI_COMPANY in apps/api/lib/billing/company.ts).
UPDATE "billing_documents" SET "seller" = '{"name":"Admobi Media","contactPerson":"Victor Musembi","city":"Nairobi","email":"victor@admobihq.com","phone":"+254703643560","website":"https://admobihq.com/","taxPin":"","bankName":"","accountName":"","accountNumber":"","branch":"","paybill":"","paybillAccount":""}'::jsonb
WHERE "status" <> 'draft';
UPDATE "invoices" SET "seller" = '{"name":"Admobi Media","contactPerson":"Victor Musembi","city":"Nairobi","email":"victor@admobihq.com","phone":"+254703643560","website":"https://admobihq.com/","taxPin":"","bankName":"","accountName":"","accountNumber":"","branch":"","paybill":"","paybillAccount":""}'::jsonb;
