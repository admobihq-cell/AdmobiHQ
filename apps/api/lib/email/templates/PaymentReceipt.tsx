import * as React from "react"
import { Section, Text } from "react-email"

import {
  CTAButton,
  DetailsCard,
  EmailLayout,
  emailStyles,
  Hero,
  ReceiptTable,
} from "@workspace/email"

interface PaymentReceiptProps {
  amountKes: number
  /** "M-Pesa", "Card", … — already humanised by the caller. */
  method: string
  invoiceNumber: string
  /** Campaign name, or null for a standalone top-up. */
  campaignName: string | null
  paidAt: Date
}

export function billingInvoicesUrl(): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://app.admobihq.com"
  return `${base.replace(/\/$/, "")}/billing?tab=invoices`
}

export const formatKes = (amount: number) =>
  amount.toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })

export const PaymentReceipt = ({
  amountKes,
  method,
  invoiceNumber,
  campaignName,
  paidAt,
}: PaymentReceiptProps) => {
  const amount = `KES ${formatKes(amountKes)}`
  return (
    <EmailLayout preview={`Receipt: ${amount}`}>
      <Hero headline="Payment received" status={{ tone: "success", label: "Paid" }} />

      <Section style={emailStyles.body}>
        <Text style={emailStyles.paragraph}>
          Thanks — we received your payment. Keep this email as your receipt.
        </Text>

        <ReceiptTable
          lines={[{ description: campaignName ?? "Account top-up", amount }]}
          total={{ label: "Total paid", amount }}
        />

        <DetailsCard
          rows={[
            { label: "Paid by", value: method },
            { label: "Invoice", value: invoiceNumber },
            {
              label: "Date",
              value: paidAt.toLocaleDateString("en-KE", {
                timeZone: "Africa/Nairobi",
                dateStyle: "medium",
              }),
            },
          ]}
        />
      </Section>

      <Section style={emailStyles.cta}>
        <CTAButton href={billingInvoicesUrl()}>View receipt</CTAButton>
      </Section>
    </EmailLayout>
  )
}
