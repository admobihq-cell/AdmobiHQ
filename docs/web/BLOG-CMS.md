# Blog CMS (Payload)

Editorial articles with cover images and inline photos, powered by the same Payload instance as the [help center](./HELP-CMS.md). Local dev commands: [DEV-SETUP.md](../shared/DEV-SETUP.md).

## URLs

| URL | Purpose |
|-----|---------|
| `/blog` | Blog index |
| `/blog/[slug]` | Published article |
| `/admin` | Payload admin — **Media** and **Blog posts** collections |

Canonical metadata and JSON-LD use `https://admobihq.com/blog` (same origin as the marketing site).

## Collections

| Collection | Purpose |
|------------|---------|
| **Media** | Image uploads (cover + inline in rich text). Alt text required. |
| **Blog posts** | Title, slug, excerpt, cover image, author, publish date, topic, body (Lexical), SEO fields. Draft/publish workflow. |

## Editorial workflow

1. **Media** — Upload images with descriptive alt text (required for accessibility and SEO).
2. **Blog posts** — Create a post, set cover image, author name, publish date, and write the body in Lexical.
3. **Inline images** — Use the upload control in the editor (or drag/drop) to insert images from **Media**.
4. **Publish** — Drafts stay hidden on `/blog` until published.
5. ISR (`revalidate = 86400` in [`lib/seo/isr.ts`](../../apps/web/lib/seo/isr.ts)) is the time-based fallback. Publish hooks call `revalidateTag` (`marketing-blog-index`, `marketing-header-posts`) and `revalidatePath` so `/blog` and the article URL refresh immediately. Changing or deleting an item in **Media**, or a help category, refreshes every marketing page (`lib/payload/revalidate-shared.ts`), because any page may show it.

### Fields worth filling

- **Author name** — Shown on the site and in `BlogPosting` JSON-LD.
- **Published at** — Sort order and `datePublished` for search/AI SEO.
- **Topic** — Groups related articles on the index and “Related articles”.
- **SEO title / description** — Optional overrides for metadata and social cards.

## Environment

See [HELP-CMS.md](./HELP-CMS.md) for Infisical / `.env.local` workflow. Blog-specific keys:

| Variable | Purpose |
|----------|---------|
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob — persistent media uploads in production |
| `NEXT_PUBLIC_SERVER_URL` | Site origin (`https://admobihq.com`; used for admin links and metadata) |
| `API_KEY_PEXELS` | Pexels API key for stock image search in `/admin` |

Pull locally:

```bash
npm run env:pull -w web
npm run env:check -w web
```

## Stock images (Pexels)

Editors can search and import royalty-free photos from [Pexels](https://www.pexels.com/api/) inside Payload admin via `@payload-bites/image-search`.

1. Set `API_KEY_PEXELS` in Infisical (dev + prod) and sync to Vercel Production.
2. Pull locally with `npm run env:pull -w web`.
3. In `/admin` → **Media** (or a blog **Cover image** upload drawer), use **Image Search** → query → preview → import.
4. Fill **alt text** if not auto-populated (required on the Media collection).
5. Credit the photographer when publishing (Pexels [license](https://www.pexels.com/license/)).

Imported files are stored like any other upload (local disk without Blob token, Vercel Blob in production). Only Pexels is enabled — do not set `API_KEY_UNSPLASH` or `API_KEY_PIXABAY` unless you want those providers later.

**Monorepo note:** `@payload-bites/image-search` ships SCSS paths that assume a nested `node_modules` layout. This repo applies [`patches/@payload-bites+image-search+3.4.2.patch`](../../patches/@payload-bites+image-search+3.4.2.patch) via `patch-package` on `npm install` (root `postinstall`).

## Media storage

**Local dev (no Blob token):** files under `apps/web/media/` (gitignored).

**Production (Vercel):** `@payloadcms/storage-vercel-blob` in [`payload.config.ts`](../../apps/web/payload.config.ts) when `BLOB_READ_WRITE_TOKEN` is set. Uploads go through the Payload API (server-side) to Blob. `clientUploads: true` is **not** enabled — that mode pulls server-only Payload code into the admin client bundle and breaks Next.js 16 webpack builds.

Don't turn on `addRandomSuffix`. The adapter writes the suffixed name back only for the original file, so the `thumbnail` / `card` / `hero` sizes are recorded under names Blob never stored and every resized URL 404s (this happened between 2026-08-15 and 2026-10-18; no production upload was affected). It isn't needed: the adapter uploads with `allowOverwrite`, and Payload renames a clashing filename to `name-1.ext`.

Sync `BLOB_READ_WRITE_TOKEN` from Infisical to Vercel Production (or link Blob store in Vercel — one token is enough).

Legacy rows that still reference `/api/media/file/...` need re-upload after switching to Blob.

## Migrations (after pulling blog schema)

Same rules as help: **do not run `prisma db push`** on a DB that already has Payload tables.

```bash
npm run env:pull -w web
npm run payload:migrate:create -w web -- --name blog_and_media
npm run payload:migrate -w web
npm run generate:types -w web
npm run dev -w web
```

## Production deploy checklist

1. **Vercel env (Production):** `DATABASE_URL`, `PAYLOAD_SECRET`, `NEXT_PUBLIC_SERVER_URL`, `BLOB_READ_WRITE_TOKEN`, `API_KEY_PEXELS`
2. **Payload migrations** on prod DB: `npm run payload:migrate -w web` (with prod `DATABASE_URL`)
3. **Deploy** and smoke test: upload in `/admin`, publish post, verify `/blog` and `/blog/[slug]` on `admobihq.com`

## Seed sample posts

```bash
npm run seed:blog -w web
```

Creates or updates the seven sample posts below (generated cover art each). It re-publishes all of them, so it overwrites any edits made to those slugs in `/admin`.

| Slug | Topic |
|------|--------|
| `traditional-ooh-vs-moving-led-taxi-tops-kenya` | OOH — traditional vs moving LED |
| `planning-nairobi-taxi-top-campaign-corridors` | Campaigns — corridor planning |
| `gps-proof-of-play-outdoor-advertising-kenya` | Product — GPS proof-of-play |
| `delivery-bike-ooh-lunch-hour-estates-nairobi` | OOH — delivery bike estates |
| `cost-of-taxi-top-led-advertising-nairobi` | Insights — indicative pricing |
| `sme-first-ooh-campaign-nairobi-guide` | Campaigns — first campaign for SMEs |
| `how-admobi-driver-partner-network-works` | Company — driver/rider network |

### Industry batch (competitor-informed, with photos)

```bash
npm run seed:blog:industry -w web
```

[`scripts/seed-blog-industry.ts`](../../apps/web/scripts/seed-blog-industry.ts) upserts only its own five slugs, so it is safe to re-run without touching the posts above. Each post gets a branded cover built from a Pexels photo plus inline Pexels photos (looked up by id at runtime via `API_KEY_PEXELS`; the photographer is credited in the Media caption). Inline images are Lexical `upload` nodes and source citations are `link` nodes. Competitor facts are cited from public reporting and dated; keep new claims sourced the same way.

| Slug | Topic |
|------|--------|
| `what-nairobi-can-learn-from-new-york-taxi-top-advertising` | OOH — Firefly / Somo lessons |
| `geo-fenced-moving-ads-how-location-based-switching-works` | Product — geo-zones and schedules |
| `delivery-bike-ooh-from-dubai-to-johannesburg-and-lagos` | OOH — Flyby, Polygon, Levvy Box |
| `programmatic-dooh-is-being-judged-like-digital-media` | Insights — US DOOH trends |
| `measuring-foot-traffic-lift-from-moving-outdoor-ads` | Campaigns — measurement |

### Covers and inline photos for existing posts

```bash
npm run refresh:blog-covers -w web   # topic-matched branded cover for all 12 posts
npm run blog:inline-images -w web    # inline photos for the original seven posts
```

- [`scripts/refresh-blog-covers.ts`](../../apps/web/scripts/refresh-blog-covers.ts) rebuilds each post's cover from a Pexels photo as a ~100-350 KB JPEG. It writes only `featuredImage` (plus `_status: published`) and reuses an existing JPEG cover when the alt text matches. Don't run two copies at once: they race on the Media filename.
- [`scripts/add-blog-inline-images.ts`](../../apps/web/scripts/add-blog-inline-images.ts) inserts photos after the paragraph following the 2nd and 4th H2. It skips posts that already contain an upload node, so it never stacks images.

> Both seed scripts set `_status: "published"` explicitly. Payload's `draft: false` alone leaves new documents as drafts when the collection has versions enabled.

### Image loading

- **Keep covers small.** Cover art is generated as JPEG (quality 82). Multi-MB PNG covers made the first `next/image` optimization slow enough to fail, which showed as a blank image with alt text on the first visit.
- [`ResilientImage`](../../apps/web/components/blog/resilient-image.tsx) wraps `next/image` for blog cards, the featured lead, the article hero and inline photos. A failed load is retried twice, then hidden so the muted placeholder shows instead of a broken-image icon.
- Inline photos render through the `upload` converter in [`lexical-renderer.tsx`](../../apps/web/components/help/lexical-renderer.tsx): optimized, lazy, fixed 16:10 aspect (no layout shift), with the Media caption (photographer credit) underneath.
- After a deploy, the first request to each image still pays the optimization cost. Warm the covers by opening `/blog` once, or request them with `curl -H "Accept: image/webp"`.

### Article layout

The "On this page" list on the right is `sticky` (top-28) and scrolls internally when long, so it stays visible while reading (desktop `lg` and up).

## Regenerate types

After changing collections:

```bash
npm run generate:types -w web
```

## Sitemap

`postbuild` includes `/blog` and published post slugs on `admobihq.com` via [`fetch-blog-sitemap-paths.js`](../../apps/web/lib/payload/fetch-blog-sitemap-paths.js).

## Related

- **Prisma vs Payload (read first):** [DATA-LAYER.md](../shared/DATA-LAYER.md)
- Help CMS: [HELP-CMS.md](./HELP-CMS.md)
- AI SEO content roadmap: [AI-SEO-PHASE2.md](./AI-SEO-PHASE2.md)
