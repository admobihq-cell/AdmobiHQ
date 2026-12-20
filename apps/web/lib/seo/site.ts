import type { Metadata } from "next"

export const SITE_URL = "https://admobihq.com"
export const SITE_NAME = "Admobi"
export const BLOG_PATH = "/blog"
export const CASE_STUDIES_PATH = "/case-studies"
export const DEFAULT_OG_IMAGE_PATH = "/opengraph-image"
/** Absolute URL for og:image and twitter:image crawlers. */
export const DEFAULT_OG_IMAGE = `${SITE_URL}${DEFAULT_OG_IMAGE_PATH}`

export const SITE_ICON_PATH = "/icon"
export const SITE_ICON_URL = `${SITE_URL}${SITE_ICON_PATH}`

/** 512×512 square logo for schema.org Organization.logo (≥112×112 for rich results). */
export const SITE_LOGO_PATH = "/logo"
export const SITE_LOGO_URL = `${SITE_URL}${SITE_LOGO_PATH}`

/** Explicit index/follow for Googlebot (layout + per-page metadata). */
export const INDEXABLE_ROBOTS: Metadata["robots"] = {
  index: true,
  follow: true,
}

const GEO_META = {
  "geo.region": "KE-110",
  "geo.placename": "Nairobi",
} as const

type PageMetadataInput = {
  title: string
  description: string
  path: string
}

/** Absolute URL for blog index or article (`/blog`, `/blog/my-slug`). */
export function blogAbsoluteUrl(slugPath: string): string {
  const indexUrl = `${SITE_URL}${BLOG_PATH}`

  if (
    !slugPath ||
    slugPath === "/" ||
    slugPath === BLOG_PATH ||
    slugPath === `${BLOG_PATH}/`
  ) {
    return indexUrl
  }

  const normalized = slugPath.startsWith("/") ? slugPath : `/${slugPath}`
  if (normalized.startsWith(`${BLOG_PATH}/`)) {
    return `${SITE_URL}${normalized}`
  }

  return `${indexUrl}${normalized}`
}

type BlogPageMetadataInput = {
  title: string
  description: string
  /** Article slug; omit for blog index. */
  slug?: string
}

/** Blog route metadata with canonical on admobihq.com/blog. */
export function blogPageMetadata({
  title,
  description,
  slug,
}: BlogPageMetadataInput): Metadata {
  const path = slug ? `${BLOG_PATH}/${slug}` : BLOG_PATH
  const base = pageMetadata({ title, description, path })

  return {
    ...base,
    openGraph: {
      ...base.openGraph,
      siteName: `${SITE_NAME} Blog`,
      type: slug ? "article" : "website",
    },
  }
}

/** Case studies route metadata: the index, or one story when `slug` is given. */
export function caseStudiesPageMetadata({ title, description, slug }: BlogPageMetadataInput): Metadata {
  const path = slug ? `${CASE_STUDIES_PATH}/${slug}` : CASE_STUDIES_PATH
  const base = pageMetadata({ title, description, path })

  return {
    ...base,
    openGraph: {
      ...base.openGraph,
      siteName: `${SITE_NAME} Case studies`,
      type: slug ? "article" : "website",
    },
  }
}

/** Per-route metadata with canonical URL and Open Graph defaults. */
export function pageMetadata({ title, description, path }: PageMetadataInput): Metadata {
  const canonical = path === "/" ? SITE_URL : `${SITE_URL}${path}`

  return {
    title: { absolute: title },
    description,
    robots: INDEXABLE_ROBOTS,
    alternates: {
      canonical,
    },
    other: GEO_META,
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: SITE_NAME,
      locale: "en_KE",
      type: "website",
      images: [
        {
          url: DEFAULT_OG_IMAGE,
          width: 1200,
          height: 630,
          alt: `${SITE_NAME}: Digital taxi-top OOH in Kenya`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [DEFAULT_OG_IMAGE],
    },
  }
}
