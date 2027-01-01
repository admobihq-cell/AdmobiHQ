import { describe, expect, it } from "vitest"

import type { FinanceSummaryDto } from "./analytics"
import { customerDocumentActions } from "./billing-answers"
import type { CustomerBillingDocumentDto } from "./billing-document"
import {
  assertCheckoutAmount,
  customerDocumentNotes,
  documentPaymentLabel,
  documentProblem,
  exactKes,
  fundingCopy,
  invoicePaymentCopy,
  invoiceStanding,
  quoteAnswer,
} from "./billing-format"
import { formatKes } from "./format"

const now = new Date("2026-11-11T09:00:00Z")
const summary = (
  funding: Partial<FinanceSummaryDto["funding"]>,
  availableKes: number | null = null,
  committedKes = 1000,
) => ({ availableKes, committedKes, funding: { runwayDays: null, ...funding } }) as FinanceSummaryDto

describe("fundingCopy", () => {
  it("asks an org with no ledger to top up, never calls it short", () => {
    expect(fundingCopy(summary({ level: "untracked" }), now).headline).toBe("Top up to start running campaigns")
  })

  it("says how much is missing", () => {
    expect(fundingCopy(summary({ level: "short" }, -400), now).headline).toBe(
      `Your active budgets need ${formatKes(400)} more than you have`,
    )
    expect(fundingCopy(summary({ level: "short" }, -400, 0), now).headline).toBe(
      `Your balance is ${formatKes(400)} below zero`,
    )
  })

  it("projects a run-out date only from real spending", () => {
    expect(fundingCopy(summary({ level: "healthy" }, 5000), now).detail).toBe(
      "There is no recent spending to project a run-out date from.",
    )
    expect(fundingCopy(summary({ level: "low", runwayDays: 3 }, 5000), now).headline).toBe(
      "Your funds run out around 14 Nov",
    )
    expect(fundingCopy(summary({ level: "healthy", runwayDays: 33 }, 5000), now).headline).toBe(
      "You're covered until about 14 Dec",
    )
  })
})

const TODAY = "2027-01-10"
const invoice: CustomerBillingDocumentDto = {
  id: 5,
  kind: "invoice",
  number: "INV/2027/0005",
  status: "sent",
  campaignName: null,
  issueDate: "2027-01-02",
  dueDate: "2027-01-16",
  totalKes: 1000,
  paidKes: 0,
  balanceKes: 1000,
  overpaidKes: 0,
  paymentState: "unpaid",
  decidedAt: null,
  declineReason: null,
  converted: false,
}
const quote: CustomerBillingDocumentDto = { ...invoice, kind: "quote", number: "QT/2027/0003", paymentState: null }

describe("exactKes", () => {
  it("never rounds money that is charged", () => {
    expect(exactKes(1250.5)).toBe("KES 1,250.50")
    expect(exactKes(0.4)).toBe("KES 0.40")
    expect(exactKes(1_000_000)).toBe("KES 1,000,000")
    expect(exactKes(-20)).toBe("-KES 20")
  })
})

describe("documentProblem", () => {
  const refused = (status: number, body: unknown, message = "from the API") => Object.assign(new Error(message), { status, body })

  it("shows the API's own message", () => {
    expect(documentProblem(refused(409, { error: "x" }), "invoice", "checking")).toBe("from the API")
    expect(documentProblem(refused(502, { error: "x" }), "invoice", "checked")).toBe("from the API")
  })

  it("never says that it failed when no answer came", () => {
    for (const error of [new TypeError("Failed to fetch"), refused(504, null, "Request failed (504)")]) {
      for (const check of ["checking", "checked", "unchecked"] as const) {
        const text = documentProblem(error, "invoice", check)
        expect(text).toMatch(/^We lost the connection/)
        expect(text).not.toMatch(/fail|504|fetch/i)
      }
    }
    expect(documentProblem(new TypeError("x"), "quote", "checking")).toContain("checking the quote")
  })
})

describe("paying an invoice", () => {
  it("asks for what is left, and never more than the invoice", () => {
    expect(customerDocumentActions({ ...invoice, balanceKes: 750.5 }, TODAY)).toMatchObject({ pay: true, payKes: 750.5 })
    // A refund larger than what was paid leaves more owing than the invoice is for.
    expect(customerDocumentActions({ ...invoice, balanceKes: 1200 }, TODAY).payKes).toBe(1000)
  })

  it("stops when the payment page is for another amount than the button said", () => {
    const start = { authorizationUrl: "https://x", reference: "r", amountKes: 750.5 }
    expect(() => assertCheckoutAmount(start, 750.5)).not.toThrow()
    expect(() => assertCheckoutAmount({ ...start, amountKes: 0.3 }, 0.1 + 0.2)).not.toThrow()
    try {
      assertCheckoutAmount(start, 1000)
      expect.unreachable()
    } catch (error) {
      // Said as it is, never as a lost connection.
      expect(documentProblem(error, "invoice", "checked")).toBe("The amount to pay is now KES 750.50. Check it, then press Pay again.")
    }
  })
})

describe("invoiceStanding, for an invoice linked to a campaign", () => {
  it("still says where the invoice stands", () => {
    const linked = { ...invoice, campaignName: "Jamhuri sale" }
    expect(invoiceStanding({ ...linked, paidKes: 1000, balanceKes: 0 })).toBe("It's fully paid.")
    expect(invoiceStanding(linked)).toBe("KES 1,000 is still owed.")
  })
})

describe("customerDocumentNotes", () => {
  const notes = (doc: CustomerBillingDocumentDto, payOnline = true) => customerDocumentNotes(doc, payOnline, TODAY)

  it("says nothing about an ordinary open document", () => {
    expect(notes(invoice)).toEqual([])
    expect(notes(quote)).toEqual([])
    expect(notes({ ...quote, dueDate: TODAY })).toEqual([])
  })

  it("says that an invoice for a campaign doesn't pay for the campaign, whether or not it can be paid online", () => {
    const linked = { ...invoice, campaignName: "Jamhuri sale" }
    expect(notes(linked)).toEqual(["Paying this invoice doesn't pay for the campaign Jamhuri sale. The campaign is paid for separately."])
    expect(notes(linked, false)).toEqual(notes(linked))
    expect(notes({ ...quote, campaignName: "Jamhuri sale" })).toEqual([])
  })

  it("says when too little is left to pay online", () => {
    const small = { ...invoice, paidKes: 997.5, balanceKes: 2.5 }
    expect(notes(small)).toEqual(["KES 2.50 is too small to pay online. Use the payment details on the invoice."])
    expect(notes(small, false)).toEqual([])
  })

  it("says what happens to money paid beyond the total, or on a cancelled invoice", () => {
    expect(notes({ ...invoice, balanceKes: 0, paidKes: 1200.5, overpaidKes: 200.5 }, false)[0]).toContain("KES 200.50 more than was owed")
    expect(notes({ ...invoice, status: "void", paidKes: 0 })).toEqual(["This invoice was cancelled."])
    expect(notes({ ...invoice, status: "void", paidKes: 1000, campaignName: "A" })).toEqual([
      "This invoice was cancelled. Our team will contact you about the KES 1,000 you paid.",
    ])
  })

  it("says why a quote can't be answered", () => {
    expect(notes({ ...quote, dueDate: "2027-01-09" })).toEqual(["This quote expired on 9 Jan 2027. Ask us for a new one."])
    expect(notes({ ...quote, converted: true, dueDate: "2027-01-09" })).toEqual(["We've made an invoice from this quote."])
    expect(notes({ ...quote, status: "accepted", decidedAt: "2027-01-08T09:00:00Z" })).toEqual([
      "This quote was accepted on 8 Jan 2027. We'll send you an invoice.",
    ])
    expect(notes({ ...quote, status: "declined" })).toEqual(["This quote was declined."])
    expect(notes({ ...quote, status: "void" })).toEqual(["This quote was cancelled."])
  })
})

describe("invoicePaymentCopy", () => {
  it("names the invoice and never the balance or wallet", () => {
    for (const status of ["pending", "initiated", "success", "failed", "abandoned", "amount_mismatch"] as const) {
      const { title, body } = invoicePaymentCopy({ status, amountKes: 1250.5, documentNumber: "INV/2027/0005" })
      expect(body).toContain("INV/2027/0005")
      expect(`${title} ${body}`).not.toMatch(/balance|wallet/i)
    }
  })

  it("doesn't call leaving the page a failure", () => {
    const { title, body } = invoicePaymentCopy({ status: "abandoned", amountKes: 10, documentNumber: "INV/2027/0005" })
    expect(`${title} ${body}`).not.toMatch(/fail|didn't go through|wrong/i)
  })
})

describe("invoiceStanding", () => {
  it("says what the payment did to the invoice", () => {
    expect(invoiceStanding({ ...invoice, paidKes: 1000, balanceKes: 0 })).toBe("It's fully paid.")
    expect(invoiceStanding({ ...invoice, paidKes: 400, balanceKes: 600 })).toBe("KES 600 is still owed.")
    expect(invoiceStanding({ ...invoice, paidKes: 1100, balanceKes: 0, overpaidKes: 100 })).toContain("KES 100 more than was owed")
    expect(invoiceStanding({ ...invoice, status: "void", paidKes: 1000 })).toContain("cancelled")
  })
})

describe("for ops", () => {
  it("says who answered a quote without a raw user id", () => {
    const answered = { status: "accepted" as const, decidedAt: "2027-01-08T09:00:00Z" }
    expect(quoteAnswer({ ...answered, decidedBy: "user_2abcDEF" })).toBe("Accepted by the customer online on 8 Jan 2027")
    expect(quoteAnswer({ ...answered, decidedBy: "amina@admobihq.com" })).toBe("Accepted on 8 Jan 2027, recorded by amina@admobihq.com")
    expect(quoteAnswer({ status: "declined", decidedAt: null, decidedBy: null })).toBe("Declined")
    expect(quoteAnswer({ status: "sent", decidedAt: null, decidedBy: null })).toBeNull()
  })

  it("names online payments as such", () => {
    expect(documentPaymentLabel({ method: "mpesa", online: true })).toBe("Online, M-Pesa")
    expect(documentPaymentLabel({ method: "other", online: true })).toBe("Online, Paystack")
    expect(documentPaymentLabel({ method: "bank" })).toBe("Bank transfer")
  })
})
