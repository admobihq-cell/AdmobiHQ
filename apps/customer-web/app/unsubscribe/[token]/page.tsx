import type { Metadata } from "next"

import { PublicUnsubscribe } from "@/components/public-links/unsubscribe"

export const metadata: Metadata = {
  title: "Email settings",
  referrer: "no-referrer",
  robots: { index: false, follow: false, noarchive: true },
}

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PublicUnsubscribe token={(await params).token} />
}
