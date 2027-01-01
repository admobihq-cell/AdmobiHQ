import { NextResponse } from "next/server"

import { openSharedReport, PUBLIC_REPORT_HEADERS, toPublicReport } from "@/lib/reports/share-links"

type Params = { params: Promise<{ token: string }> }

/** One campaign's report, for whoever holds the link. Never money, people or other campaigns. */
export async function GET(req: Request, { params }: Params) {
  const opened = await openSharedReport(req, (await params).token, { pdf: false })
  if (opened.error) return opened.error
  return NextResponse.json(toPublicReport(opened), { headers: PUBLIC_REPORT_HEADERS })
}
