import { revalidatePath, revalidateTag } from "next/cache"
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from "payload"

import { MARKETING_CASE_STUDIES_TAG } from "@/lib/seo/isr"

function revalidateCaseStudyPaths(slug?: string | null) {
  try {
    revalidateTag(MARKETING_CASE_STUDIES_TAG, "max")
    // The layout too: the header and footer link shows only once a story is published.
    revalidatePath("/", "layout")
    revalidatePath("/case-studies")
    if (slug) {
      revalidatePath(`/case-studies/${slug}`)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes("static generation store missing")) {
      return
    }
    throw error
  }
}

export const revalidateCaseStudiesAfterChange: CollectionAfterChangeHook = ({ doc }) => {
  revalidateCaseStudyPaths(typeof doc.slug === "string" ? doc.slug : null)
}

export const revalidateCaseStudiesAfterDelete: CollectionAfterDeleteHook = ({ doc }) => {
  revalidateCaseStudyPaths(typeof doc.slug === "string" ? doc.slug : null)
}
