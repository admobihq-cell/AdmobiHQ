import { expect, it } from "vitest"

import { changedPaymentFields, companySchema, payToLines, type CompanyDetails } from "./company"

const base: CompanyDetails = {
  name: "Admobi", contactPerson: "", city: "", email: "", phone: "", website: "", taxPin: "", bankName: "", accountName: "",
  accountNumber: "", branch: "", paybill: "", paybillAccount: "", note: "", paymentInstructions: "", quoteTerms: "", invoiceTerms: "",
}

it("checks the KRA PIN's shape, and lets it be empty", () => {
  const pin = (taxPin: string) => companySchema.safeParse({ ...base, taxPin })
  expect(pin("").success).toBe(true)
  expect(pin(" p051234567z ").data?.taxPin).toBe("P051234567Z")
  expect(pin("P05123456Z").success).toBe(false)
})

it("prints only the ways to pay that are filled in", () => {
  expect(payToLines(base)).toEqual([])
  // A bank name alone is nowhere to send money.
  expect(payToLines({ ...base, bankName: "Test Bank" })).toEqual([])
  expect(payToLines({ ...base, bankName: "Test Bank", accountNumber: "0001", paybill: "123456" })).toEqual([
    ["Bank", "Test Bank"], ["Account number", "0001"], ["M-Pesa paybill", "123456"],
  ])
})

it("spots a change to where money goes", () => {
  expect(changedPaymentFields(base, { ...base, note: "Hi" })).toEqual([])
  expect(changedPaymentFields(base, { ...base, paybill: "123456" })).toEqual(["paybill"])
})
