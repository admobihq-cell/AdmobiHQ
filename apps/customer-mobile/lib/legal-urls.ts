import { EXPO_PUBLIC_WEB_URL } from "@/lib/env"

/** The published copy of a legal document. */
export function legalWebUrl(slug: string): string {
  return `${EXPO_PUBLIC_WEB_URL?.replace(/\/$/, "") || "https://admobihq.com"}/${slug}`
}
