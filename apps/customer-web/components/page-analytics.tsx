"use client"

import { Analytics } from "@vercel/analytics/next"

/** Page views, without the secret part of a link: whoever has a booking or invitation URL can use it. */
export function PageAnalytics() {
  return (
    <Analytics
      beforeSend={(event) => ({ ...event, url: event.url.replace(/\/(booking|invitations)\/[^/?#]+/, "/$1/[token]").replace(/\?.*$/, "") })}
    />
  )
}
