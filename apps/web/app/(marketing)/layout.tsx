import type { Metadata } from "next"
import { unstable_noStore as noStore } from "next/cache"
import { Geist, Geist_Mono } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"

import { Clarity } from "@/components/analytics/clarity"
import { GoogleAnalytics } from "@/components/analytics/google-analytics"
import { SiteFooter } from "@/components/landing/site-footer"
import { SiteHeader } from "@/components/landing/site-header"
import { WhatsappFab } from "@/components/landing/whatsapp-fab"
import { JsonLd } from "@/components/seo/json-ld"
import { ThemeProvider } from "@/components/theme-provider"
import { isPayloadConfigured } from "@/lib/payload/help-queries"
import { getCachedRecentBlogPosts } from "@/lib/payload/blog-queries"
import { getCachedHasCaseStudies } from "@/lib/payload/case-study-queries"
import { websiteJsonLd } from "@/lib/seo/schema"
import {
  DEFAULT_OG_IMAGE,
  INDEXABLE_ROBOTS,
  SITE_ICON_PATH,
  SITE_NAME,
  SITE_URL,
} from "@/lib/seo/site"
import "@workspace/ui/globals.css"
import { CookieConsentBanner } from "@workspace/ui/components/cookie-consent-banner"
import { ThemeScript } from "@workspace/ui/components/theme-script"
import { cn } from "@workspace/ui/lib/utils"

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-sans",
  fallback: ["system-ui", "arial"],
})

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  fallback: ["courier new", "monospace"],
})

// Cached header posts + this ISR window keep marketing pages on the CDN.
// CMS publish hooks revalidate on demand (see revalidate-blog.ts).
// Literal required — Next cannot statically analyze imported revalidate values.
export const revalidate = 86400

const HOME_TITLE = "Taxi-top LED & car advertising in Nairobi | Admobi"
const HOME_DESCRIPTION =
  "Geotargeted LED taxi-top advertising in Kenyan cities: digital outdoor advertising on cars, booked by area and hour, from one-day bursts to sustained campaigns."

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  robots: INDEXABLE_ROBOTS,
  title: {
    default: HOME_TITLE,
    template: "%s · Admobi",
  },
  description: HOME_DESCRIPTION,
  icons: {
    icon: SITE_ICON_PATH,
    apple: "/apple-icon",
  },
  alternates: {
    canonical: SITE_URL,
  },
  other: {
    "geo.region": "KE-110",
    "geo.placename": "Nairobi",
  },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    url: SITE_URL,
    siteName: SITE_NAME,
    type: "website",
    locale: "en_KE",
    images: [
      {
        url: DEFAULT_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: "Admobi: Digital taxi-top OOH in Kenya",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
}

// VERCEL_ENV (not NODE_ENV, which Vercel sets to "production" for preview and staging builds
// too) is what marks the real production site, so everything else stays out of its analytics.
const GA_MEASUREMENT_ID =
  process.env.NEXT_PUBLIC_GA_ID ??
  (process.env.VERCEL_ENV === "production" ? "G-01QR9P6WJB" : undefined)

/** Marketing site root layout (Payload admin uses its own root in app/(payload)/layout.tsx). */
export default async function MarketingLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const recentPosts = isPayloadConfigured()
    ? await getCachedRecentBlogPosts(3).catch((error) => {
        console.error("[site-header] Failed to load recent posts:", error)
        noStore()
        return []
      })
    : []
  const showCaseStudies = isPayloadConfigured()
    ? await getCachedHasCaseStudies().catch((error) => {
        console.error("[site-header] Failed to check for case studies:", error)
        noStore()
        return false
      })
    : false

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        "scroll-smooth antialiased",
        fontMono.variable,
        "font-sans",
        geist.variable,
      )}
    >
      <head>
        <ThemeScript />
      </head>
      <body className="bg-background">
        <JsonLd data={websiteJsonLd} />
        <GoogleAnalytics measurementId={GA_MEASUREMENT_ID} />
        {/* Server-side check: VERCEL_ENV isn't inlined into client bundles. */}
        {process.env.VERCEL_ENV === "production" && <Clarity />}
        <ThemeProvider>
          <SiteHeader recentPosts={recentPosts} showCaseStudies={showCaseStudies} />
          <main>{children}</main>
          <SiteFooter showCaseStudies={showCaseStudies} />
          <WhatsappFab />
        </ThemeProvider>
        <Analytics />
        <CookieConsentBanner />
      </body>
    </html>
  )
}
