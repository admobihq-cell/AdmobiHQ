import { companySchema, companySellerSchema, type CompanyDetails, type CompanySeller } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

/** What prints until someone saves Settings → Company & billing. */
export const ADMOBI_COMPANY: CompanyDetails = {
  name: "Admobi Media",
  contactPerson: "Victor Musembi",
  city: "Nairobi",
  email: "victor@admobihq.com",
  phone: "+254703643560",
  website: "https://admobihq.com/",
  // Left empty so nothing fake is printed. Filled in on the settings page.
  taxPin: "",
  bankName: "",
  accountName: "",
  accountNumber: "",
  branch: "",
  paybill: "",
  paybillAccount: "",
  note: "Thank you for choosing Admobi.",
  paymentInstructions: "Pay by bank transfer or M-Pesa. Quote the document number as your reference.",
  quoteTerms: "This quote is valid until the expiry date shown above.",
  invoiceTerms: "Payment is due by the due date shown above.",
}

/** Admobi's details as they stand now. */
export async function loadCompany(): Promise<CompanyDetails> {
  const row = await prisma.companySettings.findUnique({ where: { id: 1 }, select: { details: true } })
  return row ? companySchema.parse({ ...ADMOBI_COMPANY, ...(row.details as object) }) : ADMOBI_COMPANY
}

/** The half that is copied onto a document when it is sent. */
export const sellerOf = (company: CompanyDetails): CompanySeller => companySellerSchema.parse(company)

/** The copy on a sent document; null on a draft, or one sent before copies were kept. */
export const savedSeller = (value: unknown): CompanySeller | null => (value ? companySellerSchema.parse(value) : null)
