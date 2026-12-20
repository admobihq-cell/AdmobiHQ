import type { HeadingAnchor } from "@/lib/payload/lexical-headings"
import type { HelpArticle, HelpCategory } from "@/payload-types"

export type HelpCategoryDoc = HelpCategory

export type HelpArticleListItem = {
  id: string
  title: string
  slug: string
  excerpt: string
  featured: boolean
  sortOrder: number
  category: HelpCategoryDoc
  /** h2/h3 anchors in the body, so search and task links can point at a section. */
  sections: HeadingAnchor[]
}

export type HelpArticleDoc = HelpArticle & {
  category: HelpCategoryDoc
}

export type BlogTopic = NonNullable<import("@/payload-types").BlogPost["topic"]>

export const BLOG_TOPIC_LABELS: Record<BlogTopic, string> = {
  ooh: "OOH & media",
  campaigns: "Campaigns",
  product: "Product",
  company: "Company",
  insights: "Insights",
}

export type BlogPostListItem = {
  id: string
  title: string
  slug: string
  excerpt: string
  featured: boolean
  topic: BlogTopic
  publishedAt: string
  authorName: string
  authorRole?: string | null
  /** Populated at depth ≥ 1; list cards render without an image when missing. */
  featuredImage: import("@/payload-types").Media | null
}

export type BlogPostDoc = import("@/payload-types").BlogPost & {
  featuredImage: import("@/payload-types").Media | null
}

export type CaseStudyDoc = Omit<import("@/payload-types").CaseStudy, "logo" | "coverImage" | "gallery"> & {
  logo: import("@/payload-types").Media | null
  coverImage: import("@/payload-types").Media
  gallery: { id?: string | null; image: import("@/payload-types").Media }[]
}
