import Link from "next/link"

import { ResilientImage } from "@/components/blog/resilient-image"
import { StatTile } from "@/components/case-studies/stat-tile"
import { bandTiles, clientLine, flightWeeksLabel } from "@/lib/case-studies/display"
import { getMediaAlt, getMediaImageSrc } from "@/lib/payload/media-url"
import type { CaseStudyDoc } from "@/lib/payload/types"
import { CASE_STUDIES_PATH } from "@/lib/seo/site"

/** One story on the list page: photo on the left, the proof numbers visible without a click. */
export function CaseStudyBand({ study, headingLevel = "h2" }: { study: CaseStudyDoc; headingLevel?: "h2" | "h3" }) {
  const Heading = headingLevel
  const cover = getMediaImageSrc(study.coverImage, "card")
  const logo = study.logo ? getMediaImageSrc(study.logo, "thumbnail") : null
  const meta = [
    clientLine(study.brandName, study.clientDescriptor),
    flightWeeksLabel(study.flightStart, study.flightEnd),
    study.vehicles ? `${study.vehicles.toLocaleString("en-KE")} cars` : null,
  ].filter(Boolean)

  return (
    <article className="grid gap-6 rounded-xl border border-border bg-card p-4 sm:p-6 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-8">
      <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-muted">
        {cover ? (
          <ResilientImage
            src={cover}
            alt={getMediaAlt(study.coverImage)}
            fill
            className="object-cover"
            sizes="(max-width: 768px) 100vw, 40vw"
          />
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {logo ? (
            <span className="relative h-8 w-16 shrink-0">
              <ResilientImage src={logo} alt={getMediaAlt(study.logo)} fill className="object-contain object-left" sizes="64px" />
            </span>
          ) : null}
          <p className="min-w-0 text-sm text-muted-foreground">{meta.join(" · ")}</p>
        </div>

        <div className="space-y-2">
          <Heading className="text-balance text-2xl font-semibold tracking-tight text-foreground">{study.title}</Heading>
          <p className="max-w-[60ch] leading-relaxed text-muted-foreground">{study.summary}</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
          {bandTiles(study).map((tile) => (
            <StatTile key={tile.label} tile={tile} />
          ))}
        </div>

        <Link
          href={`${CASE_STUDIES_PATH}/${study.slug}`}
          className="mt-auto self-start rounded-md text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Read the full story <span aria-hidden>→</span>
          <span className="sr-only">: {study.title}</span>
        </Link>
      </div>
    </article>
  )
}
