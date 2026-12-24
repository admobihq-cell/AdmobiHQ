import { TERMS_OF_USE } from "@workspace/ops-contracts/legal"

import { LegalPage } from "@/components/landing/legal-page"
import { pageMetadata } from "@/lib/seo/site"

export const metadata = pageMetadata({
  title: "Terms of use",
  description:
    "Terms governing use of the Admobi website and submission of campaign, fleet, and driver enquiries in Kenya.",
  path: "/terms",
})

export default function TermsPage() {
  return <LegalPage document={TERMS_OF_USE} />
}
