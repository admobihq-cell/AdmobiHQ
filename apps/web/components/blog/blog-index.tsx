import { BlogCard } from "@/components/blog/blog-card"
import { BlogFeatured } from "@/components/blog/blog-featured"
import { Container } from "@/components/landing/container"
import type { BlogPostListItem } from "@/lib/payload/types"

type BlogIndexProps = {
  posts: BlogPostListItem[]
}

export function BlogIndex({ posts }: BlogIndexProps) {
  // One lead article; any other featured posts fall through to the grid.
  const featured = posts.find((post) => post.featured) ?? null
  const rest = posts.filter((post) => post.id !== featured?.id)

  return (
    <div className="border-b border-border pb-14 sm:pb-20">
      <section className="border-border border-b bg-foreground py-14 text-background sm:py-20">
        <Container>
          <div className="max-w-2xl space-y-4">
            <p className="text-background/65 text-[0.7rem] font-medium uppercase tracking-[0.2em] sm:text-xs">
              Blog
            </p>
            <h1 className="text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-[2.75rem]">
              Outdoor advertising stories from Kenya&apos;s moving media network
            </h1>
            <p className="text-background/82 max-w-[58ch] text-lg leading-relaxed">
              Campaign playbooks, OOH insights, and product updates from the Admobi team, with
              photography from the streets we serve.
            </p>
          </div>
        </Container>
      </section>

      {featured ? (
        <section className="border-border border-b py-12 sm:py-16">
          <Container>
            <BlogFeatured post={featured} />
          </Container>
        </section>
      ) : null}

      {rest.length > 0 ? (
        <section className="py-14 sm:py-20">
          <Container>
            <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-[2rem]">
              {featured ? "All articles" : "Articles"}
            </h2>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {rest.map((post) => (
                <BlogCard key={post.id} post={post} />
              ))}
            </div>
          </Container>
        </section>
      ) : null}

      {posts.length === 0 ? (
        <section className="py-14 sm:py-20">
          <Container>
            <p className="text-muted-foreground max-w-xl text-base leading-relaxed">
              Nothing to show here right now. Check back soon.
            </p>
          </Container>
        </section>
      ) : null}
    </div>
  )
}
