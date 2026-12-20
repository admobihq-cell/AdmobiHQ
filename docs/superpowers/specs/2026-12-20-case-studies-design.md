# Case studies — design

Date: 2026-12-20 · Status: draft for approval

## Intent

A public **Case studies** section on the marketing site (`apps/web`) that brands and agencies read while deciding whether to book. Each story has one job: **prove the ads were seen**, using delivery numbers from Admobi's own records, stated honestly (counted vs estimated).

The marketing team adds and edits stories in Payload CMS exactly like blog posts. No code change per story.

## Goals

- Index at `/case-studies` and one page per story at `/case-studies/[slug]`, both CMS-driven and refreshed on publish (same ISR + revalidate pattern as the blog).
- Every story leads with delivery numbers: **plays (counted)**, **impressions (estimated, with low–high range)**, **hours on screen (counted)**, **zones covered**.
- Each number is labelled *counted* or *estimated*, and every story shows where its numbers came from and when they were checked.
- Named or anonymous clients: brand name and logo are both optional.

## Non-goals

- No live link to campaign records. Numbers are typed into the CMS (decided below). Pulling from proof-of-play data can come later without changing the page design.
- No brand-lift survey fields (recall, purchase intent) until Admobi actually runs a survey.
- No industry filters or pagination for now. Layout B (stacked bands) suits a handful of stories; revisit if there are more than ~8.

## Anti-goals (failure even if it "works")

- Overclaiming: an estimate shown as if it were counted, or a figure with no source.
- An empty, half-finished page that buyers can reach from the nav.
- Anything a writer could break by leaving optional fields blank (missing logo, no quote, no impressions).

## Prior art

- **Active Vision Media** (Kenya), `activevisionmedia.com/case-studies`: stacked full-width stories, with stat tiles visible on the index (plays, screen-minutes, detections, enquiries), a zone table, and heavy "what this does and doesn't prove" notes plus a source line. This is the model for layout and tone.
- **Firefly / T-Mobile Octopus** (US): brand-lift survey headlines (+44% recall etc.) reported by the vendors themselves. Deliberately not followed.
- SOMO, Wrapify and Carvertise publish little performance data.

## Approaches considered

1. **Numbers typed into the CMS** (chosen). The writer copies figures from the client's proof-of-play report into number fields. A required "source / checked on" line shows under the numbers. Simple and entirely inside the existing Payload setup; the risk is human error, kept in check by validation and the visible source line.
2. **Story linked to a campaign; numbers pulled from records.** Numbers can't drift from what the vehicles logged. But it needs a public read path into customer campaign data from the marketing site (security surface) and is roughly 2–3× the work. Deferred.

Layouts: **B, stacked story bands**, was chosen over A (card grid with filters).

## Design

### CMS collection: `case-studies` (`apps/web/collections/CaseStudies.ts`)

Mirrors `BlogPosts.ts`: drafts with `maxPerDoc: 25`, public read only when published, slug from title, and afterChange/afterDelete revalidate hooks.

| Field | Type | Req | Notes |
|---|---|---|---|
| title | text | ✓ | Story headline |
| slug | text, unique | ✓ | `slugFromTitle("title")`, sidebar |
| summary | textarea ≤320 | ✓ | Two-line summary on the band and the meta description fallback |
| brandName | text | | Blank = anonymous story |
| logo | upload → media | | Shown only if set |
| clientDescriptor | text | ✓ | e.g. "Furniture retail" or "A Nairobi bank"; always shown, and stands in for the brand when anonymous |
| industry | select | ✓ | Retail, FMCG, Finance, Telecom, Beauty, Events, Government/NGO, Other |
| coverImage | upload → media | ✓ | Photo of the ad running on a vehicle |
| gallery | array of upload | | Creative stills on the story page |
| flightStart / flightEnd | date | ✓ | End ≥ start |
| format | select | ✓ | `taxi_top` "Taxi-top LED", `delivery_bike` "Delivery bike", `both`, matching the campaign format labels |
| vehicles | number ≥1 | | "40 cars" in the meta line |
| markets | text | ✓ | e.g. "Nairobi, Mombasa" |
| playsCounted | number ≥0 | ✓ | Headline number |
| screenHours | number ≥0 | | Counted |
| impressions | group {low, likely, high} | | All three or none; low ≤ likely ≤ high |
| zones | array {zone: text, plays: number} | | Drives the "Where it played" table and the "zones covered" tile |
| statsSource | text | ✓ | e.g. "Admobi proof-of-play records" |
| statsCheckedOn | date | ✓ | Shown as "Checked 12 Dec 2026" |
| brief | richText | ✓ | "The brief" |
| whatWeRan | richText | ✓ | "What we ran" |
| quote | group {text, name, role} | | Section hidden if text blank; name required if text set |
| howWeMeasured | textarea | ✓ | Default: plain counted-vs-estimated explanation, editable |
| publishedAt | date | ✓ | Sort key, newest first |
| seoTitle / seoDescription | text / textarea | | As blog |

Validation lives in field `validate` functions so the editor sees the error before publishing.

### `/case-studies` (index, layout B)

- Hero: headline (working copy: "Every play, on the record.") plus one line of subcopy.
- Stacked bands, newest first. Each band shows the cover photo (left) and on the right:
  - `[logo] Brand · descriptor · flight length · N cars`
  - title and summary
  - three stat tiles: plays counted; estimated impressions with range, or hours on screen if there's no estimate; zones covered if there are zones, otherwise markets
  - "Read the full story →"
- Bands stack to one column on mobile.
- Bottom: "Plan your campaign" CTA linking to `/start-campaign`.
- Empty state (no published stories): a short "first stories coming soon" line plus the CTA. The page renders but is not linked (see Navigation).

### `/case-studies/[slug]` (story)

In order:
1. `[logo]` and brand · descriptor
2. Title
3. Meta line: flight dates · format · cars · markets
4. Cover image
5. Up to four stat tiles, each with a *counted* or *estimated* badge, and a one-line legend under them
6. Source line: "Source: {statsSource} · checked {date}"
7. Two columns. The main column has: The brief, What we ran (plus gallery), Where it played (zone table, if any), quote (if any), How we measured. The side column has a sticky "Plan a campaign like this" card with "Start a campaign".
8. "More case studies": up to 3 other bands/cards
9. JSON-LD (Article) and breadcrumbs, as the blog does

Rendering reuses the blog's pieces: the lexical renderer, `getMediaImageSrc`/`getMediaAlt`, `ResilientImage` and `Container`.

### Data, caching and SEO

- `lib/payload/case-study-queries.ts` using `unstable_cache` with a `marketing-case-studies` tag, following `blog-queries.ts`.
- `revalidate = 86400` on both routes, plus `revalidate-case-studies.ts` hooks calling `revalidateTag` / `revalidatePath` for `/case-studies`, `/case-studies/[slug]` and the layout (for the nav link).
- Sitemap: a `fetch-case-study-sitemap-paths.js` added to `next-sitemap.config.js`, like the blog.
- Metadata through `lib/seo/site.ts`, following `blogPageMetadata`.

### Navigation

- Header: a "Case studies" link, shown **only when at least one story is published** (a cached count under the same tag), so the empty page is never linked. Placement is left to the builder: a top-level item or under "Products & solutions".
- Footer: the same link, with the same condition.

### Database

Payload runs with `push: false` on schema `cms`, so this needs a migration under `apps/web/migrations/` (generated by `payload migrate:create`). Run it on dev during the build. **The prod migration is run by a human and must happen before the deploy that ships the routes.**

### Docs

- `docs/shared/ARCHITECTURE.md`: add `/case-studies` and `/case-studies/[slug]` to the route list, and the collection to the CMS paragraph.
- A short "Adding a case study" note for the marketing team, covering the fields, where the numbers come from (the client's proof-of-play PDF), and the counted vs estimated rule. Placement: the closest existing marketing/CMS doc, or a new `docs/shared/CASE-STUDIES.md`.

## Left to the builder

- Visual styling within the existing marketing design system (type, spacing, tile style).
- Exact nav placement.
- Hero copy wording.
- Whether "More case studies" uses mini bands or small cards.

## Calls Claude made (check these)

- Industry list and the `format` options above.
- Three tiles on the index band and up to four on the story page, with the fallback rules above.
- Nav link hidden until the first story is published.
- `howWeMeasured` required, with default text, so no story ships without it.
- No filters or pagination at launch.
