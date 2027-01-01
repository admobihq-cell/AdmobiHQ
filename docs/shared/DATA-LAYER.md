# Data layer — Prisma (backend) and Payload (CMS)

**For all engineers:** Admobi’s application backend is **Prisma on PostgreSQL**. **Payload is only the content management system** for marketing/editorial content (help center, blog, media). Do not treat Payload as the primary data layer for product or lead data.

## Summary

| | **Prisma** | **Payload** |
|---|------------|-------------|
| **Role** | Main backend stack — forms, leads, operational data | CMS — help articles, blog posts, media, admin users |
| **ORM** | Prisma Client 7 (`@prisma/adapter-pg`) | Drizzle (via `@payloadcms/db-postgres`) |
| **Schema** | [`apps/web/prisma/schema.prisma`](../../apps/web/prisma/schema.prisma) | [`apps/web/collections/`](../../apps/web/collections) + [`apps/web/migrations/`](../../apps/web/migrations) |
| **Prisma client** | [`apps/web/lib/prisma.ts`](../../apps/web/lib/prisma.ts), [`apps/api/lib/prisma.ts`](../../apps/api/lib/prisma.ts), [`apps/ops/lib/prisma.ts`](../../apps/ops/lib/prisma.ts) | — |
| **Payload client** | — | [`apps/web/lib/payload/get-payload.ts`](../../apps/web/lib/payload/get-payload.ts) |
| **HTTP APIs** | [`apps/api/app/v1/`](../../apps/api/app/v1) (public + admin) | [`apps/web/app/(payload)/api/`](../../apps/web/app/(payload)/api/) |
| **Admin UI** | Ops console at `ops.admobihq.com` (via API) | [`/admin`](../../apps/web/app/(payload)/admin/) |

New **business logic**, **integrations**, and **persistent app data** should go through **Prisma** unless the work is explicitly editorial content managed by marketers in Payload.

## What Prisma owns

Tables (see Prisma schema):

| Table | Model | Used by |
|-------|--------|---------|
| `leads` | `Lead` | Campaign briefs (`POST /v1/public/leads`, audience `campaign`) |
| `fleet_partners` | `FleetPartner` | Fleet inquiries (`POST /v1/public/leads`, audience `fleet`) |
| `drivers` | `Driver` | Driver onboarding (`POST /v1/public/drivers`) |
| `waitlist_entries`, `media_kit_requests`, etc. | — | Public + ops admin routes under `/v1/*` |
| `audit_events` | `AuditEvent` | Cross-app activity trail (who did what, when, email) |
| `support_identities` | `SupportIdentity` | Retired email-level identity token; no longer read or written — see [API.md](../api/API.md#support-case-listing-identity-token-retired) |
| `campaigns` | `Campaign` | Advertiser campaign briefs + review state (`/v1/customer/campaigns`, `/v1/campaigns`) |
| `media_assets` | `MediaAsset` | Org-owned private Cloudinary files (width/height/duration captured at upload) — `/v1/customer/media` |
| `media_folders` | `MediaFolder` | Org-shared, one-level folders — `/v1/customer/media/folders` |
| `media_asset_stars` | `MediaAssetStar` | Per-person stars — `/v1/customer/media/[id]/star` |
| `campaign_creatives` | `CampaignCreative` | Join row attaching a media asset to a campaign, with its panel `slot` |
| `customer_notifications` | `CustomerNotification` | Per-advertiser campaign lifecycle inbox rows |
| `wallet_transactions` | `WalletTransaction` | Append-only org money ledger; balance is derived, never stored |
| `campaign_daily_stats`, `campaign_creative_daily_stats`, `campaign_reach_stats` | `CampaignDailyStat`, `CampaignCreativeDailyStat`, `CampaignReachStat` | Delivery aggregates for Reports and dashboards — see [Delivery stats and the ledger](#delivery-stats-and-the-ledger) |
| `payouts` | `Payout` | Driver payouts against CRM `Driver` rows |
| `invoices` | `Invoice` | Issued invoices with an immutable line snapshot |
| `campaign_creative_changes` | `CampaignCreativeChange` | New artwork for an approved campaign: `pending` → `approved` → `loaded`, or `rejected` / `cancelled`. `campaign_creatives` changes only at `loaded`. One open change per campaign |
| `notification_sends` | `NotificationSend` | Which message went to whom, once per person and channel. Claimed before sending — see [EMAIL.md](./EMAIL.md) |
| `notification_preferences` | `NotificationPreference` | Optional messages someone turned off or back on. No row means on |
| `campaign_feedback` | `CampaignFeedback` | One feedback request and its answer, 1 to 5 |
| `report_share_links` | `ReportShareLink` | Read-only report links. Only the token's SHA-256 is kept |
| `org_report_recipients` | `OrgReportRecipient` | Who gets the monthly and campaign reports. `advertiser_orgs.report_recipients_set_at` tells "nobody" from "never chosen" |
| `saved_views` | `SavedView` | A person's saved filters for one list, ops or advertiser. Never the results |
| `account_restrictions`, `account_notes` | `AccountRestriction`, `AccountNote` | Bans, suspensions and payout holds; staff notes and warnings. What survives account deletion is in [DATA-PROTECTION.md](./DATA-PROTECTION.md#what-deletion-leaves-behind) |

Apply campaigns tables with `npm run db:campaigns -w web` (prod: `npm run db:campaigns:prod -w web`) — additive SQL only; **never** `db push` / `migrate` on the shared Neon DB.

### Campaigns — flight phase and creative hardware

- **No `live` column.** `scheduled` / `live` / `completed` are derived from `starts_on` / `ends_on` at DTO read time (`campaign-dto.ts` / `campaign-phase.ts`). A stored phase goes stale the moment a date passes.
- **Creative formats:** PNG, JPG, GIF, MP4 only (no WebP/WebM/BMP) — the supplier LED player cannot decode the others. Specs live in `@workspace/ops-contracts` `CREATIVE_SPECS`.

| Format | Active canvas (mm) | Pitch | Faces | Aspect |
|--------|-------------------|-------|-------|--------|
| Taxi top (`taxi_top`) | 960 × 320 | — | Double-sided | 3 : 1 |
| Delivery bike (`delivery_bike`) | 320 × 320 | P2.5 | Three sides | 1 : 1 |

Aspect ratio is a hard reject; pixel dimensions currently warn only (panel px resolution still open with the supplier). Do **not** build video transcoding — the supplier console has its own Transcoding toggle.

**Supplier playlist primitives we deliberately do not build:** scrolling text boxes, digital/analog clocks, embedded web pages, environmental-sensor readouts (e.g. vehicle temperature). Those are supplier-side playlist items, not advertiser uploads.

### Supplier / screen-API seam

Approved campaigns will eventually dispatch to supplier screen APIs. This does not block shipping review, but keep these decisions:

1. Creative metadata (mime, bytes, width, height, duration) is captured eagerly at upload on `MediaAsset`, and `slot` on the attachment — never backfill for a supplier.
2. Private (`authenticated`) Cloudinary storage does **not** block supplier delivery: we hold `public_id`, so a signed URL or token-scoped proxy can be minted at dispatch time with **no re-upload**.
3. Dispatch state is a separate axis from review status. When the first supplier contract lands, it becomes its own additive table (`campaign_placements`: campaign, supplier, external ref, screen ids, accepted/rejected, playout counts) — do **not** widen `campaigns.status` or add speculative `dispatched_at` columns with no consumer.

### Delivery stats and the ledger

`campaign_daily_stats`, `campaign_creative_daily_stats` and `campaign_reach_stats` are **delivery aggregates**: what played, where, and how many people likely saw it, summed per day. They do not replace `campaign_placements` above, which stays reserved for dispatch state (what was sent to which supplier and whether they accepted it). `Campaign` has no plays or screen count, so `plays_scheduled` only exists on whatever writes these rows.

`source` on a stats row records which step of the measurement ladder produced it:

| `source` | Meaning |
|---|---|
| `schedule` | Derived from the booked flight only (budget, dates, format). No device data |
| `logged` | Counted from GPS pings and the play log: real plays, hours, km and market |
| `modelled` | Logged plays plus an impressions-per-play model. `model_version` names the model, so recalibrating never silently rewrites history |
| `calibrated` | A modelled estimate tightened by manual counts or telco density data |

#### Impression model

[`impressions.ts`](../../packages/ops-contracts/src/impressions.ts) in `@workspace/ops-contracts` estimates how many people see a taxi-top play. `viewsPerPlay(market, daypart, seconds)` returns low / likely / high, and `estimateViews(plays, seconds)` adds up a set of plays. **Nothing calls it yet**: the booking forecast and the delivered estimate still have to be wired in.

- Views of a play = (people in view when it starts + people who come into view while it runs) x the chance they look. It counts per play, so never also multiply by the share of the loop.
- It is built from published counts (JICA 2005 and 2023, CDKN 2020), with each source and each assumption noted in the file. It is an estimate, so always show the range.
- Karen has no published counts, so it returns `null`. `withoutData` names the areas a total leaves out; say so on screen.
- A forecast comes from booked plays and must never be written to `campaign_daily_stats`: `modelled` there means logged plays plus this model.
- Not covered: weekends (the counts are weekdays), delivery bikes, reach and frequency.
- Change `IMPRESSION_MODEL_VERSION` whenever a number in the file changes. Don't feed it from `footfall.ts`, which is a rough guide for the booking screen.

Null impressions mean "not estimated", never zero. Reach is campaign-to-date and never summed across days or campaigns. Spend always comes from `wallet_transactions`, never from the stats tables; `tax` rows are not revenue. `wallet_transactions.provider` is `manual` (ops recorded it), `paystack` (payment webhook) or `seed` (demo data). Every one of these tables has `is_demo` for seed rows.

Schema changes here go through `prisma/migrations` and `npm run db:migrate:deploy -w web` (see [DEPLOYMENT.md](./DEPLOYMENT.md)); they were added by `20261102120000_dashboard_ledger`.

Implementation pattern (in `apps/api`):

1. Zod validation in [`apps/api/lib/validation/`](../../apps/api/lib/validation) or [`@workspace/ops-contracts`](../../packages/ops-contracts).
2. `prisma.*.create()` / CRUD in route handlers.
3. Optional side effects (Resend via [`apps/api/lib/email/`](../../apps/api/lib/email)).
4. After successful mutations, `recordAuditEvent` / `auditFromOpsUser` / `auditPublic` in [`apps/api/lib/audit.ts`](../../apps/api/lib/audit.ts) (failures are logged only and never block the primary write).

### Audit events

- **Table:** `audit_events` (additive SQL in [`apps/web/prisma/scripts/ops-schema-additive.sql`](../../apps/web/prisma/scripts/ops-schema-additive.sql)). Apply with `npm run db:ops-schema -w web` — do **not** `db push`.
- **Write path:** API route handlers only. Client apps (ops, customer, marketing) never insert rows themselves.
- **Read path:** `GET /v1/audit` (ops staff via `requireOpsUser`). UI: ops web `/activity`, ops-mobile Activity.
- **Future apps:** after a customer (or other) mutation succeeds, call `recordAuditEvent({ app: "customer-mobile", actor_type: "customer", actor_email, … })` from the API handler. Same table; filter with `?app=`.

## What Payload owns

Editorial and CMS concerns only:

| Tables (examples) | Purpose |
|-------------------|---------|
| `help_categories`, `help_articles` | Help center (`/help`) |
| `blog_posts`, `media` | Blog (`/blog`) and uploads |
| `users`, `payload_*` | Payload admin auth and system |

Public pages read Payload via server components and [`apps/web/lib/payload/*-queries.ts`](../../apps/web/lib/payload). Those queries go through `unstable_cache` (24h + tags in [`lib/seo/isr.ts`](../../apps/web/lib/seo/isr.ts)); `getPayloadClient()` reuses one Payload instance per Fluid isolate. Marketers edit content at `/admin`.

Payload does **not** store campaign leads, drivers, or fleet partners.

## One database, two ORMs (default)

Both stacks usually share the same Postgres URL (`DATABASE_URL`). Table names are disjoint, so there is no row-level conflict—only **migration discipline** matters.

| Environment variable | Used by |
|---------------------|---------|
| `DATABASE_URL` | Prisma in web, api, ops (required for form APIs and ops server stats) |
| `PAYLOAD_DATABASE_URL` | Optional; Payload only. If unset, Payload falls back to `DATABASE_URL`. On Vercel it is rewritten to Neon's PgBouncer pooler (same as Prisma) — the unpooled compute host times out from Fluid. Drizzle schema-qualifies `cms.*` tables. |
| `PAYLOAD_SECRET` | Payload admin and API (web only) |
| `BLOB_READ_WRITE_TOKEN` | Payload media (Vercel Blob), optional locally |

[`apps/web/lib/load-env.ts`](../../apps/web/lib/load-env.ts) and [`apps/api/lib/load-env.ts`](../../apps/api/lib/load-env.ts) normalize common Infisical key names into `DATABASE_URL` for local scripts.

### Migration rules (read before touching the DB)

| Action | Tool | Safe on shared DB? |
|--------|------|-------------------|
| Change lead/driver/fleet schema | `npm run db:migrate -w web` (Prisma migrate) | Yes — Payload tables live in the separate `cms` schema |
| Change help/blog/media schema | `npm run payload:migrate -w web` | Yes for Prisma tables |
| Payload auto-push | Disabled (`push: false` in `payload.config.ts`) | N/A — do not enable |

**Never run `npm run db:push -w web` on a database that already has Payload tables** unless you have verified the diff. It can try to drop CMS tables. Conversely, never enable Payload schema push against production; it can drop Prisma tables.

Details: [HELP-CMS.md](../web/HELP-CMS.md) — “One database, two ORMs”.

For maximum isolation in production, point `PAYLOAD_DATABASE_URL` at a separate Neon database; Prisma keeps using `DATABASE_URL` only.

## Request routing (do not mix these)

```
Marketing forms     →  POST api…/v1/public/leads | /drivers | …  →  Prisma (apps/api)
Ops admin CRUD      →  api…/v1/leads | /fleet | … + Clerk JWT    →  Prisma (apps/api)
Help / blog pages   →  Server components (apps/web)              →  getPayloadClient()
Content editors     →  /admin (apps/web)                         →  Payload UI
Headless CMS API    →  admobihq.com/api/… (payload route group)  →  Payload REST
```

Do not call `getPayloadClient()` from business API routes for lead capture. Do not add Prisma models for help/blog articles unless we deliberately migrate off Payload for that content.

## Code conventions

- **Imports:** `@/lib/prisma` in api/ops/web; `@/lib/payload/get-payload` or `*-queries.ts` for CMS reads in web only.
- **Types:** Prisma types from `@prisma/client`; Payload types from `payload-types.ts` (regenerate with `npm run generate:types -w web`).
- **HTTP client:** `@workspace/ops-api-client` for ops/mobile; `publicApiUrl()` for web forms.
- **New features:** Ask “Is this marketer-edited content?” → Payload. “Is this product/ops data?” → Prisma in `apps/api`.

## Related docs

- [DATABASE.md](./DATABASE.md) — full table-by-table schema reference for the entire repo
- [API.md](../api/API.md) — business API routes and deployment
- [DEV-SETUP.md](./DEV-SETUP.md) — **local dev commands**, Infisical, when to run migrations/seeds
- [ARCHITECTURE.md](./ARCHITECTURE.md) — repo layout and routing
- [HELP-CMS.md](../web/HELP-CMS.md) — help center setup, env, Payload migrations
- [BLOG-CMS.md](../web/BLOG-CMS.md) — blog and media
