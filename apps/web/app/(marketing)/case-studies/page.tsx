import type { Metadata } from "next"
import { unstable_noStore as noStore } from "next/cache"

import { CaseStudiesIndex } from "@/components/case-studies/case-studies-index"
import { MarketingPageJsonLd } from "@/components/seo/marketing-page-json-ld"
import { getCachedCaseStudies } from "@/lib/payload/case-study-queries"
import { isPayloadConfigured } from "@/lib/payload/help-queries"
import { CASE_STUDIES_PATH, caseStudiesPageMetadata } from "@/lib/seo/site"

export const revalidate = 86400

const DESCRIPTION =
  "Taxi-top campaigns in Kenya with the delivery on the record: plays counted from the vehicles, and impressions estimated with a range."

export const metadata: Metadata = caseStudiesPageMetadata({
  title: "Case studies | taxi-top campaign results | Admobi Kenya",
  description: DESCRIPTION,
})

export default async function CaseStudiesPage() {
  const studies = isPayloadConfigured()
    ? await getCachedCaseStudies().catch((error) => {
        console.error("[case-studies] Failed to load case studies:", error)
        noStore()
        return []
      })
    : []

  return (
    <>
      <MarketingPageJsonLd
        path={CASE_STUDIES_PATH}
        name="Case studies"
        description={DESCRIPTION}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Case studies", path: CASE_STUDIES_PATH },
        ]}
      />
      <CaseStudiesIndex studies={studies} />
    </>
  )
}
