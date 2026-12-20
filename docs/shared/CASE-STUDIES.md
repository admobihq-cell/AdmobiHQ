# Case studies

Public stories at `/case-studies` that show brands and agencies their ads get seen. Each story is written and published in the CMS: no code change is needed to add one.

## Adding a story

1. Go to `/admin` → **Case studies** → **Create new**.
2. Fill in the story. Required fields are marked; everything else can be left blank and the page hides it.
3. **Publish.** The story goes live straight away. The first published story also adds a **Case studies** link to the site header and footer. Unpublishing the last one takes the links away again.

## Named or anonymous

- **Named:** fill in **Brand name** and upload a **Logo**.
- **Anonymous:** leave both blank and write the **Client descriptor** as the reader should see it, e.g. "A Nairobi bank". The descriptor always shows. For a named client it's the category, e.g. "Furniture retail".

## The numbers

Copy them from the client's **proof-of-play report**, the PDF they download from their campaign in the customer app. Don't round up and don't estimate anything yourself.

| Field | Shown as | Where it comes from |
|---|---|---|
| Plays (counted) | **counted** | The plays total in the report |
| Hours on screen (counted) | **counted** | Optional |
| Impressions low / likely / high | **estimated**, with the range | The report's impressions estimate. Fill in all three or none; the CMS won't save just one or two |
| Plays by zone | The "Where it played" route line (each stretch is that zone's share) and "zones covered" on the list | Optional |
| Source of the numbers / Numbers checked on | "Source: … · checked 12 Dec 2026" under the numbers | Required. Use the date you copied them |

**Counted vs estimated:** plays and hours are counted from the vehicles' play records. Impressions are modelled from traffic data, so they are always labelled as an estimate and shown with a range. Never put an estimate in a counted field.

**How we measured** comes with default text. Edit it if a campaign was measured differently, but don't remove it.

## Photos

- **Cover image:** a photo of the ad running on a vehicle. It's used on the list, at the top of the story, and as the link preview image.
- **Gallery:** optional creative stills, shown under "What we ran".

## For developers

- Collection: `apps/web/collections/CaseStudies.ts`. Display and validation rules: `apps/web/lib/case-studies/display.ts` (tested).
- Pages: `apps/web/app/(marketing)/case-studies/`. Queries: `lib/payload/case-study-queries.ts`. Publishing revalidates the pages and the layout (`lib/payload/revalidate-case-studies.ts`).
- Sample stories for local testing: `npm run seed:case-studies:dev` (from `apps/web`) adds four made-up stories (named, anonymous, delivery bike, long-text stress test) with `dev-sample-` slugs; `-- --remove` deletes them. The script refuses to run against the production database (the host in `.env.production.local`, pooled or direct) or in a production environment (`lib/dev-only-database.ts`, tested). Seeding from the script doesn't refresh an already-running dev server; restart it.
- Schema: migration `apps/web/migrations/20261220_120000_case_studies.ts`. Payload runs with `push: false`, so run `npm run payload:migrate:prod` (from `apps/web`) **before** deploying code that uses the collection.
