# Help center CMS (Payload)

The marketing site serves operational help content and the **blog** from **Payload 3**, embedded in [`apps/web`](../../apps/web). See [BLOG-CMS.md](./BLOG-CMS.md) for articles with images.

## URLs

| URL | Purpose |
|-----|---------|
| `/help` | Help hub: search with popular tasks, the product guides, and an FAQ preview (a few questions per audience) |
| `/help/faq` | Every FAQ answer, grouped by category |
| `/help/[slug]` | A product guide or an FAQ answer, in the same layout (sidebar, "On this page", previous/next) |
| `/admin` | Payload admin (editors only) |

Homepage FAQ remains in [`apps/web/lib/seo/faq-data.ts`](../../apps/web/lib/seo/faq-data.ts) for AI citation schema. Help article pages emit `TechArticle` and `BreadcrumbList` JSON-LD. `/help/faq` emits `FAQPage`, built from each FAQ article's title and excerpt (the same text the page shows), so it does not repeat the homepage FAQ items.

## Guides and FAQ

The help center holds two kinds of content, split by the **kind** field on a help category:

| Kind | What it is | Where it shows |
|------|------------|----------------|
| `guide` | How to do something in the product (advertiser app, driver app), written as steps | Cards on the hub and the sidebar on every help page |
| `faq` (default) | A short answer to one question | The FAQ preview on the hub, the full list at `/help/faq`, and under guides for the same audience |

A guide page lists the FAQ answers whose category has the same **audience**. An FAQ page lists the other questions in its category.

In a guide body, a **numbered list** renders as step markers and a **quote** renders as a boxed callout (styled in [`help-article.tsx`](../../apps/web/components/help/help-article.tsx)). Start a step or callout with bold text for its name. In the seed script, body text takes links as `[label](url)`: a site path such as `/pricing` opens in the same tab, a full URL such as `https://app.admobihq.com` opens in a new one. Any address or page a reader is told to go to should be a link.

"Popular tasks" on the hub is a fixed list of guide-section links in [`help-hub.tsx`](../../apps/web/components/help/help-hub.tsx). A link is hidden when its guide slug or section heading no longer exists, so renaming a heading in the CMS removes the task until the list is updated.

Components: `guide-directory.tsx` and `faq-section.tsx` are the two halves of the hub; `help-article.tsx` and `help-shared.tsx` serve both kinds.

## Environment

For a full command list (Infisical, Prisma, Payload, seeds, troubleshooting), see **[DEV-SETUP.md](../shared/DEV-SETUP.md)**.

Secrets must be visible to the shell that runs `npm` commands. Infisical does **not** inject them automatically unless you use the CLI or a local file.

**Option A — Pull Infisical → local file (recommended on Windows)**

```bash
# From repo root (after infisical login + infisical init)
npm run env:pull -w web
```

Writes `apps/web/.env.local` from Infisical **dev**. Then use normal npm (no `infisical run`):

```bash
npm run db:push -w web
npm run payload:migrate -w web
npm run payload -w web -- create-first-user
npm run seed:help -w web
npm run dev -w web
```

**Option A2 — Infisical run (PowerShell: use `--command`, not `-- npm ...`)**

```powershell
infisical secrets --env=dev
infisical run --env=dev --command "npm run db:push -w web"
infisical run --env=dev --command "npm run payload:migrate -w web"
infisical run --env=dev --command "npm run dev -w web"
```

If `infisical run` returns instantly with no output, the command never started — use **Option A** (`env:pull`) instead.

**Option B — Local file (simplest for daily dev)**

Copy [`.env.example`](../../.env.example) to **`apps/web/.env.local`** and paste values from Infisical:

- `DATABASE_URL` — hosted Postgres URL (Neon, Supabase, etc.), **not** `localhost:5432` unless you run Postgres locally
- `PAYLOAD_SECRET` — required; generate with `openssl rand -hex 32`
- `NEXT_PUBLIC_SERVER_URL` — `http://localhost:3000` locally, `https://admobihq.com` in production

CLI scripts load `apps/web/.env.local` automatically via [`lib/load-env.ts`](../../apps/web/lib/load-env.ts).

Turbo passes `PAYLOAD_SECRET` and `NEXT_PUBLIC_SERVER_URL` for production builds ([`turbo.json`](../../turbo.json)).

## Local setup

**Important — one database, two ORMs:** Prisma owns `leads`, `drivers`, `fleet_partners`. Payload owns `help_*`, `users`, `payload_*`. Neither may run “push” against the whole DB:

| Command | Danger on shared DB |
|---------|---------------------|
| Payload schema push (old default) | Drops Prisma tables |
| `prisma db push` | Drops Payload tables (`help_categories`, etc.) |

Payload uses `push: false` + SQL migrations. **Never run `prisma db push` after Payload migrations exist.**

### Fresh setup (correct order)

```bash
npm install
npm run env:pull -w web
npm run env:check -w web

# 1) Prisma FIRST — only when Payload tables do NOT exist yet
npm run db:push -w web

# 2) Payload migrations (safe for Prisma data)
npm run payload:migrate:create -w web -- --name initial_help_cms
npm run payload:migrate -w web

# 3) Seed (safe to re-run)
npm run seed:help -w web

# 4) Admin user at http://localhost:3000/admin (no create-first-user CLI)
npm run dev -w web
```

### You already ran Payload migrate (your case)

**Skip `npm run db:push`.** It will try to delete `help_categories` and `payload_migrations`. Your form tables (`leads`, etc.) already exist.

```bash
npm run seed:help -w web   # re-run after hook fix
npm run dev -w web
```

Prisma config must live at **`apps/web/prisma.config.ts`** (not `prisma/prisma.config.ts`) — Prisma 7 requirement.

Open `/admin` to sign in, `/help` to preview public pages.

### CMS user roles

`Users` (`apps/web/collections/Users.ts`) has a `role` of **admin** or **editor**. Only admins can create or delete CMS users and change anyone's role. Editors edit content and their own account only. The first account on an empty CMS is made an admin automatically, and migration `20261219_120000_users_role` made every account that existed before it an admin, so review the list in `/admin/collections/users` and demote anyone who doesn't need user management. CMS accounts are separate from Clerk: offboarding someone in Clerk doesn't remove their CMS login, so delete it here too.

If you need Turbopack for unrelated work, `npm run dev:turbo -w web` may work after `serverExternalPackages` in `next.config.mjs`, but Webpack dev is the supported path with Payload.

## Production rollout

Production is not migrated or seeded by CI. When a change adds a file under `migrations/` or new seed content:

```bash
npm run env:pull:prod -w web          # writes apps/web/.env.production.local
npm run payload:migrate:prod -w web   # 1. BEFORE the deploy
# 2. deploy
npm run seed:help:prod -w web         # 3. AFTER the deploy
```

Migrate first: the build and the running site query the new columns, and a query that fails on a missing column leaves `/help` empty and makes article pages error. Seed last: content seeded before the new code is live would be listed by the old pages in the wrong place.

## Editorial workflow

1. Create or edit **Help categories** (kind, audience, sort order). Set kind to **Product guides** for how-to guides; leave it as **FAQ** for question-and-answer articles.
2. Create **Help articles** with title, slug, excerpt, body (Lexical), and category.
3. **Publish** drafts from the admin UI (drafts are hidden on `/help`).
4. ISR (`revalidate = 86400` in [`lib/seo/isr.ts`](../../apps/web/lib/seo/isr.ts)) is the time-based fallback. Collection hooks also call `revalidateTag` (`marketing-help-index`) and `revalidatePath` on publish.

Optional SEO fields: `seoTitle`, `seoDescription` per article.

## Migrations vs Prisma

See [DATA-LAYER.md](../shared/DATA-LAYER.md) for the full split (Prisma = main backend, Payload = CMS only).

| Tool | Owns |
|------|------|
| Prisma | `leads`, `drivers`, `fleet_partners` |
| Payload | `help_*`, `blog_*`, `media`, `payload_*` system tables |

Run both migration flows after schema changes. Do not merge schemas into one ORM.

## Upgrading Payload

`payload` and every `@payloadcms/*` package in [`apps/web/package.json`](../../apps/web/package.json) are pinned to one exact version (no `^`) and must move together. A partial bump (e.g. `npm audit fix` raising only `payload` and `@payloadcms/db-postgres`) breaks the admin: the login page fails with minified React error #441 because the server render throws.

A Payload upgrade can also add columns to its own tables, and `push: false` means nothing creates them for you. After bumping, load `/admin/login` locally; if the server log shows `column ... does not exist`, add a migration in `apps/web/migrations/` (the two `20261005_*` files are the 3.86 → 3.90 example) and run `payload:migrate` in each environment **before** deploying the upgrade.

## Payload admin build (`worker_threads` / `child_process`)

Payload always registers `VercelBlobClientUploadHandler` in the admin import map when Vercel Blob storage is enabled. The real handler imports `@payloadcms/plugin-cloud-storage/utilities`, whose barrel re-exports server-only `resolveSignedURLKey` → full `payload` → `pino-pretty` → Node `worker_threads`, which webpack cannot bundle for the browser.

### Defenses (use all of them)

| Layer | What it does |
|-------|----------------|
| `patchVercelBlobClientImport()` in [`payload.config.ts`](../../apps/web/payload.config.ts) | Rewrites admin dependency paths so **`payload generate:importmap`** emits the stub import by default. |
| [`lib/payload/vercel-blob-client-stub.tsx`](../../apps/web/lib/payload/vercel-blob-client-stub.tsx) | No-op React handler (safe in the browser). |
| [`scripts/fix-importmap.ts`](../../apps/web/scripts/fix-importmap.ts) | Post-processes import map if Payload regenerates the bad import (runs on `dev`, `prebuild`, after `generate:importmap`). |
| [`scripts/verify-importmap.ts`](../../apps/web/scripts/verify-importmap.ts) | **Fails CI/typecheck** if the bad import returns. |
| [`next.config.mjs`](../../apps/web/next.config.mjs) | Webpack aliases, module replacement, client fallbacks; **Turbopack** `resolveAlias` for `dev:turbo`. |
| `clientUploads: false` | Server-side Blob uploads only — do not enable browser direct upload without a full client-safe handler audit. |

**Commands:** always use `npm run generate:importmap -w web` (not raw `payload generate:importmap`). Prefer `npm run dev` (webpack), not `dev:turbo`, unless you have verified admin compiles.

**Check:** `app/(payload)/admin/importMap.js` line for `VercelBlobClientUploadHandler` should import from `../../../lib/payload/vercel-blob-client-stub`.

### What can still break (honest list)

- Running `payload generate:importmap` **without** the npm script wrapper, then committing the file.
- Setting **`clientUploads: true`** on Vercel Blob — needs a different architecture; the stub is not a real upload handler.
- **Payload major upgrades** — re-run `npm run build -w web` and admin smoke-test after bumping `@payloadcms/*`.
- **`dev:turbo`** — aliases are mirrored but Turbopack + Payload is less battle-tested than webpack.
- Unrelated server-only imports in **custom admin components** (same class of error: Node built-ins in client bundle).
- Build **warning** `cli-color` / `json-schema-to-typescript` via Payload on server routes — noisy but not a deploy blocker today.

## Regenerate types

After changing collections in `apps/web/collections/`:

```bash
npm run generate:types -w web
```

## Sitemap

`postbuild` runs `next-sitemap`, which merges Phase 1 AI paths (`/pricing`, `/llms.txt`, `/pricing.md`) with `/help` and published article slugs via [`lib/payload/fetch-help-sitemap-paths.js`](../../apps/web/lib/payload/fetch-help-sitemap-paths.js).

## Related

- **Prisma vs Payload (read first):** [DATA-LAYER.md](../shared/DATA-LAYER.md)
- Architecture: [ARCHITECTURE.md](../shared/ARCHITECTURE.md) § Help CMS
- AI SEO monitoring: [AI-SEO-MONITORING.md](./AI-SEO-MONITORING.md)
- Blog CMS: [BLOG-CMS.md](./BLOG-CMS.md)
- AI SEO content roadmap: [AI-SEO-PHASE2.md](./AI-SEO-PHASE2.md)
