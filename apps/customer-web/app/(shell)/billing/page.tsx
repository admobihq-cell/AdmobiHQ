import { Suspense } from "react"

import { BillingView } from "@/components/billing/billing-view"
import { getPlatformFlags } from "@/lib/flags"

import BillingLoading from "./loading"

export const metadata = { title: "Finance & Billing" }

export default async function BillingPage() {
  const payInvoices = (await getPlatformFlags()).has("invoice_payments")
  return (
    // The view reads ?tab= and ?range= with useSearchParams, which needs a boundary here.
    <Suspense fallback={<BillingLoading />}>
      <BillingView payInvoices={payInvoices} />
    </Suspense>
  )
}
