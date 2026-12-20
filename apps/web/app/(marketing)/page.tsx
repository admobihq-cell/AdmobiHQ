import { LandingPage } from "@/components/landing/landing-page"
import { JsonLd } from "@/components/seo/json-ld"
import { homepageGraphJsonLd } from "@/lib/seo/schema"
import { pageMetadata } from "@/lib/seo/site"

export const metadata = pageMetadata({
  title: "Taxi-top LED & car advertising in Nairobi | Admobi",
  description:
    "Geotargeted LED taxi-top advertising in Kenyan cities: digital outdoor advertising on cars, booked by area and hour, from one-day bursts to sustained campaigns.",
  path: "/",
})

export default function Page() {
  return (
    <>
      <JsonLd data={homepageGraphJsonLd} />
      <LandingPage />
    </>
  )
}
