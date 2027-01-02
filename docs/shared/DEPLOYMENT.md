# Deployment guide

Production and staging deployment for **Admobi** (`apps/web`), **API** (`apps/api`), **Ops console** (`apps/ops`), **Customer app** (`apps/customer-web`), **Driver app** (`apps/driver-web`), and **Expo mobile apps** (`apps/ops-mobile`, `apps/customer-mobile`, `apps/driver-mobile`).

**Related:** [DEV-SETUP.md](./DEV-SETUP.md), [AUTH.md](./AUTH.md), [OPS-ADMIN.md](../ops/OPS-ADMIN.md), [API.md](../api/API.md), [APP.md](../customer/APP.md), [MOBILE-BUILDS.md](./MOBILE-BUILDS.md)

**New to the team?** Start with [Staging environment](#staging-environment) for how `*.staging.admobihq.com` is deployed, which Clerk/DB keys it uses, and how to update it safely.

---

## Platform overview

Five **separate Vercel projects** from one GitHub repo. Each project has its own root directory, domains, env vars, and (if using Infisical) its **own Vercel sync** — syncing secrets to the web project does **not** populate api, ops, app, or driver.

| | **Web** | **API** | **Ops** | **App** | **Driver** |
|---|---------|---------|---------|---------|------------|
| **Repo path** | `apps/web` | `apps/api` | `apps/ops` | `apps/customer-web` | `apps/driver-web` |
| **Purpose** | Marketing site + Payload CMS | Business REST API (`/v1`) | Internal admin UI | Advertiser product | Driver product |
| **Production** | [admobihq.com](https://admobihq.com) | [api.admobihq.com](https://api.admobihq.com) | [ops.admobihq.com](https://ops.admobihq.com) | [app.admobihq.com](https://app.admobihq.com) | [driver.admobihq.com](https://driver.admobihq.com) |
| **Staging** (`staging` branch) | staging.admobihq.com | api.staging.admobihq.com | ops.staging.admobihq.com | app.staging.admobihq.com | driver.staging.admobihq.com |
| **Local port** | `:3000` | `:3003` | `:3001` | `:3002` | `:3004` |
| **Auth** | Payload at `/admin` | Ops JWT on `/v1/*`; customer/driver JWTs on `/v1/customer/*` and `/v1/driver/*`; public on `/v1/public/*` | Clerk (staff UI only, `@admobihq.com`-locked) | Clerk (own instance, always on) | Clerk (own instance, always on) |
| **Database** | Prisma + Payload (owner) | Prisma (shared) | Prisma read (server stats); CRUD via API | None (calls API) | None (calls API) |
| **Build** | `next build --webpack` | `next build --webpack` | `next build --webpack` | `next build --webpack` | `next build --webpack` |

**Branch → deploy:** push to `staging` → preview/staging domains on all five projects; merge to `master` → production domains.

**Deploy order after API URL changes:** deploy **API first**, then redeploy web, ops, app, and driver so build-time `NEXT_PUBLIC_API_URL` is inlined correctly.

---

## Fluid compute and caching

The five Next.js apps run on **Vercel Fluid** (Node.js serverless), not Edge — except marketing [`apps/web/middleware.ts`](../../apps/web/middleware.ts), which is Edge. Neon Postgres is a **separate** compute meter from Vercel CPU.

The Infisical/Vercel team is **Hobby**: **4 Active CPU hours/month shared across all five projects**. Frequent master deploys reset ISR; Satori `ImageResponse` icons/OG and Payload on every marketing request are what used to burn the quota. Current mitigations:

| Layer | What it does |
|-------|----------------|
| Static brand PNGs | `app/icon.png` + `app/apple-icon.png` in apps that have a root `app/layout.tsx`. Marketing web has two root layouts, so `/icon`, `/apple-icon`, and `/opengraph-image` are `public/*.png` plus rewrites (same as `/logo`). Regenerate with `npm run brand:icons`. Do not add `icon.tsx` / `ImageResponse` routes back. |
| Probe middleware | Marketing Edge middleware 404s scanner paths (`lib/seo/bot-probes.ts`) without Node, Payload, or Neon. Matcher skips `/admin` and `/api` so Payload still works. |
| Static 404 | [`apps/web/app/global-not-found.tsx`](../../apps/web/app/global-not-found.tsx) — no `cookies()`, no CMS. |
| Marketing ISR | `export const revalidate = 86400` on marketing page/layout files (Next.js requires a numeric literal). Query helpers use `MARKETING_REVALIDATE_SECONDS`. CMS hooks `revalidateTag(..., "max")` + `revalidatePath` on publish. Header/blog/help queries use `unstable_cache`. |
| Skip rebuilds | Each app `vercel.json` sets `ignoreCommand` to `node ../../scripts/vercel-ignore-build.mjs` — docs-only (and other-app) commits do not rebuild, so they do not wipe ISR. Preview builds of `dependabot/*` branches are skipped too (CI already builds them). |
| Flags | `GET /v1/public/config` — 5 min in-memory cache, skip rate-limit on hit, `Cache-Control: s-maxage=300`. Customer/driver fetch `revalidate: 300`. Ops stats and driver profile caches are also 300s. |
| Images | `images.minimumCacheTTL` 31 days on marketing; long Cache-Control on static icons. |

The scheduled jobs are the `crons` in `apps/api/vercel.json`, all on the API project. Hobby allows 100 per project, each at most once a day and started some time within its hour, and a missed or failed one isn't tried again. A job that must run several times a day therefore has several entries with the same path (holiday greetings has four). The crons are not the CPU problem.

---

## Domain map

| App | Vercel root | Production | Staging (`staging` branch) | Local |
|-----|-------------|------------|----------------------------|-------|
| Marketing + CMS | `apps/web` | `admobihq.com` | `staging.admobihq.com` | `:3000` |
| Business API | `apps/api` | `api.admobihq.com` | `api.staging.admobihq.com` | `:3003` |
| Ops console | `apps/ops` | `ops.admobihq.com` | `ops.staging.admobihq.com` | `:3001` |
| Customer app | `apps/customer-web` | `app.admobihq.com` | `app.staging.admobihq.com` | `:3002` |
| Driver app | `apps/driver-web` | `driver.admobihq.com` | `driver.staging.admobihq.com` | `:3004` |

Payload CMS REST stays on the web app (`admobihq.com/api/*`). Business APIs live on `api.admobihq.com/v1/*` (admin) and `/v1/public/*` (marketing forms).

---

## Staging environment

Everything a developer needs to work with `*.staging.admobihq.com`. Auth product behavior (sign-in flows, orgs, roles) lives in [AUTH.md](./AUTH.md); this section is **deploy + secrets + data**.

### Mental model

| Question | Answer |
|----------|--------|
| What is staging? | The shared pre-production stack for the five web apps |
| Where does code come from? | Git branch **`staging`** (keep it in sync with `master` via fast-forward / merge) |
| How does Vercel treat it? | **Preview** deployments — **not** Production |
| How do domains attach? | Custom domains assigned to the **`staging` git branch** on each project |
| Which Clerk? | Each of the **three** Clerk apps’ **Development** instance (`pk_test_` / `sk_test_`) |
| Which database? | Shared **dev Neon** (same as local Infisical `dev`) — **not** production Neon |
| Infisical? | Ideal source of truth is Infisical env `staging`, but Preview sync has been unreliable; secrets are often set manually on Vercel Preview |

Staging is **not** a sixth Clerk application. Ignore / do not wire the dashboard app named **“Admobi Staging”** (`clerk.staging.admobihq.com`) — it is a single instance and does not match the three-app (ops / customer / driver) layout the API verifies against.

### URLs

| App | Staging URL | Vercel project |
|-----|-------------|----------------|
| Marketing + CMS | https://staging.admobihq.com | `admobi-hq-web` |
| API | https://api.staging.admobihq.com | `admobi-api` |
| Ops | https://ops.staging.admobihq.com | `admobi-ops` |
| Customer | https://app.staging.admobihq.com | `admobi-app` |
| Driver | https://driver.staging.admobihq.com | `admobi-driver` |

Team / scope on the CLI: `--scope admobihq`. Prefer **HTTPS** for ops (`https://ops.staging.admobihq.com`).

### Deploy pipeline

```text
git push origin staging
        │
        ▼
  Vercel Preview build  × 5 projects (root = apps/web|api|ops|customer-web|driver-web)
        │
        ▼
  Domains bound to branch `staging` serve the new deployment
```

1. Push (or merge) to **`staging`**. Prefer keeping `staging` = latest `master`:

   ```bash
   git fetch origin
   git checkout staging
   git merge --ff-only origin/master   # staging should have no unique commits
   git push origin staging
   ```

   **Testing a feature branch on staging before it's merged to `master`:** skip
   the steps above and push the branch directly — no checkout needed, run this
   from the feature branch:

   ```bash
   git fetch origin
   git push origin HEAD:staging
   ```

   This only works as a plain fast-forward if `staging`'s current tip is an
   ancestor of your branch (your branch already contains everything staging
   has). Check first if unsure:

   ```bash
   git rev-list --left-right --count origin/staging...HEAD
   # "0 N" = clean fast-forward, N commits of yours will land on staging
   # anything else = staging has commits your branch doesn't; merge instead
   ```

   This leaves `staging` **ahead of `master`** until the branch is merged —
   expected, but the next person doing the normal `merge --ff-only
   origin/master` above will fail until that merge happens.

2. Each of the five projects builds independently. Docs-only commits may be skipped by `scripts/vercel-ignore-build.mjs`.
3. After env var changes (especially any `NEXT_PUBLIC_*`), **redeploy** — those values are inlined at build time:

   ```bash
   npx vercel redeploy https://ops.staging.admobihq.com --scope admobihq
   # repeat for app / driver / api / staging.admobihq.com as needed
   npx vercel alias set <new-deployment-url> ops.staging.admobihq.com --scope admobihq
   ```

4. Smoke-test ([below](#staging-smoke-test)). Merge feature work to `master` only after staging looks good; production uses **Production** env + live Clerk keys + prod Neon.

**Custom domain vs latest build:** a git push to `staging` creates a new Preview deployment per project, but a **manually set alias** (e.g. from `vercel redeploy` + `vercel alias set`) can leave `api.staging.admobihq.com` pinned to an **older** deployment while app/ops already serve the new code. Symptom: customer app loads but `/v1/customer/org` returns **404** (route missing in old API build) — not a DB error; unauthenticated calls should return **401** once the API is current. Fix: alias the hostname to the latest `admobi-*-git-staging-admobihq.vercel.app` deployment:

```bash
npx vercel ls admobi-api --scope admobihq   # pick newest Ready Preview
npx vercel alias set <that-url> api.staging.admobihq.com --scope admobihq
curl -sS -o /dev/null -w '%{http_code}\n' https://api.staging.admobihq.com/v1/customer/org   # expect 401, not 404
```

**Vercel Authentication (SSO):** leave **disabled** on staging Preview for ops/app/driver/api, or the public staging hostnames will be blocked by Vercel’s login wall before Clerk.

### Authentication (Clerk)

Three **independent** Clerk applications — no shared session. Staging always uses the **Development** keys of those apps (browser console will warn about development keys; that is expected).

| Surface | Clerk application | Staging keys | Production keys | Env vars |
|---------|-------------------|--------------|-----------------|----------|
| Ops UI + API ops JWTs | **AdmobiHQ** (`measured-spider-66.clerk.accounts.dev`) | `pk_test_` / `sk_test_` | `pk_live_` / `sk_live_` (`clerk.admobihq.com`) | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` |
| Customer web/mobile | **Admobi** (advertiser) (`funky-lion-15…`) | `pk_test_` / `sk_test_` | `pk_live_` (`clerk.app.admobihq.com`) | `NEXT_PUBLIC_CUSTOMER_CLERK_PUBLISHABLE_KEY`, `CUSTOMER_CLERK_SECRET_KEY` |
| Driver web/mobile | **Admobi Drivers** (`trusted-swine-71…`) | `pk_test_` / `sk_test_` | `pk_live_` (`clerk.driver.admobihq.com`) | `NEXT_PUBLIC_DRIVER_CLERK_PUBLISHABLE_KEY`, `DRIVER_CLERK_SECRET_KEY` |

**Also required on staging:**

| Variable | Where | Purpose |
|----------|-------|---------|
| `CLERK_ENCRYPTION_KEY` | App + Driver (+ API if used) | Required because customer/driver use dynamic Clerk key names |
| `CLERK_ORG_ID` | Ops + API | Ops org membership gate (dev org id with test keys) |
| `API_CORS_ORIGINS` | API | Must include `https://ops.staging.admobihq.com`, `https://app.staging.admobihq.com`, `https://driver.staging.admobihq.com`, `https://staging.admobihq.com` (plus localhost for local→staging API if needed) |

Allowed origins / redirect URLs on each Clerk Development instance must include the staging hosts (and localhost). See [Clerk](#clerk) for the full origin list.

The API verifies **three issuers**: ops routes use `CLERK_SECRET_KEY`; `/v1/customer/*` uses `CUSTOMER_CLERK_SECRET_KEY`; `/v1/driver/*` uses `DRIVER_CLERK_SECRET_KEY`. Mixing live and test keys, or pointing all three at one Clerk app, causes JWT / `jwk-kid-mismatch` failures.

### Database

| Environment | Neon | Used by |
|-------------|------|---------|
| Local / Infisical `dev` | Dev branch (e.g. `ep-sparkling-waterfall…`) | Local apps |
| **Staging (current)** | **Same as dev Neon** | API + ops + web Preview `DATABASE_URL` |
| Production | Prod Neon (e.g. `ep-winter-rain…`) | Production only |

Customer and driver web apps have **no** direct DB — they call the API. Ops may read Prisma for a few server stats; most CRUD goes through the API.

**Do not** point staging at production Neon. Staging auth users (Clerk development) and prod data must stay isolated.

**Target state:** a dedicated Infisical `staging` Neon (documented in the Infisical table below). Until that exists and Preview sync works, keep Preview `DATABASE_URL` on the **dev** database.

Schema changes: run additive ops migrations against the same Neon staging uses (`npm run db:ops-schema -w web` with that `DATABASE_URL`). Never `db:push` on a DB that also holds Payload tables.

### Preview env checklist (per Vercel project)

Set these on **Preview**, preferably scoped to git branch **`staging`**. Production vars do **not** apply to staging hostnames.

**All five — URL / public** (staging values)

| Variable | Web | API | Ops | App | Driver | Staging value |
|----------|:---:|:---:|:---:|:---:|:------:|---------------|
| `NEXT_PUBLIC_WEB_URL` | ✓ | | ✓ | opt | opt | `https://staging.admobihq.com` |
| `NEXT_PUBLIC_API_URL` | ✓ | ✓ | ✓ | ✓ | ✓ | `https://api.staging.admobihq.com` |
| `NEXT_PUBLIC_OPS_URL` | | ✓ | ✓ | opt | | `https://ops.staging.admobihq.com` |
| `NEXT_PUBLIC_APP_URL` | | ✓ | | ✓ | opt | `https://app.staging.admobihq.com` |
| `NEXT_PUBLIC_DRIVER_URL` | | ✓ | | | ✓ | `https://driver.staging.admobihq.com` |
| `NEXT_PUBLIC_ALLOW_INDEXING` | ✓ | | | | | `false` |

API needs `NEXT_PUBLIC_OPS_URL` / `NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_DRIVER_URL` too — its email templates ([AdminAlert.tsx](../../apps/api/lib/email/templates/AdminAlert.tsx), [AdvertiserOrgInvite.tsx](../../apps/api/lib/email/templates/AdvertiserOrgInvite.tsx), [CampaignSubmitted.tsx](../../apps/api/lib/email/templates/CampaignSubmitted.tsx)) link back into those apps and fall back to the **production** origin when unset — so a staging deployment missing these silently emails production links instead of erroring.

**Deep-link verification (customer-web, optional)**

Team invite links are `https://app.admobihq.com/invitations/<token>`. The Expo app claims that path (`intentFilters` / `associatedDomains` in [apps/customer-mobile/app.json](../../apps/customer-mobile/app.json)), but the OS only hands it over once customer-web serves the matching verification file. Both routes **404 when their variable is unset**, which is the same behaviour as before they existed — the link just opens in the browser.

| Variable | Serves | Value |
|----------|--------|-------|
| `ANDROID_APP_CERT_FINGERPRINTS` | `/.well-known/assetlinks.json` | Comma-separated SHA-256 signing-certificate fingerprints from `eas credentials`. Public, not secret. |
| `ANDROID_APP_PACKAGE` | same | Defaults to `com.admobihq.app`. |
| `APPLE_APP_TEAM_ID` | `/.well-known/apple-app-site-association` | 10-character Apple Developer Team ID. |
| `APPLE_APP_BUNDLE_ID` | same | Defaults to `com.admobihq.app`. |

**Secrets / auth**

| Variable | Web | API | Ops | App | Driver |
|----------|:---:|:---:|:---:|:---:|:------:|
| `DATABASE_URL` | ✓ (dev Neon) | ✓ | ✓ | — | — |
| `PAYLOAD_SECRET` | ✓ | — | — | — | — |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | — | ✓ ops test | ✓ ops test | — | — |
| `CLERK_SECRET_KEY` | — | ✓ ops test | ✓ ops test | — | — |
| `CUSTOMER_CLERK_SECRET_KEY` | — | ✓ | — | ✓ | — |
| `NEXT_PUBLIC_CUSTOMER_CLERK_PUBLISHABLE_KEY` | — | — | — | ✓ | — |
| `DRIVER_CLERK_SECRET_KEY` | — | ✓ | — | — | ✓ |
| `NEXT_PUBLIC_DRIVER_CLERK_PUBLISHABLE_KEY` | — | — | — | — | ✓ |
| `CLERK_ENCRYPTION_KEY` | — | if needed | — | ✓ | ✓ |
| `CLERK_ORG_ID` | — | ✓ | ✓ | — | — |
| `API_CORS_ORIGINS` | — | ✓ staging hosts | — | — | — |
| Sentry (`SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, org/project) | as used | as used | as used | as used | as used |

CLI pattern (value from a known-good local `.env.local` or Infisical — **never** from a redacted `vercel env pull`):

```bash
npx vercel env add DATABASE_URL preview --git-branch staging --value "<url>" --project admobi-api --scope admobihq --yes --force
```

### Critical pitfalls

1. **`vercel env pull` redacts Sensitive values as the literal string `[SENSITIVE]`.** If you write those back into Preview, you corrupt `DATABASE_URL`, Clerk secrets, and Sentry DSNs. Symptoms: `Invalid Sentry Dsn: [SENSITIVE]`, Prisma `Can't reach database server at base`, authenticated `/v1/driver/*` or `/v1/customer/*` **500**s after login.
2. **Production env ≠ staging.** Staging hostnames only see Preview (and Preview@`staging`) variables.
3. **Branch-scoped Preview overrides Preview-all.** A bad `Preview (staging)` value wins over a fixed `Preview` value — update both or delete the bad branch-scoped entry.
4. **After changing `NEXT_PUBLIC_*`, redeploy** or the browser still runs the old inlined values.
5. **Do not use the “Admobi Staging” Clerk app** for these hostnames.
6. **Staging `DATABASE_URL` drifting off the dev branch looks like a code bug.** Symptoms: `relation "<table>" does not exist` 500s on routes whose migration *is* applied to dev (`npm run db:migrate:status -w web` says up to date), and a verified driver suddenly shown as unverified — `/v1/driver/profile` upserts a blank `draft` row when it can't find the Clerk id, so a wrong DB silently looks like a new account. Fix: re-set `DATABASE_URL` (Preview @ `staging`) on API, ops and web to the dev Neon URL and redeploy. (Found 2026-11-08: staging had pointed at a non-dev DB since 2026-09-19. Recurred 2026-11-09: the API's `Preview (staging)` `DATABASE_URL` was re-set to the **production** Neon (`ep-winter-rain…`), so staging read and wrote prod and every route touching an unmigrated table 500'd. Check the host before saving: `vercel env pull` the API's Preview@staging env and confirm `ep-sparkling-waterfall…`.)
7. **The ops “limited to @admobihq.com accounts” screen also means “not in `CLERK_ORG_ID`”.** [`getOpsAccess`](../../apps/ops/lib/auth.ts) returns `forbidden` both for a non-company email *and* when the user has no membership in the org `CLERK_ORG_ID` names (or that Clerk call fails). A correct `@admobihq.com` user hitting it on staging means ops' Preview `CLERK_ORG_ID` isn't the **dev** org id from the AdmobiHQ Development instance. The API runs the same check: if ops pages load but actions fail with `403 Forbidden — not a member of the Admobi Ops team`, the **API's** Preview@staging `CLERK_ORG_ID` is wrong (seen 2026-11-09: it held an org id that isn't in the dev instance). The dev instance has one org, "Admobi Ops"; its id is the `CLERK_ORG_ID` in local `apps/api/.env.local`.

### Day-to-day commands

```bash
# Sync staging branch to master
git fetch origin && git checkout staging
git merge --ff-only origin/master && git push origin staging

# Inspect / logs
npx vercel ls admobi-api --scope admobihq
npx vercel logs https://api.staging.admobihq.com --scope admobihq
curl -sS https://api.staging.admobihq.com/v1/health

# Local against staging-shaped secrets (if Infisical staging works)
npm run env:pull:staging
npm run dev:skip-pull
```

### Staging smoke test

- [ ] `https://api.staging.admobihq.com/v1/health` → `{"ok":true,...}`
- [ ] Ops sign-in at `https://ops.staging.admobihq.com` (Clerk development; `@admobihq.com`)
- [ ] Customer login at `https://app.staging.admobihq.com/auth/login` (auth enabled, not “Browsing anonymously”)
- [ ] Driver login at `https://driver.staging.admobihq.com/auth/login`; `/v1/driver/profile` returns **200** (or empty profile JSON), not 500
- [ ] Staging marketing returns `X-Robots-Tag: noindex` / `NEXT_PUBLIC_ALLOW_INDEXING=false`
- [ ] Browser may show Clerk “development keys” warning — expected

---

## Before first deploy

### 1. Database — ops schema (required)

Run the **additive** ops migration on prod and staging Neon. This does **not** touch Payload tables.

```bash
# With prod DATABASE_URL in env (Infisical prod → pull, or Neon SQL Editor)
npm run db:ops-schema -w web
```

Or paste [`apps/web/prisma/scripts/ops-schema-additive.sql`](../../apps/web/prisma/scripts/ops-schema-additive.sql) into the Neon SQL Editor.

**Do not run** `npm run db:push -w web` on the shared database — it would drop Payload CMS tables.

### 2. Infisical environments

Create **`staging`** in Infisical alongside `dev` and `prod`. Sync must target **Preview** (and ideally branch `staging`) on each Vercel project — Production-only sync leaves staging hostnames without secrets (see [Staging environment](#staging-environment)).

| Variable | dev | staging | prod |
|----------|-----|---------|------|
| `DATABASE_URL` | dev Neon | **Currently: same as dev Neon** (target: dedicated staging Neon) | prod Neon |
| `PAYLOAD_SECRET` | dev | staging | prod |
| `NEXT_PUBLIC_SERVER_URL` | `http://localhost:3000` | `https://staging.admobihq.com` | `https://admobihq.com` |
| `NEXT_PUBLIC_WEB_URL` | `http://localhost:3000` | `https://staging.admobihq.com` | `https://admobihq.com` |
| `NEXT_PUBLIC_API_URL` | `http://localhost:3003` | `https://api.staging.admobihq.com` | `https://api.admobihq.com` |
| `NEXT_PUBLIC_OPS_URL` | `http://localhost:3001` | `https://ops.staging.admobihq.com` | `https://ops.admobihq.com` |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3002` | `https://app.staging.admobihq.com` | `https://app.admobihq.com` |
| `NEXT_PUBLIC_DRIVER_URL` | `http://localhost:3004` | `https://driver.staging.admobihq.com` | `https://driver.admobihq.com` |
| `NEXT_PUBLIC_ALLOW_INDEXING` | (omit / `true`) | `false` | (omit / `true`) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | test | test | live (recommended) |
| `CLERK_SECRET_KEY` | full test key | full test key | full live key |
| `BLOB_READ_WRITE_TOKEN` | dev | staging or shared | prod |

Pull locally:

```bash
npm run env:pull              # dev → web + api + ops + app + driver .env.local
npm run env:pull:staging      # staging → web + api + ops + app + driver .env.local
```

### Which secrets go where

Infisical holds **all** keys below. Each Vercel project only needs **its row** — configure one Infisical → Vercel integration per project (or paste manually).

| Variable | Web Vercel | API Vercel | Ops Vercel | App Vercel | Driver Vercel | Notes |
|----------|:----------:|:----------:|:----------:|:----------:|:--------------:|-------|
| `DATABASE_URL` | ✓ | ✓ | ✓ | — | — | Shared Neon |
| `PAYLOAD_SECRET` | ✓ | — | — | — | — | Payload CMS only — required on every Vercel or Netlify deploy; `payload.config.ts` throws without it rather than fall back to a known dev secret |
| `NEXT_PUBLIC_SERVER_URL` | ✓ | — | — | — | — | Legacy web canonical URL |
| `NEXT_PUBLIC_WEB_URL` | ✓ | — | ✓ | optional | optional | Marketing + CMS links |
| `NEXT_PUBLIC_API_URL` | ✓ | ✓ | ✓ | optional | ✓ | Business API origin; **redeploy after change** |
| `NEXT_PUBLIC_OPS_URL` | optional | — | ✓ | optional | optional | Ops console UI origin |
| `NEXT_PUBLIC_APP_URL` | — | — | — | ✓ | optional | Customer app origin |
| `NEXT_PUBLIC_DRIVER_URL` | — | — | — | — | ✓ | Driver app origin |
| `NEXT_PUBLIC_ALLOW_INDEXING` | ✓ (staging: `false`) | — | — | — | — | Staging web noindex |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | — | ✓ | ✓ | — | — | API + ops; **redeploy after change** |
| `CLERK_SECRET_KEY` | — | ✓ | ✓ | — | — | API + ops |
| `API_CORS_ORIGINS` | — | ✓ | — | — | — | Cross-origin callers (web, ops, app, driver, Expo) |
| `CUSTOMER_CLERK_SECRET_KEY` | — | ✓ | — | ✓ (when auth on) | — | Customer instance: API `/v1/customer/*` + customer-web middleware |
| `DRIVER_CLERK_SECRET_KEY` | — | ✓ | — | — | ✓ (when auth on) | Driver instance: API `/v1/driver/*` + driver-web middleware |
| `NEXT_PUBLIC_CUSTOMER_CLERK_PUBLISHABLE_KEY` | — | — | — | ✓ (when auth on) | — | Customer web Clerk |
| `NEXT_PUBLIC_DRIVER_CLERK_PUBLISHABLE_KEY` | — | — | — | — | ✓ (when auth on) | Driver web Clerk |
| `CLERK_ENCRYPTION_KEY` | — | — | — | ✓ (when auth on) | ✓ (when auth on) | Required for dynamic Clerk keys |
| `BLOB_READ_WRITE_TOKEN` | ✓ | — | — | — | — | Payload media uploads |
| `RESEND_*`, `REDIS_URL`, etc. | — | ✓ | — | — | — | Public form emails (see DEV-SETUP) |

**Important:** `NEXT_PUBLIC_*` vars are inlined at **build time**. After changing them in Vercel or Infisical, **redeploy** that project.

---

## Vercel — five projects

Use the **same GitHub repo** with **five** Vercel projects (create each in Vercel → Add New → Project → same repo, different root directory).

Each app ships a `vercel.json`. All five set `ignoreCommand` to `node ../../scripts/vercel-ignore-build.mjs` (skip rebuild when the commit does not touch that app). API also declares the daily cron.

Suggested project names (yours may differ): **Admobi Web**, **Admobi API**, **Admobi Ops**, **Admobi App**, **Admobi Driver**.

### Project 1: Web (`apps/web`)

| Setting | Value |
|---------|--------|
| Root Directory | `apps/web` |
| Framework | Next.js |
| Node.js | 22.x |
| Include files outside root | **Enabled** |
| Production Branch | `master` |
| Build Command | Default, or `cd ../.. && npm run build -w web` |

**Domains**

- Production: `admobihq.com`
- Staging: `staging.admobihq.com` → assign to **`staging` branch** (Settings → Domains)

**Environment variables** (Infisical → Vercel sync or manual)

| Vercel scope | Infisical env |
|--------------|---------------|
| Production | `prod` |
| Preview (staging branch) | `staging` |

Staging must include `NEXT_PUBLIC_ALLOW_INDEXING=false`.

Web needs `NEXT_PUBLIC_API_URL` so marketing forms call the API at build time.

After first prod deploy: run Payload migrate + seed once if CMS is empty ([BLOG-CMS.md](../web/BLOG-CMS.md)).

### Project 2: API (`apps/api`)

| Setting | Value |
|---------|--------|
| Root Directory | `apps/api` |
| Include files outside root | **Enabled** |
| Production Branch | `master` |
| Build Command | `cd ../.. && npm run build -w api` if default fails |

**Domains**

- Production: `api.admobihq.com`
- Staging: `api.staging.admobihq.com` → **`staging` branch**

**API env vars:** `DATABASE_URL`, `CLERK_SECRET_KEY`, `CLERK_ORG_ID`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CUSTOMER_CLERK_SECRET_KEY`, `DRIVER_CLERK_SECRET_KEY`, `NEXT_PUBLIC_API_URL`, `API_CORS_ORIGINS`, `resend_api_key`, `SENDER_EMAIL`, `ADMIN_EMAIL`, `REDIS_URL`, `CRON_SECRET`, `RELEASE_BROADCAST_SECRET`, `UNSUBSCRIBE_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `TURNSTILE_SECRET_KEY` (pairs with `NEXT_PUBLIC_TURNSTILE_SITE_KEY` on the **web** project — set both on Production + `staging` branch only, see [API.md § Bot check](../api/API.md#bot-check-cloudflare-turnstile)).

**Email sending domains (Resend).** Each mail stream sends from its own subdomain so a spam-complaint spike on one doesn't sink the others' reputation: app/transactional mail from `mail.admobihq.com` (`SENDER_EMAIL`, defaulting to `Admobi <noreply@mail.admobihq.com>` in [config.ts](../../apps/api/lib/email/config.ts) — it is not set on Vercel, so the default is what production uses; emails about a booking ops made use `bookings@mail.admobihq.com`, with replies to `bookings@admobihq.com`), marketing broadcasts from `news.admobihq.com`, and people's own mail stays on the root `admobihq.com`. Both subdomains are verified Resend domains (DKIM `resend._domainkey.<sub>`, SPF + bounce MX on `send.<sub>`, DNS-only in Cloudflare) and inherit the root `_dmarc.admobihq.com` policy. Inbound mail for the root is Cloudflare Email Routing; an address with no rule hits the catch-all.

`CRON_SECRET` gates the Vercel Cron jobs; `RELEASE_BROADCAST_SECRET` gates only the OTA "new update" push to customer-mobile (see [API.md](../api/API.md#service-to-service-auth)). `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` back rate limiting on public routes — the API **fails open** (no throttling, not a 500) if either is unset, so it's safe to deploy without them, just not safe to stay that way in production. See [API.md](../api/API.md#rate-limiting).

`UNSUBSCRIBE_SECRET` signs the "Turn off these emails" and feedback links. Use a long random value, different on staging and production (`openssl rand -hex 32`). **Without it nothing crashes, but optional emails don't go out:** the daily jobs hold them back, announcements that include email are refused with a `409`, no feedback requests are sent, and links in older emails stop working. Changing it breaks every link already sent. See [EMAIL.md](./EMAIL.md#unsubscribe-links).

Smoke check: `GET /v1/health` → `{ "ok": true, "service": "admobi-api", "version": "v1" }`.

### Project 3: Ops (`apps/ops`)

| Setting | Value |
|---------|--------|
| Root Directory | `apps/ops` |
| Include files outside root | **Enabled** |
| Production Branch | `master` |
| Build Command | `cd ../.. && npm run build -w ops` if default fails |

**Domains**

- Production: `ops.admobihq.com`
- Staging: `ops.staging.admobihq.com` → **`staging` branch**

**Ops env vars:** `DATABASE_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `NEXT_PUBLIC_OPS_URL`, `NEXT_PUBLIC_WEB_URL`, `NEXT_PUBLIC_API_URL`.

Ops is UI-only; CRUD calls go to `NEXT_PUBLIC_API_URL/v1/*`.

### Project 4: App (`apps/customer-web`)

| Setting | Value |
|---------|--------|
| Root Directory | `apps/customer-web` |
| Include files outside root | **Enabled** |
| Production Branch | `master` |
| Build Command | `cd ../.. && npm run build -w customer-web` if default fails |

**Domains**

- Production: `app.admobihq.com`
- Staging: `app.staging.admobihq.com` → **`staging` branch**

**App env vars:** `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_WEB_URL`, `NEXT_PUBLIC_OPS_URL`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CUSTOMER_CLERK_PUBLISHABLE_KEY`, `CUSTOMER_CLERK_SECRET_KEY`, `CLERK_ENCRYPTION_KEY`. See [AUTH.md](./AUTH.md).

Smoke check after deploy: `GET /api/health` → `{ "ok": true, "service": "admobi-app" }`.

### Project 5: Driver (`apps/driver-web`)

| Setting | Value |
|---------|--------|
| Root Directory | `apps/driver-web` |
| Include files outside root | **Enabled** |
| Production Branch | `master` |
| Build Command | `cd ../.. && npm run build -w driver-web` if default fails |

**Domains**

- Production: `driver.admobihq.com`
- Staging: `driver.staging.admobihq.com` → **`staging` branch**

**Driver env vars:** `NEXT_PUBLIC_DRIVER_URL`, `NEXT_PUBLIC_WEB_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_DRIVER_CLERK_PUBLISHABLE_KEY`, `DRIVER_CLERK_SECRET_KEY`, `CLERK_ENCRYPTION_KEY`. See [AUTH.md](./AUTH.md).

Smoke check after deploy: `GET /api/health` → `{ "ok": true, "service": "admobi-driver" }`.

---

## DNS (typical Vercel records)

| Host | Type | Target |
|------|------|--------|
| `@` (apex) | A / ALIAS | Vercel apex |
| `staging` | CNAME | `cname.vercel-dns.com` |
| `ops` | CNAME | `cname.vercel-dns.com` |
| `api` | CNAME | `cname.vercel-dns.com` |
| `api.staging` | CNAME | `cname.vercel-dns.com` |
| `ops.staging` | CNAME | `cname.vercel-dns.com` |
| `app` | CNAME | `cname.vercel-dns.com` |
| `app.staging` | CNAME | `cname.vercel-dns.com` |
| `driver` | CNAME | `cname.vercel-dns.com` |
| `driver.staging` | CNAME | `cname.vercel-dns.com` |

Use the exact records shown in Vercel → Domains for your project.

---

## Clerk

Deploy-time config only (allowed origins, key types per environment). For sign-in flows, organizations, and roles/permissions, see [AUTH.md](./AUTH.md).

**Three independent Clerk applications** — no shared session, no satellite domains between them. This is a deliberate departure from the "two Clerk instances" plan in [ROADMAP.md](./ROADMAP.md) (customer + driver were originally meant to share one instance; splitting them removed a domain-primary/satellite conflict and all role-mismatch handling). Phone/SMS is also dropped — customer and driver both use email + optional Google.

### Ops (staff)

App: **`app_3GALZRS50nwbrWeiFLZXxsgDIid`**

**Allowed origins / redirect URLs**

- Ops UI: `https://ops.admobihq.com`, `https://ops.staging.admobihq.com`, `http://localhost:3001`
- API: `https://api.admobihq.com`, `https://api.staging.admobihq.com`, `http://localhost:3003`

Cross-origin Bearer JWT from ops and `ops-mobile` validates against the API subdomain.

**Restrictions:** `@admobihq.com` email domain only.

**Keys:** test (`pk_test_` / `sk_test_`) for dev/staging; live keys for production ops. Env vars: `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` (also mapped to `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` for `ops-mobile`).

### Customer (advertisers)

Separate Clerk application, used by both `apps/customer-web` and `apps/customer-mobile`. Email + Google, no domain restriction. Entry point: `app.admobihq.com/auth/login` and `/auth/signup` (also link out to the driver app's own login for anyone who picks "I'm a driver").

Env vars: `NEXT_PUBLIC_CUSTOMER_CLERK_PUBLISHABLE_KEY` / `CUSTOMER_CLERK_SECRET_KEY` (web), mapped to `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` for `customer-mobile` via its `pull-env.mjs`.

### Driver

Separate Clerk application, used by both `apps/driver-web` and `apps/driver-mobile`. Email + Google (no SMS OTP — dropped, see above). Entry point: `driver.admobihq.com/auth/login` and `/auth/signup`.

Env vars: `NEXT_PUBLIC_DRIVER_CLERK_PUBLISHABLE_KEY` / `DRIVER_CLERK_SECRET_KEY` (web), mapped to `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` for `driver-mobile` via its `pull-env.mjs`.

### Shared Infisical pool — name collisions matter

All three apps' secrets live in the **same flat Infisical project/environment** (one root `.infisical.json`, no per-app path scoping) — there is no folder isolation between apps. The customer/driver key names above are deliberately prefixed to avoid colliding with ops's plain `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY`. **Never reuse the unprefixed names for a non-ops Clerk app** — doing so overwrites ops's working keys for every project pulling `dev`/`staging`/`prod` afterward.

Customer and driver apps always mount `ClerkProvider` (same as ops). Publishable and secret keys are required; a missing key fails clearly at startup rather than silently disabling auth.

Ensure `CLERK_SECRET_KEY` (and the customer/driver equivalents) are the **full** key (truncated keys cause `secret-key-invalid`).

**Staging:** Preview env, development keys, and pitfalls are documented in [Staging environment](#staging-environment) — do not duplicate setup here.

---

## GitHub Actions secrets

Add under **Settings → Secrets and variables → Actions**:

| Secret | Purpose |
|--------|---------|
| `DATABASE_URL` | CI CMS bootstrap |
| `PAYLOAD_SECRET` | CI CMS bootstrap |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Ops build in CI |
| `CLERK_SECRET_KEY` | Ops build in CI |
| `NEXT_PUBLIC_API_URL` | API + client build metadata |
| `EXPO_PUBLIC_API_URL` | Mobile bundle (mapped from `NEXT_PUBLIC_API_URL` on env pull) |
| `NEXT_PUBLIC_OPS_URL` | Ops build metadata |
| `NEXT_PUBLIC_APP_URL` | App build metadata |
| `NEXT_PUBLIC_DRIVER_URL` | Driver build metadata |
| `NEXT_PUBLIC_WEB_URL` | Ops CMS link metadata |

Existing web secrets (`BLOB_READ_WRITE_TOKEN`, etc.) remain as documented in [DEV-SETUP.md](./DEV-SETUP.md).

---

## Deploy workflow

1. Keep **`staging`** fast-forwarded to **`master`** (or merge the feature branch into `staging` first), then push → Vercel **Preview** builds for all five projects; staging domains pick up the new deployments. Env comes from **Preview / Preview@staging** (see [Staging environment](#staging-environment)), not Production.
2. Smoke test staging ([Staging smoke test](#staging-smoke-test)).
3. Merge to **`master`** → production deploy on `admobihq.com`, `api.admobihq.com`, `ops.admobihq.com`, `app.admobihq.com`, and `driver.admobihq.com` (Production env + live Clerk keys + prod Neon).

### Releases that carry a Prisma migration

Nothing applies migrations to prod for you — CI deliberately never connects to Neon, and the merge deploys code immediately. So a release with a new folder under `apps/web/prisma/migrations/` goes:

1. **Before merging:** `npm run db:migrate:status:prod -w web`, then `npm run db:migrate:deploy:prod -w web` (reads `apps/web/.env.production.local`). Migrations must be additive (nullable columns, new tables) so the code still on prod keeps working against the new schema.
2. Merge to `master` and wait for the API deployment to go live.
3. Run any one-off data step the release names (below).

Merging first means the new code queries columns prod doesn't have yet, and every affected route 500s until the migration lands.

**This release: customer lifecycle and ops controls** (migrations `20270101000000`, `20270101010000`, `20270102000000` and `20270102010000`). In this order:

1. **Migrations before the merge, at a quiet hour.** They lock `advertiser_orgs`, `campaigns`, `payments`, `billing_documents` and `safety_incidents` for a moment, and a payment or an SOS waits that long. Stay away from 00:30 Nairobi, when the finance job runs. If one fails, nothing is half done: run `npx prisma migrate resolve --rolled-back <name>` in `apps/web` with the production `DATABASE_URL`, then deploy again.
2. **Merge, and make sure the ops web is live straight after the API. Then ask all staff to reload the page.** The health answer has three new jobs that the old ops web doesn't know, so its Settings → Health breaks. The bell breaks too, on every page, if one of those jobs fails or is late.
3. **Update the phone apps** over the air ([OTA updates](#ota-updates-no-reinstall)), always with `--environment`: without it the update carries the API address of your own computer, and the phones lose the API. There are no native changes.
4. **The six new flags start on.** Migration `20270102010000` switches them on, except one that ops already used and switched off, and its time is their launch date. So apply it last, right before the API goes live. To hold a feature back, switch its flag off in ops → Settings → Flags. An old customer app can't open a feedback request, and the old ops app shows the new flags by their raw names. A flag takes up to 5 minutes to arrive. Before the API goes live, check that it has `UNSUBSCRIBE_SECRET`. Until an invoice has been paid, refunded and disputed in the Paystack sandbox, keep `invoice_payments` switched off.

**Going back to the older API isn't safe in two cases, so fix forward where you can:**

- **Invoice payments.** The old code doesn't know `payments.billing_document_id` and would add an invoice payment to the balance as a top-up. First switch `invoice_payments` off. That only stops new payment pages, so wait until the open ones have settled. Refunds and chargebacks of invoice payments that settled earlier would come off the balance too, so once an invoice has been paid online, don't go back.
- **An SOS logged by phone.** It can have no driver account, and the old code can't read such a row, so the SOS list fails. Once there is one, don't go back.

**One-off: advertiser organizations.** After step 1, also run `npm run seed:advertiser-roles:prod -w web` — no migration seeds the shared starter roles (`Admin`, `Member`), and without them invites have no role to assign and admin-request approval has no role to grant. It's idempotent and the pre-org code never reads the table, so it's safe before the merge. The release scopes every campaign read by `org_id`, so right after step 2 run `npm run backfill:advertiser-orgs:prod -w api`. It gives every customer Clerk user an owner org and stamps their campaigns; anyone lazily bootstrapped between deploy and backfill has their campaigns adopted into the org they own. Until it runs, existing advertisers see an empty campaign list. It must print `WARNING: … campaigns still have no org_id` **zero** times on this first run. Don't re-run it later: once advertisers can leave their workspace to join a team, an org-less campaign can be one they deliberately left behind — and if they've since become that team's owner, a re-run would pull it into the team.

### Migration commands by environment

All database migrations live in `apps/web`, for both ORMs: Prisma (`apps/web/prisma/migrations/`, app tables in `public`) and Payload (`apps/web/migrations/`, CMS tables in `cms`). The API, ops, customer, driver and mobile apps share that database and have no migrations of their own, so there is nothing to run per app.

The environment is chosen by which secrets file you pull from Infisical (`infisical login` once per machine):

| Environment | 1. Pull secrets | 2. Prisma | 3. Payload |
|-------------|-----------------|-----------|------------|
| Dev | `npm run env:pull -w web` | `npm run db:migrate:deploy -w web` | `npm run payload:migrate -w web` |
| Staging | `npm run env:pull:staging -w web` | `npm run db:migrate:deploy -w web` | `npm run payload:migrate -w web` |
| Production | `npm run env:pull:prod -w web` | `npm run db:migrate:deploy:prod -w web` | `npm run payload:migrate:prod -w web` |

- Dev and staging both write `apps/web/.env.local`, so the same commands hit whichever one you pulled last. After migrating staging, run `npm run env:pull -w web` to point back at dev.
- Production writes `apps/web/.env.production.local` and only the `:prod` scripts read it.
- Check what is pending first: `npm run db:migrate:status -w web` (`:prod` for production) and `npm run payload -w web -- migrate:status` (dev/staging).
- Run both columns before deploying the code that needs them, and keep migrations additive.

More detail: [apps/web/prisma/README.md](../../apps/web/prisma/README.md) (Prisma) and [HELP-CMS.md](../web/HELP-CMS.md) (Payload).

Mobile apps (Android APK) are **not** deployed on Vercel — they use **EAS Build** on [expo.dev](https://expo.dev). See [Mobile distribution](#mobile-distribution-eas) below.

---

## Mobile distribution (EAS)

Android APKs for the three Expo apps (ops, customer, driver) are built and distributed via **Expo Application Services (EAS)**, not Vercel.

| App | Folder | EAS slug | Android package |
|-----|--------|----------|-----------------|
| Admobi Ops | `apps/ops-mobile` | `admobihq-ops` | `com.admobihq.ops` |
| Admobi (customer) | `apps/customer-mobile` | `admobihq-app` | `com.admobihq.app` |

**Full guide:** [MOBILE-BUILDS.md](./MOBILE-BUILDS.md)

### Build preview APK (team install)

Run from each app directory:

```powershell
cd apps\ops-mobile
npx eas-cli build -p android --profile preview

cd apps\customer-mobile
npx eas-cli build -p android --profile preview
```

Share the **APK download URL** from the EAS dashboard. Preview builds bundle JS — recipients do **not** need a dev machine running Metro.

### OTA updates (no reinstall)

After the first EAS build, configure updates once per app:

```powershell
npx eas-cli update:configure
```

Push JS-only changes to installed preview apps:

```powershell
npx eas-cli update --channel preview --environment preview --message "Describe change"
```

Native changes (new Expo plugins, permissions, `runtimeVersion` bump) require a new `eas build`.

### Mobile env vars (Infisical → EAS)

| Variable | Ops | Customer | Notes |
|----------|-----|----------|-------|
| `EXPO_PUBLIC_API_URL` | ✓ | ✓ | Inlined at EAS build; set in EAS project env or build from pulled `.env.local` |
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | ✓ | — | Ops staff auth |
| `EXPO_PUBLIC_OPS_URL` | Optional | Optional | Cross-links |

For EAS Build, configure **preview** (and **production**) environment variables in the [Expo dashboard](https://expo.dev) per project, or ensure secrets are present in the uploaded archive via Infisical pull before building.

### Signing

First Android build generates a **keystore stored on Expo** (remote credentials). Keep the Expo org/account access — it controls signing for all future APK updates.

---

## Smoke tests

### Web production

- [ ] `/`, `/blog`, `/help` load
- [ ] `/admin` login works
- [ ] Form POST to `api.admobihq.com/v1/public/leads` persists data

### API production

- [ ] `GET /v1/health` returns `{ ok: true }`
- [ ] Public form POST to `/v1/public/waitlist` works with CORS from web origin
- [ ] Authenticated `GET /v1/leads` returns 401 without token

### Ops production

- [ ] Sign in with `@admobihq.com` at `ops.admobihq.com`
- [ ] Overview KPIs and charts load
- [ ] CRUD on one entity (e.g. leads)
- [ ] CMS link opens `{NEXT_PUBLIC_WEB_URL}/admin`

### App production

- [ ] Sidebar shell loads at `app.admobihq.com`
- [ ] Overview, Campaigns, Map, Settings load; `/reports` is still Coming soon
- [ ] `/deliveries` redirects to `/` while the `deliveries` platform flag is off
- [ ] `GET /api/health` returns `{ ok: true }`

### Driver production

- [ ] Sidebar shell loads at `driver.admobihq.com`
- [ ] Routes `/`, `/routes`, `/payouts`, `/settings` render (Earnings, Routes, Payouts, Settings)
- [ ] `/deliveries` redirects to `/` while the `deliveries` platform flag is off
- [ ] Toggling the `deliveries` flag in ops (`/settings`) surfaces the Deliveries tab within ~5 minutes, no redeploy
- [ ] `GET /api/health` returns `{ ok: true, service: "admobi-driver" }`

### Mobile (preview APK)

After a new EAS preview build or OTA update:

- [ ] Ops APK installs and Clerk sign-in works against production/staging API
- [ ] Customer APK installs and opens without Metro
- [ ] Driver APK installs and opens without Metro
- [ ] Admobi splash and launcher icon show correctly (not Expo Go defaults)
- [ ] OTA: push `eas update --channel preview --environment preview`, reopen app, change is visible

See [MOBILE-BUILDS.md](./MOBILE-BUILDS.md).

### Staging

Use the checklist in [Staging smoke test](#staging-smoke-test). Against the **dev Neon** currently wired to Preview (not production). Verify staging returns `X-Robots-Tag: noindex` and does not generate a public sitemap.

---

## Manual checklist (your action)

Use this when going live:

- [ ] **Vercel:** Five projects configured (`apps/web`, `apps/api`, `apps/ops`, `apps/customer-web`, `apps/driver-web`) with domains above
- [ ] **Infisical:** `staging` + `prod` envs synced to all five Vercel projects
- [ ] **Clerk:** Ops + API URLs in allowed origins; live keys in prod
- [ ] **Neon:** all additive SQL scripts applied on **every** environment's database (**not** `db:push` — see the warning above; nothing propagates automatically between environments), in order:
  - `npm run db:ops-schema -w web`
  - `npm run db:support-schema -w web`
  - `npm run db:announcements-soft-delete -w web`
  - `npm run db:announcements-image -w web`
  - `npm run db:audit-fixes -w web`
  - `npm run db:platform-flags -w web`
  - `npm run db:driver-push-and-targeting -w web`
  - `npm run db:campaigns -w web` (or `db:campaigns:prod` against production Infisical / Neon)
- [ ] **Cloudinary:** `CLOUDINARY_URL` is load-bearing for driver documents **and** campaign creatives (`apps/api/lib/storage/private-media.ts`)
- [ ] **GitHub:** Clerk + URL secrets added for CI
- [ ] **Expo / EAS:** Logged in; all three mobile projects linked (`admobihq-ops`, `admobihq-app`, `admobihq-driver`); preview APKs built for team testing (`eas build --profile preview --environment preview` — never omit `--environment preview` or the builder's LAN IP gets baked in)

---

## Troubleshooting

### `500: MIDDLEWARE_INVOCATION_FAILED` on `ops.admobihq.com`

This almost always means **Clerk env vars are missing or wrong on the ops Vercel project** (not the web project).

1. **Vercel → ops project → Settings → Environment Variables**
   - `CLERK_SECRET_KEY` — full key (`sk_test_...` or `sk_live_...`), **not truncated**
   - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` — matching pair (`pk_test_...` or `pk_live_...`)
   - Enable for **Production** (and Preview if using staging)

2. **Redeploy** after saving env vars (Deployments → … → Redeploy).

3. **Clerk Dashboard** → your app → **Domains** — add `https://ops.admobihq.com`.

4. Confirm **Root Directory** is `apps/ops`, not `apps/web` (web on this domain would show marketing, not this error).

5. Local check:
   ```bash
   npm run env:check -w ops
   ```

If keys are correct locally but prod fails, re-copy from [Clerk API keys](https://dashboard.clerk.com/last-active?path=api-keys) into Infisical prod → Vercel sync.

### `ERR_REQUIRE_ESM` / 500 on `/`, `/sign-in`, favicon

Vercel’s Node launcher uses `require()` on `.next/server/**/*.js`. If `apps/ops/package.json` has `"type": "module"`, those files are treated as ESM and every page 500s after Clerk auth works.

**Fix (in repo):** ops must **not** use `"type": "module"` and should build with `next build --webpack` (same as web). Redeploy the ops Vercel project after merging.

Symptoms: signup works in Clerk UI, then “This page couldn’t load” / server error on redirect to `/` or `/sign-in`.

---

## Out of scope (future)

- `cms.admobihq.com` — add as alternate domain on the web Vercel project
- GitHub Actions → Vercel deploy job (Vercel Git integration is sufficient)
- Separate Clerk production application for **ops vs customer app** (optional hardening)
