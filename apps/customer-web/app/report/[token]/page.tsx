import type { Metadata } from "next"

import { PublicReport } from "@/components/public-links/report"

export const metadata: Metadata = {
  title: "Campaign report",
  referrer: "no-referrer",
  robots: { index: false, follow: false, noarchive: true },
}

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <PublicReport token={(await params).token} />
}
