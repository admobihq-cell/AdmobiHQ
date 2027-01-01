"use client"

import { useMutation } from "@tanstack/react-query"
import { FileDown } from "lucide-react"
import { exportFileName, formatDateTime, formatLabel, type PublicCampaignReportDto } from "@workspace/ops-contracts"
import { FORMAT_LABELS, flightRange, shortTimestamp } from "@workspace/ops-contracts/campaign-flight"
import { publicLinkProblem } from "@workspace/ops-contracts/public-links"
import { percentOrDash } from "@workspace/ops-contracts/report-format"
import { playsText } from "@workspace/ops-contracts/report-sharing-ui"

import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"

import { PublicPage, usePublicLink } from "@/components/public-links/public-page"
import { downloadPublicPdf, statusOf } from "@/lib/public-links-client"

export function PublicReport({ token }: { token: string }) {
  const resource = `campaign-reports/${token}`
  const query = usePublicLink<PublicCampaignReportDto>("report", resource)
  return (
    <PublicPage page="report" query={query}>
      {(report) => <Report report={report} resource={resource} />}
    </PublicPage>
  )
}

function Report({ report: r, resource }: { report: PublicCampaignReportDto; resource: string }) {
  const pdf = useMutation({ mutationFn: () => downloadPublicPdf(`${resource}/pdf`, exportFileName("campaign report", r.campaignName, "pdf")) })
  const problem = pdf.isError ? publicLinkProblem("report", statusOf(pdf.error)) : null
  const facts = [
    ["Dates", flightRange(r.startsOn, r.endsOn)],
    ["Runs on", (FORMAT_LABELS as Record<string, string>)[r.format] ?? formatLabel(r.format)],
    ...(r.market ? [["Area", r.market]] : []),
    ["Plays booked", playsText(r.playsBooked)],
    ["Plays delivered", r.playsDelivered === null ? "Not measured yet" : playsText(r.playsDelivered)],
    ...(r.deliveryRate === null ? [] : [["Delivered out of booked", percentOrDash(r.deliveryRate)]]),
  ]
  return (
    <div className="grid gap-6">
      <div className="grid gap-1.5">
        <p className="text-sm text-muted-foreground">Campaign report</p>
        <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">{r.campaignName}</h1>
        <p className="text-muted-foreground wrap-anywhere">{r.orgName}</p>
      </div>
      <Card className="py-0 shadow-none">
        <CardContent className="px-4">
          <dl className="divide-y">
            {facts.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-6 py-3 text-sm">
                <dt className="shrink-0 text-muted-foreground">{label}</dt>
                <dd className="text-right font-medium tabular-nums wrap-anywhere">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      {r.artwork.length > 0 ? (
        <section className="grid gap-2">
          <h2 className="text-base font-semibold">Artwork</h2>
          <ul className="grid gap-1.5 text-sm">
            {r.artwork.map((a, i) => (
              <li key={i} className="wrap-anywhere">
                {a.name} <span className="text-muted-foreground">({formatLabel(a.resourceType)})</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="grid gap-3">
        <Button className="h-11 justify-self-start" loading={pdf.isPending} loadingText="Getting the PDF…" onClick={() => pdf.mutate()}>
          <FileDown aria-hidden />
          Download as PDF
        </Button>
        <p role="alert" className="text-sm text-destructive empty:hidden">
          {problem ? `${problem.title}. ${problem.body}` : null}
        </p>
        <p className="text-sm text-muted-foreground">
          These numbers are from {formatDateTime(r.asOf)}. This link works until {shortTimestamp(r.expiresAt)}.
        </p>
      </div>
    </div>
  )
}
