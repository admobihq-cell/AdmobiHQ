import type { Metadata } from "next"

import { PublicFeedback } from "@/components/public-links/feedback"

export const metadata: Metadata = {
  title: "Your feedback",
  referrer: "no-referrer",
  robots: { index: false, follow: false, noarchive: true },
}

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PublicFeedback token={(await params).token} />
}
