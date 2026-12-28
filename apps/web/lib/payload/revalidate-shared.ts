import { revalidatePath, revalidateTag } from "next/cache"

import {
  MARKETING_BLOG_INDEX_TAG,
  MARKETING_CASE_STUDIES_TAG,
  MARKETING_HEADER_POSTS_TAG,
  MARKETING_HELP_INDEX_TAG,
} from "@/lib/seo/isr"

/**
 * For content that appears on many pages at once: images and help categories. Any page may
 * show them, so every marketing page is refreshed. Outside Next (seed scripts) it does nothing.
 */
export function revalidateAllContent(): void {
  try {
    for (const tag of [
      MARKETING_BLOG_INDEX_TAG,
      MARKETING_CASE_STUDIES_TAG,
      MARKETING_HEADER_POSTS_TAG,
      MARKETING_HELP_INDEX_TAG,
    ]) {
      revalidateTag(tag, "max")
    }
    revalidatePath("/", "layout")
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!message.includes("static generation store missing")) throw error
  }
}
