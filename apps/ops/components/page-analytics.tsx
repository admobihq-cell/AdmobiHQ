"use client"

import { Analytics } from "@vercel/analytics/next"

/** A list's address can hold a name, email or phone number that was searched for, so only the page is sent. */
export function PageAnalytics() {
  return <Analytics beforeSend={(event) => ({ ...event, url: event.url.replace(/[?#].*$/, "") })} />
}
