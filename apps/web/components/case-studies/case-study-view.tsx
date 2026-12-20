import Link from "next/link"

import { ResilientImage } from "@/components/blog/resilient-image"
import { CaseStudyBand } from "@/components/case-studies/case-study-band"
import { RouteLine } from "@/components/case-studies/route-line"
import { LexicalRenderer } from "@/components/help/lexical-renderer"
import { Container } from "@/components/landing/container"
import { JsonLd } from "@/components/seo/json-ld"
import {
  FORMAT_LABELS,
  compactCount,
  flightDays,
  formatCheckedOn,
  hasImpressions,
} from "@/lib/case-studies/display"
import { getMediaAlt, getMediaImageSrc, getMediaUrl } from "@/lib/payload/media-url"
import type { CaseStudyDoc } from "@/lib/payload/types"
import { CASE_STUDIES_PATH, SITE_NAME, SITE_URL } from "@/lib/seo/site"
import { Button } from "@workspace/ui/components/button"

// Google recommends Article.headline stay under ~110 characters.
const HEADLINE_MAX_LENGTH = 110

function truncateHeadline(title: string): string {
  return title.length <= HEADLINE_MAX_LENGTH ? title : `${title.slice(0, HEADLINE_MAX_LENGTH - 1).trimEnd()}…`
}

const nairobiDate = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleDateString("en-GB", { ...opts, timeZone: "Africa/Nairobi" })

/** "4 Nov to 24 Nov 2026", or one date for a one-day flight. */
function flightRange(start: string, end: string): string {
  const last = nairobiDate(end, { day: "numeric", month: "short", year: "numeric" })
  return flightDays(start, end) === 1 ? last : `${nairobiDate(start, { day: "numeric", month: "short" })} to ${last}`
}

const VEHICLE_NOUN = { taxi_top: "cars", delivery_bike: "bikes", both: "vehicles" } as const
const VEHICLE_LABEL = { taxi_top: "Cars", delivery_bike: "Bikes", both: "Vehicles" } as const
const count = (n: number) => n.toLocaleString("en-KE")

/** The page's claim, said once as a sentence: what was counted, on what, for how long, where. */
function EvidenceStatement({ study }: { study: CaseStudyDoc }) {
  const days = flightDays(study.flightStart, study.flightEnd)
  const noun = VEHICLE_NOUN[study.format]

  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-balance text-2xl font-medium leading-snug tracking-tight text-foreground sm:text-[2rem] sm:leading-[1.2]">
        <span className="font-semibold tabular-nums text-primary">{count(study.playsCounted)} plays</span> counted
        {study.vehicles ? ` on ${count(study.vehicles)} ${noun}` : ""} over {days} {days === 1 ? "day" : "days"} in{" "}
        {study.markets}.
        {study.screenHours ? (
          <> That&apos;s {count(study.screenHours)} hours on screen.</>
        ) : null}
      </p>
      {hasImpressions(study.impressions) ? (
        <p className="max-w-2xl text-lg leading-relaxed text-muted-foreground">
          Traffic data puts the audience at{" "}
          <span className="text-foreground underline decoration-muted-foreground/60 decoration-dashed underline-offset-4">
            about {compactCount(study.impressions.likely)} impressions
          </span>
          , somewhere between {compactCount(study.impressions.low)} and {compactCount(study.impressions.high)}. That
          figure is modelled, not counted.
        </p>
      ) : null}
    </div>
  )
}

function Ledger({ study }: { study: CaseStudyDoc }) {
  const rows: [string, React.ReactNode][] = [
    ["Flight", flightRange(study.flightStart, study.flightEnd)],
    ["Format", FORMAT_LABELS[study.format]],
    ...(study.vehicles ? ([[VEHICLE_LABEL[study.format], count(study.vehicles)]] as [string, React.ReactNode][]) : []),
    ["Markets", study.markets],
    ["Plays, counted", count(study.playsCounted)],
    ...(study.screenHours ? ([["Hours on screen, counted", count(study.screenHours)]] as [string, React.ReactNode][]) : []),
    ...(hasImpressions(study.impressions)
      ? ([
          [
            "Impressions, estimated",
            <>
              {count(study.impressions.likely)}
              <span className="block text-xs text-muted-foreground">
                {count(study.impressions.low)} to {count(study.impressions.high)}
              </span>
            </>,
          ],
        ] as [string, React.ReactNode][])
      : []),
  ]

  return (
    <div className="rounded-xl border border-border bg-card lg:sticky lg:top-28">
      <dl className="divide-y divide-border px-5">
        {rows.map(([term, detail]) => (
          <div key={term} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-3">
            <dt className="text-sm text-muted-foreground">{term}</dt>
            <dd className="text-right text-sm font-medium tabular-nums text-foreground">{detail}</dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-border px-5 py-3 text-xs leading-relaxed text-muted-foreground">
        Source: {study.statsSource}, checked {formatCheckedOn(study.statsCheckedOn)}.
      </p>
      <div className="space-y-3 border-t border-border p-5">
        <h2 className="text-base font-semibold tracking-tight text-foreground">Plan a campaign like this</h2>
        <p className="text-sm text-muted-foreground">See pricing for your city and dates.</p>
        <Button asChild className="w-full">
          <Link href="/start-campaign">Start a campaign</Link>
        </Button>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold tracking-tight text-foreground">{title}</h2>
      {children}
    </section>
  )
}

export function CaseStudyView({ study, more }: { study: CaseStudyDoc; more: CaseStudyDoc[] }) {
  const canonical = `${SITE_URL}${CASE_STUDIES_PATH}/${study.slug}`
  const heroUrl = getMediaImageSrc(study.coverImage, "hero")
  const heroAbsoluteUrl = getMediaUrl(study.coverImage, "hero")
  const logo = study.logo ? getMediaImageSrc(study.logo, "thumbnail") : null
  const zones = study.zones ?? []
  const quote = study.quote?.text?.trim() ? study.quote : null
  const brand = study.brandName?.trim()

  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: truncateHeadline(study.title),
    description: study.summary,
    datePublished: study.publishedAt,
    dateModified: study.updatedAt ?? study.publishedAt,
    image: heroAbsoluteUrl ? [heroAbsoluteUrl] : undefined,
    publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    mainEntityOfPage: canonical,
  }
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "Case studies", item: `${SITE_URL}${CASE_STUDIES_PATH}` },
      { "@type": "ListItem", position: 3, name: study.title, item: canonical },
    ],
  }

  return (
    <>
      <JsonLd data={articleJsonLd} />
      <JsonLd data={breadcrumbJsonLd} />
      <div className="border-b border-border pb-14 sm:pb-20">
        <Container className="pt-10 sm:pt-14">
          <nav aria-label="Breadcrumb" className="text-sm">
            <Link
              href={CASE_STUDIES_PATH}
              className="rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Case studies
            </Link>
          </nav>

          <div className="mt-8 flex min-w-0 items-center gap-3">
            {logo ? (
              <span className="relative h-9 w-20 shrink-0">
                <ResilientImage src={logo} alt={getMediaAlt(study.logo)} fill className="object-contain object-left" sizes="80px" />
              </span>
            ) : null}
            <p className="min-w-0 text-sm">
              {brand ? <span className="font-medium text-foreground">{brand} </span> : null}
              <span className="text-muted-foreground">{brand ? `(${study.clientDescriptor})` : study.clientDescriptor}</span>
            </p>
          </div>

          <h1 className="mt-4 max-w-3xl text-balance text-3xl font-semibold leading-[1.1] tracking-tight text-foreground sm:text-[2.75rem]">
            {study.title}
          </h1>

          <div className="mt-8 border-t border-border pt-8">
            <EvidenceStatement study={study} />
          </div>
        </Container>

        {heroUrl ? (
          <Container className="pt-10 sm:pt-12">
            <div className="relative aspect-[16/9] max-h-[34rem] w-full overflow-hidden rounded-2xl bg-muted">
              <ResilientImage
                src={heroUrl}
                alt={getMediaAlt(study.coverImage)}
                fill
                priority
                className="object-cover"
                sizes="(max-width: 1280px) 100vw, 1152px"
              />
            </div>
          </Container>
        ) : null}

        {zones.length > 0 ? (
          <Container className="pt-14 sm:pt-20">
            <section aria-labelledby="where-it-played" className="space-y-8">
              <div className="space-y-2">
                <h2 id="where-it-played" className="text-2xl font-semibold tracking-tight text-foreground">
                  Where it played
                </h2>
                <p className="text-muted-foreground">Each stretch is that zone&apos;s share of the counted plays.</p>
              </div>
              <RouteLine zones={zones} />
            </section>
          </Container>
        ) : null}

        <Container className="pt-14 sm:pt-20">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-16">
            <article className="min-w-0 max-w-[65ch] space-y-12">
              <Section title="The brief">
                <LexicalRenderer data={study.brief} />
              </Section>

              <Section title="What we ran">
                <LexicalRenderer data={study.whatWeRan} />
                {study.gallery.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    {study.gallery.map(({ id, image }) => {
                      const src = getMediaImageSrc(image, "card")
                      return src ? (
                        <div key={id ?? src} className="relative aspect-[4/3] overflow-hidden rounded-lg bg-muted">
                          <ResilientImage src={src} alt={getMediaAlt(image)} fill className="object-cover" sizes="(max-width: 768px) 50vw, 320px" />
                        </div>
                      ) : null
                    })}
                  </div>
                ) : null}
              </Section>

              {quote ? (
                <figure className="space-y-4">
                  <blockquote className="text-balance text-2xl font-medium leading-snug tracking-tight text-foreground">
                    “{quote.text}”
                  </blockquote>
                  <figcaption className="text-sm text-muted-foreground">
                    <span className="text-foreground">{quote.name}</span>
                    {quote.role ? `, ${quote.role}` : ""}
                  </figcaption>
                </figure>
              ) : null}

              <Section title="How we measured">
                <p className="leading-relaxed text-muted-foreground">{study.howWeMeasured}</p>
              </Section>
            </article>

            <aside aria-label="Campaign facts">
              <Ledger study={study} />
            </aside>
          </div>
        </Container>

        {more.length > 0 ? (
          <section className="mt-16 border-t border-border pt-14 sm:mt-24 sm:pt-20">
            <Container className="space-y-8">
              <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-[2rem]">More case studies</h2>
              <div className="space-y-6">
                {more.map((item) => (
                  <CaseStudyBand key={item.id} study={item} headingLevel="h3" />
                ))}
              </div>
            </Container>
          </section>
        ) : null}
      </div>
    </>
  )
}
