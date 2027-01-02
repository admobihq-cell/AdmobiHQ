# Driver apps (`apps/driver-web` + `apps/driver-mobile`)

Driver product at **`driver.admobihq.com`** and the Expo twin. Auth: [AUTH.md](../shared/AUTH.md). Roadmap (earnings vs telemetry): [ROADMAP.md](../shared/ROADMAP.md) §3.

**Deployment:** [DEPLOYMENT.md](../shared/DEPLOYMENT.md) · **Local dev:** [DEV-SETUP.md](../shared/DEV-SETUP.md) · **APK / OTA:** [MOBILE-BUILDS.md](../shared/MOBILE-BUILDS.md)

Honest placeholders stay labeled illustrative until telemetry can back earnings (PRODUCT.md *placeholder honesty*).

## URLs

| Surface | Production | Staging | Local |
|---------|------------|---------|-------|
| Driver web | `https://driver.admobihq.com` | `https://driver.staging.admobihq.com` | `:3004` |
| Driver mobile | EAS preview/production | — | Expo Metro `:8083` |
| Business API | `https://api.admobihq.com` | `https://api.staging.admobihq.com` | `:3003` |

## Driver web (`apps/driver-web`)

Vercel project root `apps/driver-web`, include-files-outside-root on. Smoke: `GET /api/health`.

| Tab | Route | Status |
|-----|-------|--------|
| **Dashboard** (home) | `/` | Full-width dashboard built from the shared `@workspace/ui` dashboard kit (same as customer-web and ops). Greeting with **Get help** / **Earnings** buttons, then `DashboardToolbar` (7D/30D/90D/All/custom) with a "Sample screen data" pill. An `AlertStrip` appears for a failed/reversed payout ("Check payout details") or a missing payout destination. Then a hero for **screen-on time** (delta vs previous period, sparkline) beside a 4-cell KPI strip (ads shown, distance, days worked, hours a day); **Screen time by day** chart beside the real **Latest payout** card (`components/overview/latest-payout-card.tsx`: amount, status pill, Saved/Sending/Paid stage bar, masked destination via `payoutDestinationLabel`, paid-this-year / on-its-way); **Top areas**, **Best times to drive** (the top three weekday + time slots in words, e.g. "Friday, 6–9 pm") and real **Updates** (newest 5 notifications, same cache as the bell). Screen, distance, play and area figures come from `packages/ops-contracts/src/driver-sample.ts` (seeded by day, so stable) and every one carries a "Sample" tag until telemetry exists |
| **Earnings** | `/earnings` | **All real.** KPI strip (paid this calendar year, on its way, last payout, paid-to destination with a change link), **Payouts by month** (stacked paid / on its way, last 12 months with a payout) beside the Latest payout card, then a **Payout history** `LedgerCard` with All / Paid / On its way / Problems filters and CSV download; failed/reversed amounts are struck through. Load failures show an `AlertStrip` with Try again |
| **Reports** | `/reports` | Printable summary for This week / Last week / This month / Last month (Monday-first weeks, Nairobi days): KPI strip of logged-in, driving and screen-on hours, distance, days worked and ads shown; a **Your hours** card comparing the three (logged ≥ driving ≥ screen on); a real **Pay** card (settled payouts paid inside the period, and the month's payout with its status); a **Day by day** table. **Download CSV** and **Print or save PDF** (`window.print()`; the sidebar, header, bottom tabs and SOS button are `print:hidden`). Hours, distance and ads are Sample (`packages/ops-contracts/src/driver-sample.ts`) until screen telemetry and shift tracking exist |
| **Routes** | `/routes` | Full-bleed `MapCanvas` (shared with customer and ops maps); the rail ranks areas by screen-on hours for the last 7 days from the same `packages/ops-contracts/src/driver-sample.ts` the dashboard opens on, each row Sample-tagged |
| **Payouts** | `/payouts` | Redirects to Earnings, where payouts now live. Hidden from the nav |
| **Deliveries** | `/deliveries` | Preview in the dashboard kit: KPI strip (sample jobs near you and average fee; real zero completed / earned), a Sample-tagged jobs table with disabled Accept, and an empty job history. **Only when** the `deliveries` platform flag is on |
| **SOS** | `/sos`, `/sos/[id]` | Safety incident report + tracking. Reachable from a red FAB on every page — **not** flag-gated |
| **Settings** | `/settings/*` | Profile, account, **Notifications** (`/settings/notifications`: phone and email choices for each optional message), preferences, **Your data** (`/settings/data`: toggle sections and download the personal data export PDF, request deletion, or **Delete account** via `DELETE /v1/driver/privacy/account` (type `DELETE` to confirm; both download and delete open Clerk's identity check first); see [DATA-PROTECTION.md](../shared/DATA-PROTECTION.md)), tour (searchable chapters, completion saved on the account; see [PRODUCT-TOUR.md](../shared/PRODUCT-TOUR.md)), support (`?category=&subject=` pre-fill the form; the **Your data** card offers export and a deletion request) |
| **Auth** | `/auth/login`, `/auth/signup` | Clerk (email code + Google), always on |

Below `md` the sidebar collapses to its sheet and a **bottom tab bar** (Home, Earnings, Routes, Support) takes over, matching the native app; the SOS FAB sits above it.

Profile-setup (web + mobile) writes `DriverProfile` + `DriverDocument` via `/v1/driver/*`. Ops reviews at `/driver-applications`. The CRM `Driver` marketing table is a different model and is **not** joined yet.

### Search (⌘K)

The header **Search** button (or ⌘K / Ctrl+K) opens the command palette: recent picks, pages, quick actions (SOS, contact support, payouts, switch theme), and the driver's own payouts, support cases, SOS reports, documents and notifications from `GET /v1/driver/search`. `#42` jumps to that payout, case or SOS report; `adm-payout-…` finds a payout by its transfer reference.

### Dashboard charts

- **Dashboard:** has **Days on the road**, an activity grid of screen-on hours per day (darker means more; days with no data stay empty), with the takeaway "You drove N of the last M days".
- **Earnings:** **Payouts by month** is stacked columns (Paid, On its way).

### Env (Infisical)

| Variable | Notes |
|----------|-------|
| `NEXT_PUBLIC_DRIVER_URL` | `http://localhost:3004` / staging / prod |
| `NEXT_PUBLIC_API_URL` | Business API |
| `NEXT_PUBLIC_WEB_URL`, `NEXT_PUBLIC_APP_URL` | Optional cross-links |
| `NEXT_PUBLIC_DRIVER_CLERK_PUBLISHABLE_KEY`, `DRIVER_CLERK_SECRET_KEY`, `CLERK_ENCRYPTION_KEY` | Required |

## Driver mobile (`apps/driver-mobile`)

| Setting | Value |
|---------|-------|
| Expo dev port | **`:8083`** |
| App name / slug / scheme | `Admobi Driver` / `admobihq-driver` / `admobihq-driver` |
| EAS | `@admobimedia/admobihq-driver` (`projectId` in `app.json`) |

The app follows the approved mobile design (ink on ivory, terracotta only for money) and is built from
`@workspace/mobile-ui`, like the advertiser app. Screens use the same paths as driver-web, so a search
result, a notification or a shared link opens the same thing in both.

| Screen | Route | What it does |
|--------|-------|--------------|
| **Home** (tab) | `/` | Answers "where is my money?": the newest payout as Saved / Sending / Paid on the terracotta band, a light band with the next step when it failed or was reversed, and three numbered steps before the first payout. Then the newest three payouts and the latest unread announcement |
| **Earnings** (tab) | `/earnings` | A warning with **Check payout details** when the payout that matters now failed or was reversed (the same rule as Home). Paid this year, on its way, the last payout and its date, a bar per month (`payoutMonthBars`, best month in ink), and the history filtered by All / Paid / On its way / Didn't go through. **Download as CSV** shares the payouts shown, in the web's columns. A payout opens a sheet with its steps, reference and **Ask about this payout** (a support request already filled in). `/payouts` redirects here |
| **Routes** (tab) | `/routes` | Map plus the areas ranked by hours. Sample figures from `@workspace/ops-contracts/driver-sample`, the same as driver-web. Moves to a Home button when Deliveries takes its tab |
| **Account** (tab) | `/settings` | Verification status, where payouts go, and every settings screen, help, legal document and sign out |
| Reports | `/reports` | Same periods and figures as driver-web (`driver-reports`), with logged-in and driving hours on each day, shared as a PDF (`driverReportHtml` printed on the phone with `expo-print`) or a spreadsheet |
| Payout details | `/settings/payout`, `/settings/change-payout` | An approved driver changes them here after confirming it's them (`PATCH /v1/driver/payout-details`), so a stolen phone can't redirect a payout. Before approval they're part of the application, and while it's being checked they're locked |
| Personal info, Verification and documents | `/settings/profile`, `/settings/account` | Tap a document to see it full size (with retry). Profile shows "Member since". Read-only once approved: the API only accepts profile changes in `draft`, `changes_requested` or `rejected`. ID and KRA PIN show their last four characters. Document pictures are never saved on the phone |
| Sign-in and security, Preferences, Your data | `/settings/security`, `/settings/preferences`, `/settings/data` | Devices; appearance, and a phone and an email switch for each optional message (`/v1/driver/notification-preferences`); data download (PDF, after an emailed code) with a history saying who downloaded, correction and account deletion |
| Getting verified | `/profile-setup/*` | Three steps: about you, how you're paid, check and send. When the team sends it back, their reason is on every step. Until approval, Home, Earnings, Routes, Deliveries and Reports show the status instead, with Search and Updates in the header (`with-profile-gate.tsx`) |
| Help | `/settings/support`, `/new`, `/[id]` | Requests, a new one (topics include General), and the conversation with its category and opened date. Requests opened on the web work too, through the account's own session |
| Updates | `/notifications` | Announcements and account updates (payouts, application, SOS, support replies) in one list, filtered by All / Unread / kind. **Show older updates** pages both feeds (`lib/use-driver-inbox.ts`, `mergeFeeds` in `@workspace/ops-contracts/inbox-feed`). A tap marks it read and opens the screen it is about; the dot on the right switches one update between read and unread |
| SOS | `/sos`, `/sos/[id]` | A resolved report shows how it was resolved. See [SAFETY-SOS.md](../shared/SAFETY-SOS.md) |
| Deliveries (tab, behind the flag) | `/deliveries` | A preview like the web's: four figures, sample jobs with time window and distance (`SAMPLE_DELIVERY_JOBS` in `driver-sample`), and an empty job history |
| Search | `/search` | `GET /v1/driver/search`: payouts, support, SOS, documents and updates. Shortcuts (SOS, Updates, security, preferences, Your data and the main screens) and actions (contact support, light or dark) match as you type; before approval the screens that only show the status are left out |
| Legal | `/legal/[doc]` | Privacy policy and terms, readable before signing in |
| Product tour | `/tour` | Opened from Account. A short tour plays once by itself on Home after approval; this replays it and has a guide for each other task. When you move or rename something a chapter describes, update `lib/tour-chapters.ts` and keep its `TourTarget`. See [PRODUCT-TOUR.md](../shared/PRODUCT-TOUR.md#phone-apps) |

The red **SOS** button (a siren over the word, `components/sos/siren-icon.tsx`) is mounted once in `app/_layout.tsx`. It only navigates, so a pocket-tap never
files a report. It hides where it would cover a form or a reply box (`HIDDEN_PREFIXES` in
`components/sos/sos-fab.tsx`); Account lists SOS too.

**Live:** `components/live-updates.tsx` listens to `/v1/driver/live` while the app is open and refreshes
what each event names (`driverKeysForEvent`). A tapped push opens its `data.href`, also from a cold start.
The phone asks to allow notifications after the driver signs in, never over the introduction or the sign-in screens.

Drivers get a push for payouts, application decisions, SOS updates and support replies (`notifyDriver` in
`apps/api/lib/driver/notify-driver.ts`).

**Looking at screens without a backend** (dev builds only): `EXPO_PUBLIC_DESIGN_PREVIEW` set to `sending`,
`paid`, `problem` or `empty` fakes the data in `lib/design-preview.ts`. Set to `1` it only skips sign-in, so
the app can be pointed at a stub API.

```bash
npm run env:pull -w driver-mobile
npm run dev:mobile:driver          # Metro :8083, cleared cache
```

The eye beside the main amount hides every amount in the app. See [Hiding amounts](../shared/HIDDEN-AMOUNTS.md).

While our API is down, the app shows what it saved and greys the buttons that send something. See [When Admobi can't be reached](../shared/API-DOWN.md).

### Signing in and forms

Google opens as an account picker over the app once its client IDs are set, and in the browser until
then: [AUTH.md](../shared/AUTH.md#google-on-phones). Closing Google returns to the form without an error.
The form stays up until Home replaces it, whether they came by Google or by email: `AuthGate` keeps the navigator mounted
once a screen has been shown, because Clerk reports "not loaded" for a moment whenever the session changes. Google's way
back, `admobihq-driver://sso-callback`, is a signal and not a screen (`app/+native-intent.ts`).

Payouts, reports and updates are filtered with the shared dropdown, `SelectChip` in `packages/mobile-ui`.

The first screen offers Google or email. An address we don't know goes on to create an account.

Forms sit in `Screen` from `@workspace/mobile-ui`, which keeps the field in use and the footer button above
the keyboard (`react-native-keyboard-controller`), because Android no longer shrinks the window for the keyboard.

### Persisted query cache

`app/_layout.tsx` wraps the app in `PersistQueryClientProvider`, writing the
TanStack Query cache to MMKV (24h `maxAge`, busted by `QUERY_CACHE_BUSTER` in
`lib/query-client.ts`). The persister serialises with JSON, so **anything a
`queryFn` returns must be JSON-safe**. A `Date` comes back as a string and a
method comes back as `undefined`, and the screen throws
`TypeError: undefined is not a function` on the render that reads it — after a
relaunch only, which makes it look unrelated to the query.

A query that must hold non-serialisable values opts out:

```ts
useQuery({
  queryKey: ["driver-sessions", user?.id],
  queryFn: /* rows holding a Date + a live Clerk revoke() */,
  meta: { persist: false },
})
```

`keepSaved` (`@workspace/ops-contracts/saved-queries`) honours that flag, and keeps the last figures when a refresh fails.
Bump `QUERY_CACHE_BUSTER` whenever a cached shape changes, so devices already
holding a bad entry drop it on next launch.

## When a driver's account is restricted

Both apps read `GET /v1/driver/account-status`, and again when a request answers `403` with `code: "account_restricted"`. A banned or suspended driver sees "Your account is restricted" with Admobi's message and the end date if there is one. They can still open support, payouts, notifications, their message choices and their data (download or delete); the restricted screen has a button for each. Once it is lifted the app opens by itself, without signing in again.

- **SOS is always there.** The screen starts with an SOS button, `/sos` opens without any banner in the way, and the phone's Help and Your data screens carry an SOS row. None of it waits for the status.
- **SOS needs an account.** A ban signs the driver out (unless they have an open SOS), so both sign-in screens carry one line with a link that calls 999.
- **A `503` or a lost connection is not a restriction**, so it never closes the app.
- **A payout hold isn't shown** to the driver.

The open pages are listed in `apps/driver-web/components/shell/account-gate.tsx` and `apps/driver-mobile/components/account-gate.tsx`.

## Deliveries placeholders + the platform flag

Deliveries ships as **placeholder screens behind one ops-controlled platform flag** — visible for demos, hidden otherwise, no redeploy. Distinct from a future per-driver `delivers` opt-in.

| Surface | Route | When flag is off |
|---------|-------|------------------|
| `apps/customer-web` | `(shell)/deliveries` | Redirects to `/` |
| `apps/driver-web` | `(shell)/deliveries` | Redirects to `/` |
| `apps/driver-mobile` | Deliveries tab | Tab hidden |

### Flag storage and API

- **Prisma:** `PlatformFlag` (`key` PK, `enabled`, …) in [schema.prisma](../../apps/web/prisma/schema.prisma), seeded `deliveries: false`. Additive SQL: `npm run db:platform-flags -w web`. **Not** `prisma db push` (would drop Payload tables).
- **Read:** [`GET /v1/public/config`](../../apps/api/app/v1/public/config/route.ts) — `{ flags: { deliveries: boolean } }`. Next.js: `revalidate: 300` (API also caches 5 minutes in-memory and via `s-maxage=300`). Expo: fetch on launch and AppState foreground.
- **Write:** [`GET/PATCH /v1/flags`](../../apps/api/app/v1/flags/route.ts) — ops JWT, audit entity `platform_flag`.
- Ops web: Settings → Flags. Ops mobile: Settings. Contracts in `@workspace/ops-contracts`; client in `@workspace/ops-api-client`.

## What is still out of scope

- **Computed earnings** — per-hour / per-km / revenue-share pay needs telemetry (`Device`, `EarningsLedger`); today ops types each driver's monthly amount ([ROADMAP.md](../shared/ROADMAP.md) milestones 5–6).
- **Payouts** are sent by ops through Paystack Transfers to the M-Pesa number or bank account on the profile. The driver gets a push and inbox notice when a payout is sent or fails, an email with the month, amount and reference when it is sent (once per transfer; a failed email is tried again that night, if the payout is less than 24 hours old), and a notice (plus email) whenever their payout details change. An approved driver changes them under **Settings → Account status → View your submitted information** (or in the phone app) after confirming it's them. The change also applies to payouts saved but not sent yet, so ops sees "Payout details changed 12 Dec" beside those for 30 days. The bank field is a picker fed by `GET /v1/driver/payout-banks` (Paystack's Kenyan bank list), which stores the bank code with the name.
- **CRM join** — `DriverProfile.clerk_user_id` is not linked to the marketing `Driver` row.
- **Real deliveries** — dispatch, job assignment, proof-of-delivery, and per-driver `delivers`.

## Live updates (driver web)

`LiveUpdates` in the shell holds the `/v1/driver/live` stream ([API.md](../api/API.md#live-updates-sse)). Application decisions, SOS acknowledgements and payout results refresh their screens and show a toast without a reload. Because verification status is server-rendered and cached for five minutes, an application event also expires that driver's cached profile. The phone app listens to the same stream (`components/live-updates.tsx`, see [Driver mobile](#driver-mobile-appsdriver-mobile)).
