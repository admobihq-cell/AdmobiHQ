import { z } from "zod"

const line = (max: number) => z.string().trim().max(max)

/** Admobi's own details. The seller half is printed on, and frozen into, every sent invoice and quote. */
export const companySellerSchema = z.object({
  name: line(100).min(1, "Add the company name"),
  contactPerson: line(100),
  city: line(100),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email")]),
  phone: line(40),
  website: line(200),
  taxPin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]\d{9}[A-Z])?$/, "A KRA PIN is a letter, nine digits and a letter, like P051234567Z"),
  bankName: line(100),
  accountName: line(100),
  accountNumber: line(40),
  branch: line(100),
  paybill: z.string().trim().regex(/^(\d{5,7})?$/, "A paybill is 5 to 7 digits"),
  paybillAccount: line(60),
})
export type CompanySeller = z.infer<typeof companySellerSchema>

export const companySchema = companySellerSchema.extend({
  note: line(2000),
  paymentInstructions: line(2000),
  quoteTerms: line(2000),
  invoiceTerms: line(2000),
})
export type CompanyDetails = z.infer<typeof companySchema>
export type CompanyField = keyof CompanyDetails

/** Changing one of these sends customers' money somewhere else. */
export const PAYMENT_FIELDS = ["bankName", "accountName", "accountNumber", "branch", "paybill", "paybillAccount"] as const
export type PaymentField = (typeof PAYMENT_FIELDS)[number]

export const COMPANY_FIELD_LABEL: Record<CompanyField, string> = {
  name: "Company name",
  contactPerson: "Contact person",
  city: "City",
  email: "Email",
  phone: "Phone",
  website: "Website",
  taxPin: "KRA PIN",
  bankName: "Bank",
  accountName: "Account name",
  accountNumber: "Account number",
  branch: "Branch",
  paybill: "Paybill",
  paybillAccount: "Paybill account",
  note: "Note",
  paymentInstructions: "Payment instructions",
  quoteTerms: "Quote terms",
  invoiceTerms: "Invoice terms",
}

export const changedFields = (from: CompanyDetails, to: CompanyDetails) =>
  (Object.keys(COMPANY_FIELD_LABEL) as CompanyField[]).filter((field) => from[field] !== to[field])

export const changedPaymentFields = (from: CompanyDetails, to: CompanyDetails): PaymentField[] =>
  PAYMENT_FIELDS.filter((field) => from[field] !== to[field])

/** The "Pay to" lines on an unpaid invoice; empty until there is somewhere to pay. */
export function payToLines(seller: CompanySeller): [string, string][] {
  const bank: [string, string][] = seller.accountNumber
    ? [["Bank", seller.bankName], ["Branch", seller.branch], ["Account name", seller.accountName], ["Account number", seller.accountNumber]]
    : []
  const paybill: [string, string][] = seller.paybill ? [["M-Pesa paybill", seller.paybill], ["Paybill account", seller.paybillAccount]] : []
  return [...bank, ...paybill].filter(([, value]) => value !== "")
}

export const companyUpdateSchema = z.object({
  /** Only the fields being changed. */
  details: companySchema.partial(),
  /** Must be true when a payment field changes: the person has seen the old and new values. */
  confirmPayment: z.boolean().default(false),
})
export type CompanyUpdateInput = z.input<typeof companyUpdateSchema>

export type CompanyDto = { details: CompanyDetails; updated_by_email: string | null; updated_at: string | null }

export type CompanyFieldGroup = { title: string; about: string; fields: CompanyField[] }
/** How the settings form is laid out. Each group is saved by itself. */
export const COMPANY_FIELD_GROUPS: CompanyFieldGroup[] = [
  {
    title: "Company details",
    about: "Printed at the top of invoices, quotes, statements and the media kit.",
    fields: ["name", "taxPin", "contactPerson", "city", "email", "phone", "website"],
  },
  {
    title: "How customers pay",
    about: "Printed on unpaid invoices. Changing these emails every admin.",
    fields: ["bankName", "branch", "accountName", "accountNumber", "paybill", "paybillAccount", "paymentInstructions"],
  },
  {
    title: "Standard wording",
    about: "What a new invoice or quote starts with. It can be changed on each one.",
    fields: ["note", "invoiceTerms", "quoteTerms"],
  },
]
export const COMPANY_LONG_FIELDS: ReadonlySet<CompanyField> = new Set<CompanyField>(["note", "paymentInstructions", "invoiceTerms", "quoteTerms"])
