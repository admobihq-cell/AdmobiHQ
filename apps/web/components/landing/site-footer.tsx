import Link from "next/link"

import { LastUpdated } from "@/components/seo/last-updated"

import { BLOG_PATH, CASE_STUDIES_PATH } from "@/lib/seo/site"

import { Container } from "./container"
import { FooterVideo } from "./footer-video"
import { Logo } from "./logo"
import { SocialLinks } from "./social-links"

const footerLinkClass =
  "inline-block rounded-md py-1 text-foreground/85 text-[0.9375rem] font-medium underline-offset-[3px] transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

const columns = [
  {
    id: "product",
    heading: "Product",
    links: [
      { href: "/products-solutions", label: "Products & solutions" },
      { href: "/pricing", label: "Pricing" },
      { href: "/#product", label: "Capabilities" },
      { href: "/media-kit", label: "Media kit" },
    ],
  },
  {
    id: "resources",
    heading: "Resources",
    links: [
      { href: BLOG_PATH, label: "Blog" },
      { href: "/help", label: "Help center" },
      { href: "/#faq", label: "FAQ" },
    ],
  },
  {
    id: "customers",
    heading: "For advertisers",
    links: [
      { href: "/start-campaign", label: "Start a campaign" },
      { href: "/#who", label: "Who buys OOH here" },
      { href: "/#process", label: "How bookings work" },
      { href: "/#faq", label: "FAQ" },
    ],
  },
  {
    id: "fleets",
    heading: "Fleets & drivers",
    links: [
      { href: "/partner-fleet", label: "Partner your fleet" },
      { href: "/drivers", label: "Driver sign-up" },
      { href: "/#markets", label: "Kenya rollout" },
    ],
  },
  {
    id: "legal",
    heading: "Legal",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
    ],
  },
] as const

function FooterHeading({ children }: { children: string }) {
  return (
    <p className="text-foreground font-mono text-xs font-semibold uppercase tracking-[0.17em]">
      {children}
    </p>
  )
}

export function SiteFooter({ showCaseStudies = false }: { showCaseStudies?: boolean }) {
  const year = new Date().getFullYear()
  // Case studies leads Resources, but only once a story is published.
  const visibleColumns = showCaseStudies
    ? columns.map((column) =>
        column.id === "resources"
          ? { ...column, links: [{ href: CASE_STUDIES_PATH, label: "Case studies" }, ...column.links] }
          : column,
      )
    : columns

  return (
    // Page-coloured band: insets the footer on three sides, and -mt-px paints over the last
    // section's border-b so that hairline doesn't run into the rounded corners.
    <div className="bg-background relative -mt-px p-2 sm:p-4">
      {/* Always the dark palette: a light scrim over the video washed it out, a dark one keeps
          its colour and holds the text. text-foreground re-resolves the inherited ink. Rounded
          to match the pill header; isolate keeps Safari clipping the video to the corners. */}
      <footer className="dark text-foreground relative isolate overflow-hidden rounded-[1.75rem] sm:rounded-[2.5rem]">
        <FooterVideo />
        {/* Scrim keeps footer text readable over the video. */}
        <div aria-hidden className="bg-background/50 absolute inset-0 -z-10" />
        <Container className="py-12 sm:py-16 lg:py-20">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,3fr)] lg:gap-16 xl:gap-20">
            <div className="space-y-5">
              <Link
                href="/"
                className="inline-flex max-w-fit rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Logo />
              </Link>
              <p className="text-foreground/90 max-w-[42ch] text-base leading-relaxed">
                Geo-led taxi-top screens for brands running motion in Kenyan cities.
              </p>
              <p className="text-foreground/80 text-sm leading-relaxed">
                Nairobi-first network. Scheduling, creative QA, and proof-of-play that respect how streets actually move.
              </p>
              <SocialLinks />
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:gap-x-8 sm:gap-y-10 md:grid-cols-3 md:gap-8 xl:grid-cols-5">
              {visibleColumns.map(({ id, heading, links }) => (
                <nav key={id} aria-label={heading} className="min-w-0 space-y-4">
                  <FooterHeading>{heading}</FooterHeading>
                  <ul className="flex flex-col gap-2">
                    {links.map(({ href, label }) => (
                      <li key={`${href}-${label}`}>
                        <Link href={href} className={footerLinkClass}>
                          {label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              ))}
            </div>
          </div>

          <div className="border-border text-foreground/80 mt-12 flex flex-col gap-4 border-t pt-8 text-sm sm:mt-16 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:pt-10">
            <div className="space-y-1">
              <p className="text-foreground text-sm tabular-nums">
                © {year} Admobi
                <span className="text-foreground/60 font-normal">&nbsp;&middot;&nbsp;</span>
                <span>Kenya</span>
              </p>
              <p className="max-w-xl leading-relaxed">
                English first · Copy and policies update as programmes expand.
              </p>
              <LastUpdated className="mt-2" />
            </div>
            <p className="hidden font-mono text-xs leading-relaxed uppercase tracking-[0.12em] sm:block sm:shrink-0 sm:text-end">
              Press D for theme
            </p>
          </div>
        </Container>
      </footer>
    </div>
  )
}
