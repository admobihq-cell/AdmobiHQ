import Link from "next/link"

import { ResilientImage } from "@/components/blog/resilient-image"
import { ClientLine, Evidence } from "@/components/case-studies/evidence"
import { getMediaImageSrc } from "@/lib/payload/media-url"
import type { CaseStudyDoc } from "@/lib/payload/types"
import { CASE_STUDIES_PATH } from "@/lib/seo/site"

/** One story on the list page: the photo, then the same evidence sentence the story page leads with. */
export function CaseStudyBand({ study, headingLevel = "h2" }: { study: CaseStudyDoc; headingLevel?: "h2" | "h3" }) {
  const Heading = headingLevel
  const cover = getMediaImageSrc(study.coverImage, "card")
  const href = `${CASE_STUDIES_PATH}/${study.slug}`

  return (
    <article className="grid gap-6 border-t border-border pt-8 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-10 md:pt-10">
      <Link
        href={href}
        tabIndex={-1}
        aria-hidden
        className="relative block aspect-[4/3] overflow-hidden rounded-2xl bg-muted"
      >
        {cover ? (
          <ResilientImage
            src={cover}
            alt=""
            fill
            className="object-cover"
            sizes="(max-width: 768px) 100vw, 40vw"
          />
        ) : null}
      </Link>

      <div className="flex min-w-0 flex-col gap-5">
        <ClientLine study={study} logoClassName="h-7 w-16" />

        <div className="space-y-3">
          <Heading className="text-balance text-2xl font-semibold leading-tight tracking-tight text-foreground sm:text-[1.75rem]">
            <Link
              href={href}
              className="rounded-sm transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {study.title}
            </Link>
          </Heading>
          <p className="max-w-[60ch] leading-relaxed text-muted-foreground">{study.summary}</p>
        </div>

        <Evidence study={study} size="md" />

        <Link
          href={href}
          className="self-start rounded-md text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Read the full story<span className="sr-only">: {study.title}</span>
        </Link>
      </div>
    </article>
  )
}
