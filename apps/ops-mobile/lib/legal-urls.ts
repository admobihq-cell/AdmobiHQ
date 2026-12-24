import { WEB_URL } from "@/lib/env"

/** The published copy of a legal document. */
export function legalWebUrl(slug: string): string {
  return `${WEB_URL.replace(/\/$/, "")}/${slug}`
}
