import { notFound } from "next/navigation"
import type { Metadata } from "next"

import { CaseStudyView } from "@/components/case-studies/case-study-view"
import {
  getCachedCaseStudies,
  getCaseStudyBySlug,
  getCaseStudySlugs,
} from "@/lib/payload/case-study-queries"
import { isPayloadConfigured } from "@/lib/payload/help-queries"
import { getMediaAlt, getMediaUrl } from "@/lib/payload/media-url"
import { caseStudiesPageMetadata } from "@/lib/seo/site"

export const revalidate = 86400

type PageProps = {
  params: Promise<{ slug: string }>
}

export async function generateStaticParams() {
  if (!isPayloadConfigured()) {
    return []
  }

  try {
    const slugs = await getCaseStudySlugs()
    return slugs.map((slug) => ({ slug }))
  } catch {
    return []
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params

  if (!isPayloadConfigured()) {
    return {}
  }

  const study = await getCaseStudyBySlug(slug).catch(() => null)
  if (!study) {
    return {}
  }

  const base = caseStudiesPageMetadata({
    title: study.seoTitle ?? `${study.title} | Admobi case study`,
    description: study.seoDescription ?? study.summary,
    slug,
  })
  const ogImage = getMediaUrl(study.coverImage, "card")

  if (!ogImage) {
    return base
  }

  return {
    ...base,
    openGraph: {
      ...base.openGraph,
      type: "article",
      publishedTime: study.publishedAt,
      modifiedTime: study.updatedAt ?? study.publishedAt,
      images: [{ url: ogImage, width: 1200, height: 630, alt: getMediaAlt(study.coverImage) }],
    },
    twitter: {
      ...base.twitter,
      images: [ogImage],
    },
  }
}

export default async function CaseStudyPage({ params }: PageProps) {
  const { slug } = await params

  if (!isPayloadConfigured()) {
    notFound()
  }

  // An error must throw, not fall through to notFound(): ISR would cache that 404
  // and take a real page offline.
  const study = await getCaseStudyBySlug(slug)
  if (!study) {
    notFound()
  }

  const all = await getCachedCaseStudies().catch(() => [])
  const more = all.filter((item) => item.id !== study.id).slice(0, 3)

  return <CaseStudyView study={study} more={more} />
}
