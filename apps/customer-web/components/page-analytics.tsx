"use client"

import { Analytics } from "@vercel/analytics/next"
import { isPublicLinkPath } from "@workspace/ops-contracts/public-links"

/** Page views, without the secret part of a link: whoever has a booking or invitation URL can use it. Report, feedback and unsubscribe links aren't counted at all. */
export function PageAnalytics() {
  return (
    <Analytics
      beforeSend={(event) =>
        isPublicLinkPath(new URL(event.url, window.location.origin).pathname)
          ? null
          : { ...event, url: event.url.replace(/\/(booking|invitations)\/[^/?#]+/, "/$1/[token]").replace(/\?.*$/, "") }
      }
    />
  )
}
