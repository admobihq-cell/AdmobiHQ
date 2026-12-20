# Case Studies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a CMS-edited Case studies section (`/case-studies` and `/case-studies/[slug]`) to the marketing site. It proves the ads were seen, using delivery numbers typed into Payload.

**Architecture:** A new Payload collection `case-studies` mirrors `BlogPosts`: drafts, published-only public read, revalidate hooks. Pure helpers in `lib/case-studies/` decide which stat tiles show and validate the numbers. Cached queries feed two ISR routes. The header and footer link appears only once a story is published.

**Tech Stack:** Next.js 16 App Router (ISR), Payload CMS 3.96 (Postgres schema `cms`, `push: false`), Vitest, Tailwind, `@workspace/ui`.

**Spec:** `docs/superpowers/specs/2026-12-20-case-studies-design.md`

## Global Constraints

- All work is in `apps/web` except docs. Run commands from `C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/web` with an uppercase drive letter, or Vitest fails on every file.
- Payload never auto-pushes. Schema changes ship as a migration in `apps/web/migrations/`, registered in `migrations/index.ts`.
- Route segment `export const revalidate = 86400` must be a numeric literal.
- Public queries always use `PUBLISHED_WHERE` plus `...PUBLIC_FIND` from `lib/payload/public-find.ts`.
- Numbers are formatted with `toLocaleString("en-KE")`.
- Badge copy is exactly `counted` / `estimated`. Source line is exactly `Source: {statsSource} · checked {d MMM yyyy}`.
- Format labels: `taxi_top` → "Taxi-top LED", `delivery_bike` → "Delivery bike", `both` → "Taxi-top LED + delivery bike".
- Industry options (value → label): `retail` Retail, `fmcg` FMCG, `finance` Finance, `telecom` Telecom, `beauty` Beauty, `events` Events, `government_ngo` Government/NGO, `other` Other.
- No Co-Authored-By trailers on commits.

## Review Focus

1. **Anonymous story** (no brandName, no logo): the band and story header show only `clientDescriptor`, with no stray " · " and no empty image box. Pinned by `clientLine` tests in Task 1.
2. **Partly filled impressions** (e.g. likely set, low blank): the CMS rejects it, and the page never renders a half range. Pinned by `validateImpressions` tests in Task 1.
3. **No impressions and no zones:** the band still shows three sensible tiles (plays, hours or markets fallback), and nothing reads "0 zones". Pinned by `bandTiles` tests in Task 1.
4. **Draft or unpublished story:** never listed, never reachable by slug, never counted toward showing the nav link. Pinned by query `where` usage in Task 3 and the manual check in Task 6.
5. **Last published story deleted or unpublished:** the nav and footer links disappear after revalidation. Pinned by the hook revalidating `/` layout in Task 2 and the manual check in Task 6.

---

### Task 1: Stat and display helpers

**Files:**
- Create: `apps/web/lib/case-studies/display.ts`
- Test: `apps/web/lib/case-studies/display.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Impressions = { low?: number | null; likely?: number | null; high?: number | null } | null | undefined
  export type CaseStudyStats = {
    playsCounted: number
    screenHours?: number | null
    impressions?: Impressions
    zones?: { zone: string; plays: number }[] | null
    markets: string
  }
  export type StatTile = { value: string; label: string; badge?: "counted" | "estimated"; range?: string }
  export function validateImpressions(value: Impressions): true | string
  export function validateFlightEnd(end: string | null | undefined, start: string | null | undefined): true | string
  export function hasImpressions(i: Impressions): i is { low: number; likely: number; high: number }
  export function bandTiles(s: CaseStudyStats): StatTile[]   // 2 or 3
  export function storyTiles(s: CaseStudyStats): StatTile[]  // 2 to 4
  export function clientLine(brandName: string | null | undefined, descriptor: string): string
  export function formatCheckedOn(iso: string): string      // "12 Dec 2026"
  export function flightWeeksLabel(start: string, end: string): string // "3 weeks", "1 week", "5 days"
  export const FORMAT_LABELS: Record<"taxi_top" | "delivery_bike" | "both", string>
  export const INDUSTRY_OPTIONS: { label: string; value: string }[]
  ```

- [ ] **Step 1: Write the failing tests** in `display.test.ts` (Vitest, `describe/it/expect`):
  - `validateImpressions(null)` and `validateImpressions({})` return `true`. `{low:900,likely:1200,high:1500}` returns `true`. `{likely:1200}` returns `"Fill in low, likely and high, or leave all three blank."`. `{low:1300,likely:1200,high:1500}` returns `"Low must be ≤ likely ≤ high."`
  - `validateFlightEnd("2026-11-01","2026-11-04")` returns `"Flight end can't be before flight start."`. Equal dates return `true`.
  - `bandTiles({playsCounted:48210, impressions:{low:900000,likely:1200000,high:1500000}, zones:[{zone:"CBD",plays:1}], markets:"Nairobi"})` equals:
    `[{value:"48,210",label:"plays",badge:"counted"},{value:"1,200,000",label:"impressions",badge:"estimated",range:"900,000 to 1,500,000"},{value:"1",label:"zone covered"}]`
  - With no impressions and `screenHours:402`, the second tile is `{value:"402",label:"hours on screen",badge:"counted"}`.
  - With no impressions, no hours and no zones, the tiles are plays, then `{value:"Nairobi, Mombasa",label:"markets"}`, and the length is 2. Nothing reads "0 zones".
  - `storyTiles` with everything set returns 4 tiles in order: plays, impressions, hours, zones. With only plays it returns 2 (plays, markets).
  - `clientLine("Fairdeal","Furniture retail")` is `"Fairdeal · Furniture retail"`. `clientLine(null,"A Nairobi bank")` and `clientLine("  ","A Nairobi bank")` are `"A Nairobi bank"`.
  - `formatCheckedOn("2026-12-12T00:00:00.000Z")` is `"12 Dec 2026"`.
  - `flightWeeksLabel("2026-11-04","2026-11-24")` is `"3 weeks"`. `("2026-11-04","2026-11-10")` is `"1 week"`. `("2026-11-04","2026-11-08")` is `"5 days"`. Inclusive days; weeks = round(days/7) once days ≥ 7.

- [ ] **Step 2: Run them and see them fail**
  Run: `npx vitest run lib/case-studies/display.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `display.ts`**
  `bandTiles`: plays; then impressions, else hours, else skip; then zones (singular label for one), else markets. `storyTiles`: plays, impressions?, hours?, then zones, else markets.

- [ ] **Step 4: Run them and see them pass**
  Run: `npx vitest run lib/case-studies/display.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit**
  `git add lib/case-studies && git commit -m "feat(web): case study stat tiles and validators"`

---

### Task 2: Payload collection, migration and revalidation

**Files:**
- Create: `apps/web/collections/CaseStudies.ts`
- Create: `apps/web/lib/payload/revalidate-case-studies.ts`
- Create: `apps/web/migrations/<generated>_case_studies.ts`
- Modify: `apps/web/payload.config.ts` (`collections` array at L46)
- Modify: `apps/web/lib/seo/isr.ts` (add tag)
- Modify: `apps/web/migrations/index.ts` (generator registers it)
- Modify: `apps/web/payload-types.ts` (regenerated)

**Interfaces:**
- Consumes: `validateImpressions`, `validateFlightEnd`, `FORMAT_LABELS`, `INDUSTRY_OPTIONS` from Task 1; `slugFromTitle` from `lib/payload/slug-field.ts`.
- Produces: collection slug `"case-studies"`, generated type `CaseStudy` in `@/payload-types`, and `export const MARKETING_CASE_STUDIES_TAG = "marketing-case-studies"` in `lib/seo/isr.ts`.

- [ ] **Step 1: Add `CaseStudies.ts`**
  Copy `BlogPosts.ts`'s `versions`, `access.read` and hook wiring. Fields exactly as in the spec's table, with these names: `title, slug, summary (maxLength 320), brandName, logo, clientDescriptor, industry, coverImage, gallery (array, field "image" upload), flightStart, flightEnd, format, vehicles (min 1), markets, playsCounted (min 0), screenHours (min 0), impressions (group: low/likely/high, min 0), zones (array: zone text required, plays number required min 0), statsSource, statsCheckedOn, brief (richText), whatWeRan (richText), quote (group: text textarea, name text, role text), howWeMeasured (textarea), publishedAt, seoTitle, seoDescription`.
  - `impressions` gets `validate: (v) => validateImpressions(v)` on the group.
  - `flightEnd` gets `validate: (v, { siblingData }) => validateFlightEnd(v, siblingData.flightStart)`.
  - `quote.name` gets `validate: (v, { siblingData }) => siblingData.text?.trim() && !v?.trim() ? "Add who said it." : true`.
  - `howWeMeasured.defaultValue`: "Plays and hours on screen are counted from the vehicles' play records. Impressions are an estimate modelled from traffic data, shown as a likely figure with a low to high range; they are not counted. Plays count plays, not people."
  - `admin.useAsTitle: "title"`, `defaultColumns: ["title","brandName","industry","publishedAt","updatedAt"]`, `labels: { singular: "Case study", plural: "Case studies" }`.

- [ ] **Step 2: Add `revalidate-case-studies.ts`**
  Same shape as `revalidate-blog.ts`: revalidate `MARKETING_CASE_STUDIES_TAG`, `revalidatePath("/", "layout")`, `/case-studies`, and `/case-studies/${slug}`. Swallow "static generation store missing". Export `revalidateCaseStudiesAfterChange` and `revalidateCaseStudiesAfterDelete`.

- [ ] **Step 3: Register the collection** in `payload.config.ts`: `collections: [Users, Media, HelpCategories, HelpArticles, BlogPosts, CaseStudies]`.

- [ ] **Step 4: Generate the migration and types**
  Run: `npm run payload:migrate:create -- case_studies`, then `npm run generate:types`.
  Expected: a new migration creating `cms.case_studies`, its `_v` versions table, the array tables and the enums, registered last in `migrations/index.ts`. `payload-types.ts` gains `CaseStudy`. Read the generated SQL. It must touch only `cms.*` case-study objects. If it also proposes changes to other tables, delete those statements and note why in a header comment, as the existing hand-edited migrations do.

- [ ] **Step 5: Apply on dev and check**
  Run: `npm run payload:migrate`. Expected: "Done". Run `npm run typecheck`. Expected: exit 0.
  Then start the dev server, open `/admin`, and confirm "Case studies" appears. Save a draft with `impressions.likely` only, and confirm the error shows. **Do not run the prod migration (`payload:migrate:prod`); a human runs it before deploy.**

- [ ] **Step 6: Commit**
  `git add collections/CaseStudies.ts lib/payload/revalidate-case-studies.ts lib/seo/isr.ts payload.config.ts payload-types.ts migrations && git commit -m "feat(web): case-studies CMS collection"`

---

### Task 3: Queries

**Files:**
- Create: `apps/web/lib/payload/case-study-queries.ts`
- Modify: `apps/web/lib/payload/types.ts` (add types)

**Interfaces:**
- Consumes: `CaseStudy` (Task 2), `MARKETING_CASE_STUDIES_TAG`, `MARKETING_REVALIDATE_SECONDS`, `PUBLISHED_WHERE`, `PUBLIC_FIND`, `getPayloadClient`, `isMediaPopulated`.
- Produces:
  ```ts
  // types.ts
  export type CaseStudyDoc = CaseStudy & { logo: Media | null; coverImage: Media; gallery: { image: Media }[] }
  // case-study-queries.ts
  export async function getCaseStudies(): Promise<CaseStudyDoc[]>            // published, -publishedAt, limit 100, depth 1
  export function getCachedCaseStudies(): Promise<CaseStudyDoc[]>            // unstable_cache, key ["marketing-case-studies"], tag MARKETING_CASE_STUDIES_TAG
  export async function getCaseStudyBySlug(slug: string): Promise<CaseStudyDoc | null> // depth 2, published only
  export async function getCaseStudySlugs(): Promise<string[]>
  export function getCachedHasCaseStudies(): Promise<boolean>                // cached count > 0, same tag, key ["marketing-has-case-studies"]
  ```

- [ ] **Step 1: Implement**, following `blog-queries.ts` line for line. Every `find`/`count` passes `where: PUBLISHED_WHERE` (combined with `and` for the slug) and `...PUBLIC_FIND`. Drop docs whose `coverImage` isn't populated, the same way `toListItem` drops posts with no slug.

- [ ] **Step 2: Typecheck.** Run `npm run typecheck`. Expected: exit 0.

- [ ] **Step 3: Commit**
  `git add lib/payload/case-study-queries.ts lib/payload/types.ts && git commit -m "feat(web): case study queries"`

---

### Task 4: `/case-studies` index (layout B)

**Files:**
- Create: `apps/web/app/(marketing)/case-studies/page.tsx`
- Create: `apps/web/components/case-studies/case-study-band.tsx`
- Create: `apps/web/components/case-studies/stat-tile.tsx`
- Create: `apps/web/components/case-studies/case-studies-index.tsx`
- Modify: `apps/web/lib/seo/site.ts` (add `CASE_STUDIES_PATH = "/case-studies"` and `caseStudiesPageMetadata`, mirroring `blogPageMetadata` with siteName `${SITE_NAME} Case studies`)

**Interfaces:**
- Consumes: `getCachedCaseStudies`, `CaseStudyDoc`, `bandTiles`, `clientLine`, `flightWeeksLabel`, `StatTile`; `ResilientImage`, `Container`, `getMediaImageSrc`, `getMediaAlt`, `MarketingPageJsonLd`.
- Produces: `<StatTile tile={StatTile} size="sm" | "lg" />`, `<CaseStudyBand study={CaseStudyDoc} />`, and `CASE_STUDIES_PATH` (used by Tasks 5 and 6).

- [ ] **Step 1: `StatTile`.** Renders the value (large), the label, an optional badge pill (`counted` in a green tint, `estimated` in an amber tint, via design-system tokens) and an optional range line underneath.

- [ ] **Step 2: `CaseStudyBand`.** A two-column grid on `md+` (cover image left, content right) that stacks on mobile.
  - Meta line: logo (only if populated, height-capped), then `clientLine(...)` · `flightWeeksLabel(...)` · `{vehicles} cars` (only if set).
  - Title as an `h2`, the summary, three `StatTile`s from `bandTiles`, and a "Read the full story →" link to `/case-studies/{slug}`.
  - The whole band is not a single link, so the inner link is the one focus target.
  - Long titles and brand names wrap; no truncation.

- [ ] **Step 3: `CaseStudiesIndex` and `page.tsx`.**
  - Hero h1 "Every play, on the record." with the subcopy "Real campaigns, counted from the vehicles. Estimates are labelled as estimates."
  - The bands, then a closing CTA "Plan your campaign" linking to `/start-campaign`.
  - Empty state: "Our first case studies are on the way." plus the same CTA.
  - `page.tsx` copies the structure of `blog/page.tsx`: `revalidate = 86400`, the `isPayloadConfigured()` guard, `.catch` → `noStore()` → `[]`, `MarketingPageJsonLd` with breadcrumbs Home → Case studies. Title "Case studies | taxi-top campaign results | Admobi Kenya".

- [ ] **Step 4: Verify in the browser.** Run `npm run dev`. On `/case-studies`, check the empty state first. Then publish one named story with impressions and zones, and one anonymous story with plays only. Check both bands at 375px and 1280px: no horizontal scroll, no " · " left dangling on the anonymous band, three tiles on each.

- [ ] **Step 5: Commit**
  `git add "app/(marketing)/case-studies/page.tsx" components/case-studies lib/seo/site.ts && git commit -m "feat(web): case studies index"`

---

### Task 5: `/case-studies/[slug]` story page

**Files:**
- Create: `apps/web/app/(marketing)/case-studies/[slug]/page.tsx`
- Create: `apps/web/components/case-studies/case-study-view.tsx`

**Interfaces:**
- Consumes: `getCaseStudyBySlug`, `getCaseStudySlugs`, `getCachedCaseStudies` (for "More case studies"), `storyTiles`, `clientLine`, `formatCheckedOn`, `FORMAT_LABELS`, `StatTile`, `CaseStudyBand`, `LexicalRenderer`, `JsonLd`, `caseStudiesPageMetadata`, `CASE_STUDIES_PATH`.

- [ ] **Step 1: `page.tsx`.** Same structure as `blog/[slug]/page.tsx`: `generateStaticParams` from `getCaseStudySlugs`, `generateMetadata` (`seoTitle ?? "{title} | Admobi case study"`, `seoDescription ?? summary`, OG image from `coverImage` "card"), and `notFound()` when the story is missing or Payload isn't configured.

- [ ] **Step 2: `CaseStudyView`**, in the spec's order:
  1. Logo and `clientLine`, then the title as `h1`.
  2. Meta line: `d MMM – d MMM yyyy · {FORMAT_LABELS[format]} · {vehicles} cars · {markets}`.
  3. Cover image.
  4. `storyTiles` in a 2-column grid on mobile, 4 on `lg`, with the legend "Counted = from the vehicles' play records. Estimated = modelled from traffic data, shown as a range."
  5. Source line, exactly per Global Constraints.
  6. Main column: "The brief", "What we ran" (plus gallery grid if any), "Where it played" (a zone/plays table only if zones exist, with plays right-aligned and en-KE formatted), the quote (only if `quote.text`), "How we measured".
  7. Side column: a sticky "Plan a campaign like this" card with copy "See pricing for your city and dates." and a button "Start a campaign" linking to `/start-campaign`.
  8. "More case studies": up to 3 other published stories as `CaseStudyBand`, excluding the current one; hidden if there are none.
  9. JSON-LD `Article` (headline truncated at 110 characters, as the blog does) and a BreadcrumbList Home → Case studies → title.

- [ ] **Step 3: Verify in the browser.** Open both stories from Task 4 at 375px and 1280px. The anonymous plays-only story shows 2 tiles, and no quote, zone table or gallery headings. The full story shows 4 tiles with the correct badges and the range. An unpublished story's slug returns 404.

- [ ] **Step 4: Commit**
  `git add "app/(marketing)/case-studies/[slug]" components/case-studies/case-study-view.tsx && git commit -m "feat(web): case study story page"`

---

### Task 6: Nav, footer and sitemap

**Files:**
- Modify: `apps/web/app/(marketing)/layout.tsx` (fetch `getCachedHasCaseStudies` alongside `recentPosts`, with the same `.catch` → `noStore()` → `false`)
- Modify: `apps/web/components/landing/site-header.tsx` (prop `showCaseStudies?: boolean`; when true, insert `{ kind: "link", href: CASE_STUDIES_PATH, label: "Case studies" }` immediately before the Blog item, in both desktop and mobile nav)
- Modify: `apps/web/components/landing/site-footer.tsx` (prop `showCaseStudies?: boolean`; when true, add `{ href: CASE_STUDIES_PATH, label: "Case studies" }` as the first link in the "resources" column)
- Create: `apps/web/lib/payload/fetch-case-study-sitemap-paths.js` (copy of the blog one: table `cms.case_studies`, base `/case-studies` with priority 0.8, items 0.75; returns `[]` (not the base) when there are no published rows, so an empty index isn't listed)
- Modify: `apps/web/next-sitemap.config.js` (add it to the `Promise.all` and the returned array)

**Interfaces:**
- Consumes: `getCachedHasCaseStudies`, `CASE_STUDIES_PATH`.

- [ ] **Step 1: Implement the changes above.** `navItems` is a module constant, so derive the list inside the component (`showCaseStudies ? withCaseStudies : navItems`) rather than mutating it.

- [ ] **Step 2: Typecheck and lint.** Run `npm run typecheck && npm run lint`. Expected: exit 0.

- [ ] **Step 3: Verify in the browser.**
  - With no published stories: no "Case studies" link in the header (desktop and mobile menu) or footer.
  - Publish one: both links appear after save, without restarting.
  - Unpublish it: both disappear.
  - Run `npm run build` and confirm `public/sitemap*.xml` lists `/case-studies/<slug>` for the published story only.

- [ ] **Step 4: Commit**
  `git add "app/(marketing)/layout.tsx" components/landing/site-header.tsx components/landing/site-footer.tsx lib/payload/fetch-case-study-sitemap-paths.js next-sitemap.config.js && git commit -m "feat(web): link case studies once one is published"`

---

### Task 7: Docs

**Files:**
- Modify: `docs/shared/ARCHITECTURE.md` (route list near L98: add `/case-studies`, `/case-studies/[slug]` — case studies (Payload CMS, ISR); CMS paragraph near L107: "Help, blog and case study content")
- Create: `docs/shared/CASE-STUDIES.md`

- [ ] **Step 1: Write `CASE-STUDIES.md`** for the marketing team, under one page:
  - where to add a story (`/admin` → Case studies)
  - where the numbers come from (the client's proof-of-play PDF from the customer app)
  - the counted vs estimated rule
  - impressions are all-three-or-none
  - anonymous stories leave brand name and logo blank and write the descriptor as "A Nairobi bank"
  - a story goes live and the nav link appears on publish
  - the prod migration note for developers

- [ ] **Step 2: Update `ARCHITECTURE.md`.**

- [ ] **Step 3: Commit**
  `git add ../../docs/shared/ARCHITECTURE.md ../../docs/shared/CASE-STUDIES.md && git commit -m "docs: case studies"`

---

## Before merge or deploy (human)

Run the Payload migration on prod (`npm run payload:migrate:prod` from `apps/web`) **before** the deploy that ships these routes.
