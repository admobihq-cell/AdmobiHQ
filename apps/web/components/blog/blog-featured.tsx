import Link from "next/link"

import { ResilientImage } from "@/components/blog/resilient-image"

import { getMediaAlt, getMediaImageSrc } from "@/lib/payload/media-url"
import type { BlogPostListItem } from "@/lib/payload/types"
import { BLOG_TOPIC_LABELS } from "@/lib/payload/types"

type BlogFeaturedProps = {
  post: BlogPostListItem
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("")
}

/** Lead article: large image beside the headline, excerpt and byline. */
export function BlogFeatured({ post }: BlogFeaturedProps) {
  const imageUrl = getMediaImageSrc(post.featuredImage, "hero")
  const published = new Date(post.publishedAt).toLocaleDateString("en-KE", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "short",
    day: "numeric",
  })

  return (
    <Link
      href={`/blog/${post.slug}`}
      className="group grid items-center gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-14"
    >
      <div className="relative aspect-[16/10] overflow-hidden rounded-lg bg-muted">
        {imageUrl ? (
          <ResilientImage
            src={imageUrl}
            alt={getMediaAlt(post.featuredImage)}
            fill
            priority
            className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
            sizes="(max-width: 1024px) 100vw, 680px"
          />
        ) : null}
      </div>

      <div className="flex flex-col items-start gap-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="bg-primary text-primary-foreground rounded-md px-2.5 py-1 font-mono text-[0.65rem] font-medium uppercase tracking-wider">
            Featured
          </span>
          <span className="text-muted-foreground font-mono text-[0.65rem] uppercase tracking-wider">
            {BLOG_TOPIC_LABELS[post.topic]} · {published}
          </span>
        </div>

        <h2 className="text-foreground text-balance text-3xl font-semibold leading-[1.1] tracking-tight transition-colors group-hover:text-primary sm:text-4xl lg:text-[2.5rem]">
          {post.title}
        </h2>

        <p className="text-muted-foreground line-clamp-4 max-w-[52ch] text-base leading-relaxed sm:text-lg">
          {post.excerpt}
        </p>

        <div className="mt-1 flex items-center gap-3">
          <span
            aria-hidden
            className="bg-muted text-foreground flex size-9 items-center justify-center rounded-full text-xs font-semibold"
          >
            {initials(post.authorName)}
          </span>
          <span className="text-sm leading-tight">
            <span className="text-foreground block font-medium">{post.authorName}</span>
            {post.authorRole ? (
              <span className="text-muted-foreground block">{post.authorRole}</span>
            ) : null}
          </span>
        </div>
      </div>
    </Link>
  )
}
