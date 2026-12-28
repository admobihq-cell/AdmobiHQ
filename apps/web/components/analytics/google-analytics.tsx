"use client"

import Script from "next/script"
import { useEffect, useState } from "react"

import { hasFullConsent } from "@workspace/ui/lib/cookie-consent"

/** `measurementId` is worked out by the server layout: VERCEL_ENV doesn't exist in the browser. */
export function GoogleAnalytics({ measurementId }: { measurementId: string | undefined }) {
  // Consent lives in localStorage, so this can't be decided on the server —
  // start closed and only open once the client confirms "Accept all" was
  // chosen (mirrors CookieConsentBanner's own mount-time check).
  const [consented, setConsented] = useState(false)

  useEffect(() => {
    setConsented(hasFullConsent())
  }, [])

  if (!measurementId || !consented) return null

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`}
        strategy="afterInteractive"
      />
      <Script id="google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${measurementId}');
        `}
      </Script>
    </>
  )
}
