import { revalidatePath, revalidateTag } from "next/cache"
import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from "payload"

import { MARKETING_HELP_INDEX_TAG } from "@/lib/seo/isr"

/**
 * ISR revalidation only works inside a Next.js server context (admin publish, etc.).
 * Seed scripts and Payload CLI run outside Next, skip silently there.
 */
function revalidateHelpPaths(slug?: string | null) {
  try {
    revalidateTag(MARKETING_HELP_INDEX_TAG, "max")
    revalidatePath("/help")
    if (slug) {
      revalidatePath(`/help/${slug}`)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes("static generation store missing")) {
      return
    }
    throw error
  }
}

export const revalidateHelpAfterChange: CollectionAfterChangeHook = ({ doc, previousDoc }) => {
  const slug = typeof doc.slug === "string" ? doc.slug : null
  revalidateHelpPaths(slug)
  // Renamed: the old address must stop serving the cached article.
  const oldSlug = previousDoc?.slug
  if (typeof oldSlug === "string" && oldSlug !== slug) revalidateHelpPaths(oldSlug)
}

export const revalidateHelpAfterDelete: CollectionAfterDeleteHook = ({ doc }) => {
  const slug = typeof doc.slug === "string" ? doc.slug : null
  revalidateHelpPaths(slug)
}
