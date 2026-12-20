# Admobi — Architecture

How the codebase is laid out, what each part does, and how to extend it without drifting.

## 1. What this is

Admobi sells **LED taxi-top advertising in Kenya** — geotargeted, schedule-flexible. The product story and brand voice live in [PRODUCT.md](../../PRODUCT.md). The visual system lives in [DESIGN.md](../../DESIGN.md). This monorepo hosts the **marketing site**, **business API**, **internal ops console**, **customer web app**, **driver web app**, **ops mobile**, **customer mobile**, and **driver mobile**. Deploy domains: [DEPLOYMENT.md](./DEPLOYMENT.md). Auth, Clerk instances, organizations and roles: [AUTH.md](./AUTH.md). Security controls, layer by layer: [SECURITY.md](./SECURITY.md). Actor-by-actor product roadmap (what each app becomes, and why): [ROADMAP.md](./ROADMAP.md), [DRIVER-APP.md](../driver/DRIVER-APP.md).

## 2. Stack at a glance

- **Next.js 16.2** (App Router, webpack dev by default; Turbopack optional) — [apps/web/package.json](../../apps/web/package.json)
- **React 19.2** — server components by default, `"use client"` opt-in
- **TypeScript 5.9** — strict, NodeNext at the base, Bundler resolution for Next
- **Tailwind v4** (`@tailwindcss/postcss`) — config-less, all tokens in CSS
- **Turborepo 2.9** — task orchestration across the workspace
- **npm workspaces** (npm 11) — package linking; no pnpm
- **Geist + Geist Mono** via `next/font/google` — wired in [apps/web/app/(marketing)/layout.tsx](../../apps/web/app/(marketing)/layout.tsx)
- **react-hook-form + zod** — every form on the site
- **Radix Slot + class-variance-authority** — primitive composition pattern in `@workspace/ui`
- **next-themes** — light/dark mode toggle
- **Node ≥ 22** (engines pin; CI uses Node 22)

## 3. Repo layout

```
.
├── apps/
│   ├── web/                         Marketing site + Payload CMS (:3000)
│   ├── api/                         Business REST API (:3003)
│   ├── ops/                         Internal ops console UI (:3001, Clerk)
│   ├── customer-web/                Advertiser web app (:3002)
│   ├── driver-web/                  Driver web app (:3004)
│   ├── ops-mobile/                  Expo ops mobile app
│   ├── customer-mobile/             Expo customer app (Clerk, flag-gated)
│   └── driver-mobile/               Expo driver app (Clerk, flag-gated)
├── packages/
│   ├── ui/                          Shared UI primitives + design tokens + mapcn
│   ├── geo/                         Nairobi map fixtures (corridors, coverage, plays)
│   ├── ops-api-client/              Typed client for /v1 admin + public API
│   ├── ops-contracts/               Shared Zod schemas and DTOs
│   ├── ops-queries/                 SQL for ops finance, dashboards and the attention queue (ops web and the API)
│   ├── mobile-charts/               Charts and dashboard pieces for the Expo apps (react-native-svg)
│   ├── query-client/               Shared TanStack Query client + provider
│   ├── sentry-config/               Shared Sentry init helpers
│   ├── vitest-config/               Shared Vitest config
│   ├── eslint-config/               Flat-config ESLint presets
│   └── typescript-config/           Base and Next-flavoured tsconfigs
├── .agents/
│   └── skills/                      Agent skill bundles (impeccable, others)
├── docs/                            Architecture, deployment, CMS guides
├── .github/
│   └── workflows/                   CI: PR checks + merge-to-main
├── PRODUCT.md                       Brand, audience, anti-references
├── DESIGN.md                        Visual system, tokens, anti-patterns
├── turbo.json                       Task graph
├── package.json                     Workspace root, npm scripts
├── tsconfig.json                    Extends @workspace/typescript-config/base
├── .eslintrc.js                     Root ignore patterns only
└── .prettierrc                      Prettier + tailwind plugin
```

### Apps summary

| App | Path | Role |
|-----|------|------|
| **Web** | `apps/web` | Public marketing, Payload CMS at `/admin` |
| **API** | `apps/api` | Business REST at `api.admobihq.com` — public forms + ops CRUD |
| **Ops** | `apps/ops` | Staff console UI at `ops.admobihq.com` — calls API, Clerk `@admobihq.com` |
| **App** | `apps/customer-web` | Customer product at `app.admobihq.com` — campaigns (demo data), Map, support; Clerk flag-gated. See [APP.md](../customer/APP.md) |
| **Driver web** | `apps/driver-web` | Driver product at `driver.admobihq.com` — earnings/routes UI, profile-setup, flag-gated Deliveries |
| **Ops mobile** | `apps/ops-mobile` | Expo app for ops staff — calls API with Clerk JWT (always on). See [MOBILE-OPS.md](../ops/MOBILE-OPS.md) |
| **Customer mobile** | `apps/customer-mobile` | Expo customer app — Clerk sign-in flag-gated; Map tab with MapLibre. See [APP-MOBILE.md](../customer/APP-MOBILE.md) |
| **Driver mobile** | `apps/driver-mobile` | Expo driver app — Clerk sign-in flag-gated; same tab set as driver-web. See [DRIVER-APP.md](../driver/DRIVER-APP.md) |

See [API.md](../api/API.md), [OPS-ADMIN.md](../ops/OPS-ADMIN.md), [APP.md](../customer/APP.md), [APP-MOBILE.md](../customer/APP-MOBILE.md), [DRIVER-APP.md](../driver/DRIVER-APP.md), [MOBILE-OPS.md](../ops/MOBILE-OPS.md), [MOBILE-BUILDS.md](./MOBILE-BUILDS.md), and [DEPLOYMENT.md](./DEPLOYMENT.md).

Workspaces are declared in [package.json](../../package.json):

```json
"workspaces": ["apps/*", "packages/*"]
```

## 4. The web app — `apps/web/`

### 4.1 Routing

App Router. Marketing pages live in a route group that **is** the marketing shell (there is no root `app/layout.tsx` and no `app/page.tsx` outside the group):

- [`app/(marketing)/`](../../apps/web/app/(marketing)/) — [`layout.tsx`](../../apps/web/app/(marketing)/layout.tsx) wraps every public page with `ThemeProvider`, `<SiteHeader />`, `<SiteFooter />`, and `<WhatsappFab />`. Pages under it:
  - `/` — landing page (`page.tsx` in this group). Renders [`<LandingPage />`](../../apps/web/components/landing/landing-page.tsx)
  - `/drivers` — driver onboarding form
  - `/media-kit` — media kit request form
  - `/partner-fleet` — fleet partner inquiry form
  - `/products-solutions` — static product showcase. The hero is scroll-morphed in pure CSS (`.hero-morph` in `packages/ui/src/styles/globals.css`): it pins under the sticky header, then over `--hero-travel` (50dvh) of scroll clips to an inset rounded card with the footer's inset and radius while its photo settles from a 1.1 zoom. `--hero-top` must match the header height (4rem, 5rem from `xl`). Browsers without `animation-timeline: scroll()` and reduced-motion users get a plain full-bleed hero (no spacer, no pinning). Taxi-top and bike-box demos are in `products-solutions/screens.tsx`; they rotate the ops map's made-up ads (`DEMO_ADS` in `@workspace/ops-contracts`) with their videos, laid out like the ops `AdScreen`. The six videos the loop uses are copied into `apps/web/public/demo-fleet/ads/` (about 9 MB); add the file there too if you add an ad to the loop. Videos mount only once the screens come near view, and don't autoplay under reduced motion. A creative-services section (`#creative`) offers to design ads for advertisers without a designer (fee depends on the visuals and the brief, quoted first); its button links to `/start-campaign?creative=needs_design`, and the form preselects any valid `creative` value (`CREATIVE_STATUS`) on load. The taxi-top block (styled after somo.world's product pages) shows `public/products/taxi-top-unit.png`, one keyed frame of `public/videos/car-hero-screen-greenscreen.mp4` (strict key above the wheels so the tinted glass stays solid), with the live LED panel laid over its roof screen at `ROOF_SCREEN` in `screens.tsx`; re-measure that box if the PNG is regenerated. Under it, `TargetingScreens` (after fireflyon.com's trigger trio) shows three small taxi-top units, by place, by time of day and by date, each playing a demo ad whose copy fits that targeting. Only targeting Admobi sells goes there: there are no weather- or live-data-triggered creatives. The homepage's `ServicesSection` (`components/landing/services-section.tsx`, right after the hero) is a row of four cards that deep-link into this page (`#taxi-top`, `#delivery-bike`, `#creative`, `#targeting`). From `lg` the hovered or focused card grows (`flex-grow` 1 to 1.9) and reveals its one-line description; the taxi card reuses `PanelFace`/`AdCreative` from `screens.tsx` on the keyed car. Keep those ids stable.
  - `/product-demo` — in-browser product demo
  - `/start-campaign` — campaign brief form. Like the partner-fleet and driver forms, its dropdowns use `FormSelect` (`components/forms/form-select.tsx`, the `@workspace/ui` `Select` wired to react-hook-form), not a native `<select>`, whose OS-drawn option list was unreadable in dark mode
  - `/pricing` — pricing + campaign cost simulators (taxi-top and bike). **Get this confirmed** (`components/pricing/confirm-estimate.tsx`) links to `/start-campaign` with the estimate in the query string (`lib/estimate-handoff.ts`): the form preselects the format, maps days to a duration and the total to a budget band, and puts a one-line breakdown in the brief, so the lead reaching ops carries the quote. A secondary link sends the same breakdown to the Admobi WhatsApp number
  - `/blog`, `/blog/[slug]` — blog (Payload CMS, ISR)
  - `/case-studies`, `/case-studies/[slug]` — case studies (Payload CMS, ISR). Linked from the header and footer only once a story is published; see [CASE-STUDIES.md](./CASE-STUDIES.md)
  - `/help`, `/help/[slug]`, `/help/contact` — help center (Payload CMS, ISR)
  - `/privacy`, `/terms` — legal
  - `/design-system` — internal token/component reference (noindex)

- [`app/(payload)/`](../../apps/web/app/(payload)/) — Payload admin and REST API (not wrapped by marketing header):
  - `/admin` — content admin UI
  - `/api/*` — Payload REST handlers only (CMS content)

Help, blog and case study content are defined in [`apps/web/collections/`](../../apps/web/collections) and fetched via [`lib/payload/`](../../apps/web/lib/payload). **Prisma** owns leads, drivers, and fleet data; **Payload** is CMS-only. Business form POST handlers live in [`apps/api`](../../apps/api) — see [API.md](../api/API.md) and [DATA-LAYER.md](./DATA-LAYER.md).

Every page is either fully static (SSR/SSG) or a client component for forms. Help, blog, and the marketing layout use ISR (`export const revalidate = 86400` — a numeric literal; Next.js cannot statically analyze an imported constant). Cache TTLs in query helpers use `MARKETING_REVALIDATE_SECONDS` in [`lib/seo/isr.ts`](../../apps/web/lib/seo/isr.ts). CMS publish hooks call `revalidateTag` / `revalidatePath` so live pages update without waiting for the 24h fallback. Form API routes are server-rendered on demand.

Favicon, Apple icon, OG image, and `/logo` are **static PNGs** (`app/icon.png`, `app/apple-icon.png`, `app/opengraph-image.png`, `public/logo.png` rewritten from `/logo`). Do not reintroduce `ImageResponse` / Satori route handlers — they burn Fluid CPU on every crawler hit. Regenerate with `npm run brand:icons`.

### 4.2 Marketing layout

[`app/(marketing)/layout.tsx`](../../apps/web/app/(marketing)/layout.tsx) wraps every public marketing route. It:

1. Loads the Geist + Geist Mono fonts and assigns them to `--font-sans` / `--font-mono` CSS variables.
2. Imports the global stylesheet from `@workspace/ui/globals.css` (which re-exports [packages/ui/src/styles/globals.css](../../packages/ui/src/styles/globals.css)).
3. Wraps children in `<ThemeProvider>` and mounts `<SiteHeader />`, `<SiteFooter />`, and `<WhatsappFab />`. Header blog teasers come from `unstable_cache` (tag `marketing-header-posts`), not a fresh Payload query on every request.
4. Sets `<html lang="en">` and global metadata (title template, OG defaults, `locale: "en_KE"`).

[`middleware.ts`](../../apps/web/middleware.ts) runs on **Edge** and 404s scanner/probe paths (`lib/seo/bot-probes.ts`) without invoking Node, Payload, or Neon. The matcher **excludes** `/admin` and `/api` so Payload's admin UI and REST/server functions are not cloned through Edge. [`global-not-found.tsx`](../../apps/web/app/global-not-found.tsx) is a static 404 — no `cookies()`, no CMS. Payload is cached per Fluid isolate in [`get-payload.ts`](../../apps/web/lib/payload/get-payload.ts).

Payload routes use a separate root layout under `app/(payload)/`.

### 4.3 Business API (`apps/api`)

Marketing forms and ops admin CRUD are served by the dedicated API app — not from `apps/web` or `apps/ops`.

| Route | Purpose | Auth |
|-------|---------|------|
| `GET /v1/public/config` | Platform flags (`deliveries`, …) | Public (CDN + in-memory cache, 5 min) |
| `POST /v1/public/leads` | Campaign + fleet partner forms | Public (CORS) |
| `POST /v1/public/drivers` | Driver enrollment | Public |
| `POST /v1/public/waitlist` | Waitlist signup | Public |
| `POST /v1/public/media-kit` | Media kit request | Public |
| `/v1/leads`, `/v1/fleet`, `/v1/drivers`, `/v1/waitlist`, `/v1/media-kit` | Ops CRUD (+ `[id]`, `bulk`) | Ops Clerk JWT |
| `/v1/customer/*`, `/v1/driver/*` | Advertiser inboxes; driver profile/docs/notifications | Customer / driver Clerk JWT |
| `GET /v1/stats` | Dashboard metrics | Ops Clerk JWT |
| `GET /v1/health` | Smoke test | Public |

Full map: [API.md](../api/API.md). Auth modules: [AUTH.md](./AUTH.md).

Clients use [`@workspace/ops-api-client`](../../packages/ops-api-client/src/index.ts):

- Web forms: `publicApiUrl("/leads")` etc.
- Ops + mobile: `createOpsClient({ baseUrl: getApiBaseUrl(), getToken })`

Email (Resend) runs in the API app after public form POSTs. Full reference: [API.md](../api/API.md).

**Live updates.** The API publishes small "this changed" events (topic and ids only) to Upstash Redis pub/sub, and the advertiser and ops web apps hold an SSE stream (`/v1/customer/live`, `/v1/ops/live`) that triggers a refetch plus a toast. It is deliberately not polling: Neon (free plan) bills compute wake time, and polling more often than every 5 minutes, or holding a LISTEN connection, would keep it awake whenever a tab is open. See [API.md](../api/API.md#live-updates-sse).

### 4.4 Components

[`apps/web/components/`](../../apps/web/components) contains the app-specific UI. The two important subdirectories:

#### `components/landing/` — landing page sections, in render order

These are imported by [`landing-page.tsx`](../../apps/web/components/landing/landing-page.tsx):

| Component | Renders |
|---|---|
| [`site-header.tsx`](../../apps/web/components/landing/site-header.tsx) | Sticky top nav: from `xl` a nav-link pill (active section highlighted via `usePathname`), centred logo and a CTA pill with both front doors; below `xl` logo, campaign CTA and a menu button. Theme toggle in the bar at every width |
| [`hero.tsx`](../../apps/web/components/landing/hero.tsx) | Centered headline / dual CTA / trust strip / `<RouteSignal />` illustration with `<GreenScreenCarVideo />` (`green-screen-car.tsx`): a chroma-keyed clip of the car with its roof LED screen, `public/videos/car-hero-screen-greenscreen.mp4` |
| [`why-taxis.tsx`](../../apps/web/components/landing/why-taxis.tsx) | Argument for moving screens + `<StaticVsMoving />` figure |
| [`mission-section.tsx`](../../apps/web/components/landing/mission-section.tsx) | Mission copy |
| [`product-section.tsx`](../../apps/web/components/landing/product-section.tsx) | `<SystemAnatomy />` (lg) + four-up `<dl>` |
| [`trusted-logos.tsx`](../../apps/web/components/landing/trusted-logos.tsx) | Marquee carousel of partner logos |
| [`audiences.tsx`](../../apps/web/components/landing/audiences.tsx) | Definition list of buyer segments |
| [`markets.tsx`](../../apps/web/components/landing/markets.tsx) | Kenya rollout map / timeline |
| [`process.tsx`](../../apps/web/components/landing/process.tsx) | Four-step brief-to-launch flow |
| [`faq.tsx`](../../apps/web/components/landing/faq.tsx) | Native `<details>` accordion |
| [`get-started-section.tsx`](../../apps/web/components/landing/get-started-section.tsx) | Two door cards (campaign, fleet) over one muted panel split on the same line: owner-drivers link left, city-launch waitlist (`#waitlist`, styled `Select` for persona) right. City names come from [`rollout.ts`](../../apps/web/components/landing/rollout.ts) |
| [`site-footer.tsx`](../../apps/web/components/landing/site-footer.tsx) | Footer nav + theme hint over `<FooterVideo />` (`footer-video.tsx`): `public/videos/footer-bg.jpg` poster shows at once; the looping `footer-bg.mp4` (faststart, keep `moov` first when re-encoding) loads within 400px of the footer. Reduced motion keeps the poster as a still |
| [`mobile-sticky-cta.tsx`](../../apps/web/components/landing/mobile-sticky-cta.tsx) | Bottom-fixed mobile CTA bar (`lg:hidden`) |
| [`whatsapp-fab.tsx`](../../apps/web/components/landing/whatsapp-fab.tsx) | Sitewide floating WhatsApp chat button (mounted in root layout, not just landing) |

Plus three building blocks:

- [`container.tsx`](../../apps/web/components/landing/container.tsx) — `max-w-72rem` centered wrapper used by every section.
- [`logo.tsx`](../../apps/web/components/landing/logo.tsx) — the Admobi mark: terra signal-wave glyph + `Admobi` wordmark in foreground. Used by site header and footer.
- [`in-view.tsx`](../../apps/web/components/landing/in-view.tsx) — `"use client"` IntersectionObserver wrapper that flips `data-visible="true"` on its host when scrolled into view. Drives the animation gates in `globals.css`.
- [`system-illustration.tsx`](../../apps/web/components/landing/system-illustration.tsx) — semantic SVG primitives used in three places: `<RouteSignal />` (Hero — skyline, signal arcs fanned from the car's roof screen, a red LIVE chip and a route chip cycling high-value routes; the LED screen itself is in the car clip), `<SystemAnatomy />` (Product section — four-node horizontal flow), `<StaticVsMoving />` (Why Taxis — comparison diagram).

#### `components/`

- [`theme-provider.tsx`](../../apps/web/components/theme-provider.tsx) — `next-themes` provider.
- [`theme-toggle.tsx`](../../apps/web/components/theme-toggle.tsx) — light/dark switch button.

## 5. Shared workspaces — `packages/`

### 5.1 `@workspace/ui` — [packages/ui/](../../packages/ui)

Re-exported via [packages/ui/package.json](../../packages/ui/package.json) under three entry points that consumers import directly:

- `@workspace/ui/components/...` → [packages/ui/src/components/](../../packages/ui/src/components)
- `@workspace/ui/lib/utils` → [packages/ui/src/lib/utils.ts](../../packages/ui/src/lib/utils.ts) (the `cn()` helper)
- `@workspace/ui/globals.css` → [packages/ui/src/styles/globals.css](../../packages/ui/src/styles/globals.css)

**Primitives:** dozens of shadcn/Radix components under [packages/ui/src/components/](../../packages/ui/src/components) (button, input, label, dialog, sheet, sidebar, map wrappers, cookie-consent, …). Consume as `@workspace/ui/components/<name>`.

To add a new primitive, drop the file under `packages/ui/src/components/` and consume it from `@workspace/ui/components/<name>`. Next.js transpiles the package via `transpilePackages: ["@workspace/ui"]` in [next.config.mjs](../../apps/web/next.config.mjs).

### 5.2 `@workspace/eslint-config` — [packages/eslint-config/](../../packages/eslint-config)

Flat-config presets:

- [`base.js`](../../packages/eslint-config/base.js) — `@eslint/js` recommended + Prettier + `typescript-eslint` recommended + `eslint-plugin-turbo` + `only-warn`.
- [`next.js`](../../packages/eslint-config/next.js) — base + `@next/eslint-plugin-next` (recommended + core-web-vitals) + `eslint-plugin-react` + `eslint-plugin-react-hooks`.
- `react-internal.js` — base + React + Hooks + browser globals (not used by `apps/web`).

The web app consumes it via [apps/web/eslint.config.js](../../apps/web/eslint.config.js):

```js
import { nextJsConfig } from "@workspace/eslint-config/next-js"
export default nextJsConfig
```

### 5.3 `@workspace/typescript-config` — [packages/typescript-config/](../../packages/typescript-config)

- `base.json` — ES2022 target, NodeNext module, strict, declaration maps, `noUncheckedIndexedAccess`.
- `nextjs.json` — extends base, switches to ESNext + Bundler resolution, preserves JSX, `noEmit`, Next.js plugin.

[apps/web/tsconfig.json](../../apps/web/tsconfig.json) extends `nextjs.json` and adds two path aliases — `@/*` for local files and `@workspace/ui/*` for the package source.

### 5.4 `@workspace/ops-queries` — [packages/ops-queries/](../../packages/ops-queries)

The raw SQL behind ops Finances, the four dashboards and the attention queue. Every function takes a `Db` (anything with `query(text, params)`: a `pg` Pool, or a fake in a test) as its first argument, and the package never opens a connection or imports from an app. Ops web wraps the functions in `unstable_cache` (`apps/ops/lib/queries/*`); the API serves the same functions under `/v1/ops/*` for ops-mobile. The response shapes (`FinanceOverviewDto`, `PipelineDto`, …) live in `@workspace/ops-contracts` (`ops-dashboards.ts`) so mobile can type them without importing this package. **Mobile must never import `@workspace/ops-queries`.**

### 5.5 `@workspace/mobile-charts` — [packages/mobile-charts/](../../packages/mobile-charts)

Charts (trend, stacked bars, donut, rank bars, heatmap, share bar, sparkline) and dashboard pieces (chart card, KPI strip, range toolbar, alert strip, ledger list, skeletons) shared by ops-mobile, customer-mobile and driver-mobile. Pure maths (`geometry.ts`, `delta.ts`, `color.ts`) is unit-tested; components draw with `react-native-svg`. **Palette rule:** components never import a theme. Colours arrive through a `ChartPalette` prop, and each app builds it in `lib/chart-palette.ts` (`useChartPalette()`), so a chart can't hardcode a colour and break dark mode. A chart with nothing to show renders nothing; wrap it in `ChartCard`, which then shows the empty message. Apps list the package in `metro.config.js` (watch folder and an explicit resolver entry, like the other workspace packages).

## 6. Design system

The whole visual system is tokens in CSS. There is no design-system JS module to import; you reach for Tailwind utilities that resolve to tokens.

### 6.1 Tokens — [packages/ui/src/styles/globals.css](../../packages/ui/src/styles/globals.css)

Two themes (`:root` light, `.dark`) defined in **OKLCH** with the same role names: `--background`, `--foreground`, `--primary` (terra), `--muted`, `--accent`, `--border`, `--ring`, `--destructive`, `--card`, `--popover`, plus a five-step chart palette and a sidebar set. Radius cascades from `--radius: 0.625rem` through `sm` to `4xl`. Easing has one shared variable, `--ease-out-strong`.

Three motion keyframes ship with the file: `route-draw`, `fade-rise`, `signal-pulse`. They activate via `[data-visible="true"]` selectors and are wrapped in `@media (prefers-reduced-motion: no-preference)`. The marquee on the trusted-logos section has its own `trusted-logo-marquee` keyframe.

### 6.2 Color strategy

Per [DESIGN.md](../../DESIGN.md): **Committed** — one saturated terracotta primary carries actions and key headings; neutrals are tinted (no pure black or white). Dark mode is a mirror, not a competing aesthetic.

### 6.2.1 Light/dark switching — the blocking script must be in `<head>`

Theme state lives in [`ThemeProvider`](../../packages/ui/src/components/theme-provider.tsx) (hand-rolled, not `next-themes`), but the class on `<html>` is set *before hydration* by [`<ThemeScript />`](../../packages/ui/src/components/theme-script.tsx) — one shared component every web layout renders inside `<head>`.

**It has to be a plain inline `<script>` in `<head>`.** Rendering it in `<body>` through `next/script` with `strategy="beforeInteractive"` does not hoist it: in the App Router the tag is emitted *after* the opening `<body>`, so the browser paints `bg-background` in the default theme and only then runs the script — a visible flash on every load for anyone whose theme isn't the default. Verified against the prerendered HTML: with `next/script` in `<body>` the script landed at byte 3408 with `</head>` at 2767; moved into `<head>` it lands at 3096, ahead of `<body>`.

Two related rules:

- The provider's `setTheme` must stay a **pure** state updater. Persisting the preference and swapping the root class from inside the updater made a single toggle repaint more than once, because React re-invokes updaters (twice under StrictMode, again on concurrent re-renders). All of that now happens in one effect keyed on the resolved theme, which also reconciles the provider with whatever the script painted on mount.
- `getServerThemeClass` in [persist.ts](../../packages/ui/src/lib/theme/persist.ts) is currently **unused**. The theme cookie is written on every change but never read back server-side, so `<html>` ships without a theme class. Wiring it would let the server emit the class for explicit light/dark picks (it can't help `system`), at the cost of opting those layouts into dynamic rendering.

### 6.3 Typography

Geist sans for headings + body. Geist Mono for short labels and codes. Modular scale, fluid `clamp()` is fair game in section headlines.

### 6.4 Brand kit

[apps/web/public/brand/admobi-brand-kit.png](../../apps/web/public/brand/admobi-brand-kit.png) — 3×3 identity overview: logo, construction, browser mock, tagline, palette, type, taxi-top LED unit, Nairobi at dusk, UI elements. Treat it as canonical for visual decisions.

## 7. Forms and data flow

Every form follows the same pattern:

1. **Client component** declares a Zod schema.
2. Uses `useForm({ resolver: zodResolver(schema) })` from `react-hook-form`.
3. On submit, `fetch(publicApiUrl("/<resource>"), …)` via `@workspace/ops-api-client` — targets `NEXT_PUBLIC_API_URL/v1/public/*`.
4. API handler in `apps/api` validates, persists via Prisma, sends email where configured.
5. The client flips into a success state in local React state. No global form store, no toast library.

Forms live in the page files themselves: [`drivers/page.tsx`](../../apps/web/app/(marketing)/drivers/page.tsx), [`partner-fleet/page.tsx`](../../apps/web/app/(marketing)/partner-fleet/page.tsx), [`start-campaign/page.tsx`](../../apps/web/app/(marketing)/start-campaign/page.tsx), [`media-kit/page.tsx`](../../apps/web/app/(marketing)/media-kit/page.tsx), plus the waitlist form inline in [`get-started-section.tsx`](../../apps/web/components/landing/get-started-section.tsx).

Zod 4 is set in a workspace-root [package.json](../../package.json) `overrides` block and declared as a root dev dependency, so the workspaces share one Zod. npm keeps nested copies for `shadcn` (Zod 3) and `@vercel/cli-config`, both CLI tooling.

## 8. Build, dev, lint, typecheck

All orchestrated by Turbo. Run from the repo root:

```bash
npm run dev              # pull Infisical secrets + start web, api, ops, customer-web, driver-web
npm run dev:skip-pull    # start without re-pulling secrets
npm run build            # turbo build — production build, depends on ^build for packages
npm run lint             # turbo lint
npm run typecheck        # turbo typecheck
npm run format           # prettier + tailwind plugin
```

Full local setup (Infisical, database, Payload, seeds): [DEV-SETUP.md](./DEV-SETUP.md).

Task graph in [turbo.json](../../turbo.json) gives `build` a `^build` dependency (build packages first), caches Turbo outputs to `.next/**` (excluding the cache subdir), and marks `dev` non-cached + persistent.

Per-app commands also work directly:

```bash
cd apps/web
npx next dev
npx next build
npx tsc --noEmit
npx eslint .
```

## 9. CI / CD

Two workflows under [.github/workflows/](../../.github/workflows):

- [`pr.yml`](../../.github/workflows/pr.yml) — runs on PR open / synchronize / reopen against `master` (and `main`). Node **22** + npm cache + Turbo cache → `npm ci` → `prisma generate` → `typecheck` → `lint` → `build`. Does **not** run CMS migrate/seed (that was waking Neon on every PR).
- [`master.yml`](../../.github/workflows/master.yml) — same job on push to `master`. Has a placeholder deploy step (commented out) ready for a `VERCEL_TOKEN` secret.

Job env vars are wired from **repository secrets** (`PAYLOAD_SECRET`, Clerk keys, URLs, and optional keys from [`.env.example`](../../.env.example)). `DATABASE_URL` is **not** injected in CI. See [DEV-SETUP.md](./DEV-SETUP.md) § GitHub Actions secrets.

Both set `TURBO_UI=false` for non-interactive output.

## 10. Configuration files

- [tsconfig.json](../../tsconfig.json) — root tsconfig, only extends `@workspace/typescript-config/base.json`. Per-app configs override `module` / `moduleResolution`.
- [.eslintrc.js](../../.eslintrc.js) — root ignore patterns only (`node_modules`, `.next`, `dist`, `.turbo`, `coverage`); the actual lint rules live in each workspace's `eslint.config.js`.
- [.prettierrc](../../.prettierrc) — LF line endings, no semicolons, double quotes, 2-space indent, `printWidth: 80`, `prettier-plugin-tailwindcss` with `tailwindStylesheet` pointed at [globals.css](../../packages/ui/src/styles/globals.css), and `tailwindFunctions` set to `["cn", "cva"]` so class merging utilities get auto-sorted.

## 11. Skills system — `.agents/skills/`

Skill bundles live in `.agents/skills/` locally but are **gitignored** (they're vendored third-party tool code; `.claude/skills/` is the tracked copy). The actively used one is **`impeccable`** (`.agents/skills/impeccable/`) — the design skill invoked via `/impeccable`. It reads [PRODUCT.md](../../PRODUCT.md) and [DESIGN.md](../../DESIGN.md) for project context, then loads register-specific references (brand vs product) plus a command reference per sub-command (`craft`, `shape`, `audit`, `polish`, et al.).

Other skill folders that may be present locally: `brandkit`, `design-taste-frontend`, `find-skills`, `frontend-design`, `full-output-enforcement`, `gpt-taste`, `high-end-visual-design`, `industrial-brutalist-ui`, `minimalist-ui`, `redesign-existing-projects`, `shadcn`, `stitch-design-taste`, `web-design-guidelines`. They are not loaded by default; they exist as a library agents can read from.

[`skills-lock.json`](../../skills-lock.json) at the repo root pins the synced skill versions.

## 12. Environment

Each app has its own **`apps/<app>/.env.local`** (gitignored), pulled from Infisical via `npm run env:pull` or automatically at the start of `npm run dev`.

Key cross-app variables:

| Variable | Used by |
|----------|---------|
| `NEXT_PUBLIC_API_URL` | web, api, ops, customer-web, driver-web (build-time) — business API origin |
| `EXPO_PUBLIC_API_URL` | ops-mobile, customer-mobile, driver-mobile (mapped from `NEXT_PUBLIC_API_URL` on env pull) |
| `DATABASE_URL` | web, api, ops (ops uses direct Prisma for server-rendered stats) |
| `CLERK_*` | api, ops, ops-mobile, customer-web, customer-mobile, driver-web, driver-mobile (three separate instances — see [AUTH.md](./AUTH.md)) |
| `PAYLOAD_SECRET` | web only |
| `RESEND_*`, `REDIS_URL` | api only (form emails) |

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the Vercel sync matrix.

## 13. Design constraints (don't drift)

These are the bans contributors most commonly trip over. Full list lives in PRODUCT.md, DESIGN.md, and the impeccable skill references.

From [PRODUCT.md](../../PRODUCT.md):

- No generic "OOH dashboard" dark-blue hero templates.
- No stock "big number + tiny label" SaaS hero metrics.
- No neon crypto aesthetic, gradient text, decorative glass cards, left-edge accent stripes.

From [DESIGN.md](../../DESIGN.md):

- No gradient text, glassmorphism, identical four-up icon cards, modal-first forms, side-stripe border accents.
- No fake dashboard screenshots in hero or section visuals — use semantic SVG or photography slots.
- Motion: transform/opacity only, ease-out only, never animate width/height/margin/top.

From the impeccable shared design laws:

- No em-dashes in copy (use commas, colons, periods, parentheses).
- No `#000` or `#fff`; tint every neutral toward the brand hue.
- Body line length capped at 65–75ch.

## 14. Adding things

### 14.1 New landing section

1. Create `apps/web/components/landing/<name>.tsx`. Server component by default; import `Container` and use the existing token classes (`text-foreground`, `text-muted-foreground`, `text-primary`, `bg-background`, `border-border`).
2. Add the import + `<NewSection />` in [`landing-page.tsx`](../../apps/web/components/landing/landing-page.tsx) at the desired position.
3. If it needs scroll-anchoring, give the outer `<section>` an `id` and `scroll-mt-20`.

### 14.2 New marketing page

1. Create `apps/web/app/(marketing)/<route>/page.tsx`. It picks up the marketing layout (`SiteHeader`, `SiteFooter`, `WhatsappFab`) automatically.
2. If it's a form page, follow the existing pattern: Zod schema + `react-hook-form` + `fetch(publicApiUrl("/<resource>"), …)`.
3. If it needs new server logic, add `apps/api/app/v1/public/<resource>/route.ts` and wire validation in `apps/api/lib/validation/`. For ops CRUD, add under `apps/api/app/v1/<resource>/`.

### 14.3 New shared primitive

1. Add it under `packages/ui/src/components/`.
2. Import it in app code as `@workspace/ui/components/<name>` — `transpilePackages` in [next.config.mjs](../../apps/web/next.config.mjs) handles the rest.
3. If it carries variants, use `class-variance-authority`. If it needs the `asChild` pattern, use `@radix-ui/react-slot`. Existing examples are in [button.tsx](../../packages/ui/src/components/button.tsx).

### 14.4 New motion

1. Add the `@keyframes` block to [globals.css](../../packages/ui/src/styles/globals.css) inside the existing `@media (prefers-reduced-motion: no-preference)` clause.
2. Trigger it via a `data-visible="true"` selector if it should run only on scroll-into-view; use the [`<InView>`](../../apps/web/components/landing/in-view.tsx) wrapper component to set that attribute.
3. Use `var(--ease-out-strong)` for timing. No bounce, no elastic.

### 14.5 New design token

Don't, unless absolutely necessary. The existing palette is intentionally tight. If you do, add it inside both `:root` and `.dark` in [globals.css](../../packages/ui/src/styles/globals.css) and re-expose it under `@theme inline { --color-<name>: var(--<name>); }` so Tailwind utilities can resolve it.
