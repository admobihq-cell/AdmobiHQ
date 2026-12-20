import Link from "next/link"

import { ResilientImage } from "@/components/blog/resilient-image"
import { CaseStudyBand } from "@/components/case-studies/case-study-band"
import { StatTile } from "@/components/case-studies/stat-tile"
import { LexicalRenderer } from "@/components/help/lexical-renderer"
import { Container } from "@/components/landing/container"
import { JsonLd } from "@/components/seo/json-ld"
import { FORMAT_LABELS, clientLine, formatCheckedOn, storyTiles } from "@/lib/case-studies/display"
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

/** "4 Nov – 24 Nov 2026" */
function flightRange(start: string, end: string): string {
  return `${nairobiDate(start, { day: "numeric", month: "short" })} – ${nairobiDate(end, { day: "numeric", month: "short", year: "numeric" })}`
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h2>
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
  const meta = [
    flightRange(study.flightStart, study.flightEnd),
    FORMAT_LABELS[study.format],
    study.vehicles ? `${study.vehicles.toLocaleString("en-KE")} cars` : null,
    study.markets,
  ].filter(Boolean)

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
        <section className="border-b border-border py-12 sm:py-16">
          <Container>
            <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
              <Link href={CASE_STUDIES_PATH} className="transition-colors hover:text-foreground">
                Case studies
              </Link>
            </nav>
            <div className="mt-6 flex min-w-0 items-center gap-3">
              {logo ? (
                <span className="relative h-10 w-20 shrink-0">
                  <ResilientImage src={logo} alt={getMediaAlt(study.logo)} fill className="object-contain object-left" sizes="80px" />
                </span>
              ) : null}
              <p className="min-w-0 text-sm text-muted-foreground">{clientLine(study.brandName, study.clientDescriptor)}</p>
            </div>
            <h1 className="mt-3 max-w-3xl text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-[2.5rem]">
              {study.title}
            </h1>
            <p className="mt-4 text-sm text-muted-foreground">{meta.join(" · ")}</p>
          </Container>
        </section>

        {heroUrl ? (
          <Container className="py-8 sm:py-10">
            <div className="relative aspect-[16/9] max-h-[32rem] w-full overflow-hidden rounded-lg bg-muted">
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

        <Container className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {storyTiles(study).map((tile) => (
              <StatTile key={tile.label} tile={tile} size="lg" />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Counted = from the vehicles&apos; play records. Estimated = modelled from traffic data, shown as a range.
          </p>
          <p className="text-xs text-muted-foreground">
            Source: {study.statsSource} · checked {formatCheckedOn(study.statsCheckedOn)}
          </p>
        </Container>

        <Container className="pt-12 sm:pt-16">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-16">
            <article className="min-w-0 max-w-2xl space-y-12">
              <Section title="The brief">
                <LexicalRenderer data={study.brief} />
              </Section>

              <Section title="What we ran">
                <LexicalRenderer data={study.whatWeRan} />
                {study.gallery.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3">
                    {study.gallery.map(({ id, image }) => {
                      const src = getMediaImageSrc(image, "card")
                      return src ? (
                        <div key={id ?? src} className="relative aspect-[4/3] overflow-hidden rounded-lg bg-muted">
                          <ResilientImage src={src} alt={getMediaAlt(image)} fill className="object-cover" sizes="(max-width: 768px) 50vw, 336px" />
                        </div>
                      ) : null
                    })}
                  </div>
                ) : null}
              </Section>

              {zones.length > 0 ? (
                <Section title="Where it played">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-muted-foreground">
                        <th scope="col" className="py-2 font-medium">Zone</th>
                        <th scope="col" className="py-2 text-right font-medium">Plays</th>
                      </tr>
                    </thead>
                    <tbody>
                      {zones.map((row) => (
                        <tr key={row.id ?? row.zone} className="border-b border-border">
                          <td className="py-2 pr-4 text-foreground">{row.zone}</td>
                          <td className="py-2 text-right text-foreground tabular-nums">{row.plays.toLocaleString("en-KE")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Section>
              ) : null}

              {quote ? (
                <figure className="border-l-2 border-primary pl-5">
                  <blockquote className="text-lg leading-relaxed text-foreground">“{quote.text}”</blockquote>
                  <figcaption className="mt-3 text-sm text-muted-foreground">
                    {quote.name}
                    {quote.role ? `, ${quote.role}` : ""}
                  </figcaption>
                </figure>
              ) : null}

              <Section title="How we measured">
                <p className="leading-relaxed text-muted-foreground">{study.howWeMeasured}</p>
              </Section>
            </article>

            <aside>
              <div className="space-y-3 rounded-xl border border-border bg-card p-6 lg:sticky lg:top-28">
                <h2 className="text-lg font-semibold tracking-tight text-foreground">Plan a campaign like this</h2>
                <p className="text-sm text-muted-foreground">See pricing for your city and dates.</p>
                <Button asChild className="w-full">
                  <Link href="/start-campaign">Start a campaign</Link>
                </Button>
              </div>
            </aside>
          </div>
        </Container>

        {more.length > 0 ? (
          <section className="mt-14 border-t border-border pt-14 sm:mt-20 sm:pt-20">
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
