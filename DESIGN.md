# Admobi — DESIGN

## Visual theme

**Scene (drives theme):** A Nairobi business owner reviews media options on a laptop in bright daylight between meetings. The interface is **light-first**: decisive contrast, warm-tinted neutrals, and a single strong accent for actions. Dark mode is supported for user preference and mirrors the same accent logic with deeper surfaces.

**Brand metaphor:** *Signal that moves through the city* — path, node, or frame over a route. The logo and UI details echo direction and placement without literal taxi clipart.

**Color strategy:** **Committed** — one saturated accent (terracotta / warm brick) carries primary actions and key headings; neutrals are tinted (no pure black or white).

## Color palette (OKLCH)

Semantic roles in [`packages/ui/src/styles/globals.css`](../packages/ui/src/styles/globals.css):

| Role | Light `:root` intent | Notes |
|------|-------------------------|--------|
| Background | Warm near-white | Reduced chroma at high lightness |
| Foreground | Cool-gray brown | Slight hue for calm, not flat gray |
| Primary | Terra / brick | Buttons, key links, focus emphasis |
| Primary foreground | Warm off-white | Text on primary buttons |
| Muted | Warm gray fields | Secondary surfaces |
| Border | Low-chroma warm | Full borders only; no decorative side-stripe accents |

Dark `.dark`: Charcoal-violet neutrals with brighter primary for contrast; accent chroma tuned down at extreme darkness.

## Typography

- **Sans:** Geist (via Next font) — headings and UI.
- **Mono:** Geist Mono — optional labels, codes, small technical lines.
- Hierarchy: display > section title > body; minimum step ratio ~1.25 between levels.
- Body measure: cap near **65–75ch** for long copy blocks.

## Components

- Buttons: [`@workspace/ui` Button](../packages/ui/src/components/button.tsx) — primary for main CTAs, outline/secondary for alternatives.
- Inputs: shared `Input` + `Label` in UI package; rounded, bordered, focus ring using `--ring`.
- Charts: every `ChartCard` that can say its point in one sentence passes `takeaway` (e.g. "Westlands brought the most impressions: 38% of the total"), shown above the plot. A missing takeaway means there was nothing honest to say, never a placeholder. KPI change pills read "vs last period" beside the percentage.
- Empty states (dashboard kit): never a dashed box. `ChartCard` shows `EmptyPlot`: the message, an optional `emptyHint` saying what to do ("Try a wider date range."; leave it out when there's nothing to do), and a faint track-colour outline of the chart that will appear (`emptyShape`: columns, bars, line, ring). `LedgerCard` keeps its real column headers and puts the message in the body. `ActionQueue` empty is good news, so it reads as done with a check. A kanban column can say what its emptiness means (`KanbanColumn.empty`).
- Chart marks (the shared kit in `packages/ui/src/components/charts`, constants in `shared.tsx` `MARK`):
  - **Bars and columns:** at most 24 px thick, with a 4 px rounded end and a square baseline, on a faint full-height `--chart-track`.
  - **Lines:** 2 px. Hovered points are 8 px dots with a 2 px surface ring.
  - **Areas:** a wash that fades from 18% at the top to nothing.
  - **Hover:** the active mark stays full strength and the rest dim to 35% (`useActiveMark`), with a hairline crosshair on time series.
  - **Y-axes:** compact (10K, 2.5M) once values reach 10,000 (`axisFormatter`), so labels never wrap. When every plotted value is a whole number (campaigns, submissions, drivers) the axis never ticks at a fraction (`allowDecimalsFor`): half a campaign does not exist.
  - **Headline figures** count up (`CountUp`).
  - **Forms we use:** cash-flow `SankeyChart`, `SyncedPanels` (two measures of different scale as stacked panels with one crosshair), `ColumnChart`, contributions-style `ActivityGrid` (one hue), and the `FunnelBars` funnel (a horizontal band thick as each stage's share of the first, bending smoothly into the next, with two soft halos; count above, share-of-first pill on the band, label below; one hue deepening per stage; hover a stage for its share of the previous one).
  - **Forms we don't use, deliberately:**
    - Dual y-axes, which invite comparisons the data doesn't support (use `SyncedPanels`).
    - Radial gauges (use a meter).
    - Treemaps (use `RankBars`).
    - A per-card period switch (the `DashboardToolbar` range is the only one).
  - **Palette:** the five `--chart-*` tokens pass the dataviz validator in light and dark (worst adjacent colour-blind ΔE 10.4 / 10.9). Re-run it if you change them.
- FAQs: native `<details>` / `<summary>` for accessibility without custom accordion scripts.

## Layout

- Long-scroll landing with anchor IDs: `#product`, `#markets`, `#campaign`, `#fleet`, `#waitlist`, `#drivers`, `#media-kit`, `#faq`.
- **Header** (`site-header.tsx`): from `xl`, three zones on one centre line: the nav links inside a 1.5px foreground-outlined pill (current section in terracotta, dropdowns hang below it), the full logo (mark + wordmark) in the middle, and a matching pill holding both front doors ("Partner your fleet" as text, "Start a campaign" filled terracotta). Below `xl` it's logo + wordmark, a "Start a campaign" pill (from `sm`) and an outlined round menu button; the theme toggle stays in the bar at every width.
- Optional **sticky mobile bar** with two actions (Start campaign / Fleet manager); no modal-first signup.
- **Lead forms** (start campaign, partner fleet, drivers): pitch left, form right from `lg` (`formPageGrid` in `apps/web/components/forms/form-section.tsx`), never a lone `max-w-xl` column against an empty right half. Fields group into titled `FormSection`s that pair short fields two-across from `sm`. In DOM order the form follows the intro directly, so phones reach it without scrolling past supporting copy. On submit the form is replaced by `SubmissionSuccess` (`apps/web/components/forms/submission-success.tsx`): a headline plus a short route of what happens next (done node → pulsing next node → later steps, each with an optional "when" promise), not an icon-in-a-circle card. It takes focus on mount.

## Driver surfaces (driver-web, driver-mobile)

**Scene:** a driver checking their shift between fares, on a phone in a car or on a laptop at home: how long the screen ran, where, and whether the money went through. Same palette, type and components as the rest of Admobi.

- **Dashboards, not a column.** driver-web pages use the shared `@workspace/ui` dashboard kit at full width, exactly as customer-web and ops do: header (h1 + subtitle, actions right), `DashboardToolbar` with the date range, then grid rows of `HeroMetric` beside a `KpiStrip`, `ChartCard`s (`TrendChart`, `RankBars`, `Heatmap`), `DashboardCard`s and `LedgerCard` tables. No `mx-auto max-w-*` page columns, no single-number heroes, no uppercase eyebrow labels. Loading states compose the kit skeletons in the same grid (`apps/driver-web/components/skeletons/dashboard-skeletons.tsx`).
- **Payout status** is a `StatusPill` (Paid good, Sending warning, Saved neutral, Didn't go through / Reversed serious) plus a three-segment Saved / Sending / Paid bar in the Latest payout card (`latest-payout-card.tsx`); a failed stage fills destructive. Struck-through amounts mean the money didn't reach the driver.
- **Status is never colour alone:** every pill, segment and row carries its status in words.
- **Problems carry their next step:** a failed payout or missing payout details raises an `AlertStrip` with the fix ("Check payout details"); load errors get Try again.
- **Thumb first:** below `md` driver-web shows a bottom tab bar (Home, Earnings, Routes, Support) like the native app; the SOS FAB sits above it and `<main>` pads to clear both.
- **Plain words first.** Drivers aren't analysts: a chart carries a one-line `takeaway` ("Your longest day was Sat 7 Nov: 9.8 h"), time slots read as people say them ("Friday, 6–9 pm"), and grids of numbers become ranked lists. Labels are everyday words ("Ads shown", "Hours a day"), not "plays" or "per active day".
- **Samples are tagged in place:** screen time, plays, distance and areas come from `packages/ops-contracts/src/driver-sample.ts` (seeded per day) and every one carries a dashed "Sample" tag (`SampleTag` / `SampleLabel`), plus a "Sample screen data" pill on the toolbar.
- **driver-mobile** uses the mobile design system (`packages/mobile-ui`: ink on ivory, terracotta only for money) and the approved driver boards: Home answers "where is my money?" first. Same rules as driver-web: plain words, status in words, problems carry their next step, and samples tagged in place with the dashed `SampleTag` (`apps/driver-mobile/components/ui/sample-tag.tsx`). See `docs/driver/DRIVER-APP.md`.
- **Loading looks like what loads (all phone apps).** A placeholder has the shape and size of the content it stands in for, so nothing jumps when it arrives: rows for rows, bubbles for a conversation, inputs for a form. What is already known (titles, headings, filters) shows straight away. Shared shapes are in `packages/mobile-ui/src/skeleton.tsx`, ones only one app needs in its `components/app/skeleton.tsx`. Change a component's size and its placeholder together. Never a spinner for a whole screen.

## Motion

- Prefer opacity or transform on decorative elements only; **do not** animate width, height, margin, or top for layout.
- Easing: **ease-out** (quint or exponential feel), no bounce.

## Imagery

- **Hero / sections:** Placeholder rectangles or photography slots until shoot; no fake dashboard screenshots.
- **Ops map vehicles:** The "no literal taxi clipart" rule is for marketing surfaces. The ops network map (an Operate tool) uses top-down 3D-rendered vehicle sprites, the fleet-tracker convention ops staff read instantly. The roof screen is lit in the playing ad's brand colour.
- **Phone sign-in:** The advertiser and driver welcome screens show our roof screen at dusk over Nairobi, always dark. It scrolls "Hello, Nairobi" once, then rests on "Your brand here" (advertisers) or "Paid to drive" (drivers). With reduced motion on it shows only the last message. The lettering is an image, `assets/images/sign-messages.png`, so changing the words means redrawing it.
- **Intro tour:** Three full-screen dusk photos of Nairobi per app (`assets/images/tour-*.jpg`), always on the dark palette, with ivory controls. Except the advertiser's street view, the photos are AI-generated scenes: replace them with photos of real Admobi cars and drivers when we have them. Keep the subject in the top half, because the words cover the bottom.
- **Logo:** Vector files in `apps/web/public/brand/logos/` (redrawn 2026-12-24 from the original artwork). Which one to use, backgrounds, clear space, smallest sizes and the full download are on `/design-system#sheet-brand`. Horizontal is the default.
- **Brand kit:** Reference board `public/brand/admobi-brand-kit.png` — 3×3 identity overview (logo, construction, digital crop, tagline, palette, type, taxi application, atmosphere, UI strip).

## Anti-patterns (enforced)

Gradient text, decorative glassmorphism, identical four-up icon cards, modal-first forms, left-only thick border accents on callouts.
