import { unstable_cache } from "next/cache"

import type { CaseStudy } from "@/payload-types"

import { getPayloadClient } from "@/lib/payload/get-payload"
import { isMediaPopulated } from "@/lib/payload/media-url"
import { PUBLIC_FIND, PUBLISHED_WHERE } from "@/lib/payload/public-find"
import type { CaseStudyDoc } from "@/lib/payload/types"
import { MARKETING_CASE_STUDIES_TAG, MARKETING_REVALIDATE_SECONDS } from "@/lib/seo/isr"

/** Normalises populated uploads; a story whose cover image didn't populate is dropped. */
function toDoc(study: CaseStudy): CaseStudyDoc | null {
  if (!study.slug?.trim() || !study.title?.trim() || !isMediaPopulated(study.coverImage)) {
    return null
  }

  return {
    ...study,
    logo: isMediaPopulated(study.logo) ? study.logo : null,
    coverImage: study.coverImage,
    gallery: (study.gallery ?? []).flatMap((item) =>
      isMediaPopulated(item.image) ? [{ id: item.id, image: item.image }] : [],
    ),
  }
}

const isDoc = (doc: CaseStudyDoc | null): doc is CaseStudyDoc => doc !== null

export async function getCaseStudies(): Promise<CaseStudyDoc[]> {
  const payload = await getPayloadClient()

  const result = await payload.find({
    collection: "case-studies",
    depth: 1,
    sort: "-publishedAt",
    limit: 100,
    pagination: false,
    where: PUBLISHED_WHERE,
    ...PUBLIC_FIND,
  })

  return result.docs.map(toDoc).filter(isDoc)
}

export function getCachedCaseStudies(): Promise<CaseStudyDoc[]> {
  return unstable_cache(getCaseStudies, ["marketing-case-studies"], {
    revalidate: MARKETING_REVALIDATE_SECONDS,
    tags: [MARKETING_CASE_STUDIES_TAG],
  })()
}

export async function getCaseStudyBySlug(slug: string): Promise<CaseStudyDoc | null> {
  const payload = await getPayloadClient()

  const result = await payload.find({
    collection: "case-studies",
    depth: 2,
    limit: 1,
    where: {
      and: [{ slug: { equals: slug } }, PUBLISHED_WHERE],
    },
    ...PUBLIC_FIND,
  })

  const study = result.docs[0]
  return study ? toDoc(study) : null
}

export async function getCaseStudySlugs(): Promise<string[]> {
  const payload = await getPayloadClient()

  const result = await payload.find({
    collection: "case-studies",
    depth: 0,
    limit: 500,
    pagination: false,
    where: PUBLISHED_WHERE,
    ...PUBLIC_FIND,
    select: { slug: true },
  })

  return result.docs.map((doc) => doc.slug).filter(Boolean)
}

/** Whether to link the section from the header and footer: never link an empty page. */
export function getCachedHasCaseStudies(): Promise<boolean> {
  return unstable_cache(
    async () => {
      const payload = await getPayloadClient()
      const { totalDocs } = await payload.count({
        collection: "case-studies",
        where: PUBLISHED_WHERE,
        ...PUBLIC_FIND,
      })
      return totalDocs > 0
    },
    ["marketing-has-case-studies"],
    { revalidate: MARKETING_REVALIDATE_SECONDS, tags: [MARKETING_CASE_STUDIES_TAG] },
  )()
}
