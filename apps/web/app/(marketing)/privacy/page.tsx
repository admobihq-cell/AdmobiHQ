import { PRIVACY_POLICY } from "@workspace/ops-contracts/legal"

import { LegalPage } from "@/components/landing/legal-page"
import { pageMetadata } from "@/lib/seo/site"

export const metadata = pageMetadata({
  title: "Privacy policy",
  description:
    "What personal data Admobi holds about advertisers, drivers and visitors, why, for how long, who processes it, and your rights under the Kenya Data Protection Act, 2019.",
  path: "/privacy",
})

export default function PrivacyPage() {
  return <LegalPage document={PRIVACY_POLICY} />
}
