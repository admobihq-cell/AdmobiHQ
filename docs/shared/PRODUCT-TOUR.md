# Product tour

The web apps come first; the phone apps have their own section [at the end](#phone-apps).

customer-web, driver-web and ops each mount one
[`<TourProvider>`](../../packages/ui/src/components/tour-provider.tsx) in their app shell. Chapters live in
each app's `lib/tour-chapters.ts`.

## Chapters and steps

A **chapter** is one storyline: a main flow ("Launch a campaign", "Review driver applications") or a single
task ("Request a refund", "Add a team member"). Each chapter is a list of **steps**. A step can name a
`route`, and the tour opens that page first and waits for the step's target to render, so one chapter can walk
across several pages. Routes may carry a query to open a tab (`/billing?tab=statements`); they must be static
paths, because a tour can't assume a particular campaign or case exists.

- **Targets** are CSS selectors, mostly `data-tour-id` attributes on the page, plus anchors on the shared
  blocks: `toolbar` (DashboardToolbar), `kpis` (KpiStrip), `ledger` (LedgerCard), `tabs` (DashboardTabs),
  `board` (KanbanBoard), `table-toolbar` (ops TableToolbar), and `DashboardCard`'s `tourId` prop. Commas are
  fallbacks tried in order. If nothing visible matches within 3.5 s (an empty list, a button this role can't
  see), the step still plays, centered, so the explanation isn't lost.
- **Steps only point. They never click.** Replaying a chapter can't create, submit, pay or send anything.
- **Permissions and flags.** Each shell passes `canOpen(href)`, built with `navMatch` from its own nav rules
  (ops `canSeeNavItem`, customer and driver platform flags). Steps on pages the user can't open are dropped,
  and a chapter left with no pages isn't offered at all, in Settings or the first run. This works on phones,
  where the sidebar isn't rendered.
- **`firstRun`** chapters form the automatic first-run tour (the mandatory main flow). The rest only play
  from Settings.
- When a tour ends or is skipped, the user is taken back to the page they started on.

## Settings → Product tour

`/settings/tour` in each app ([`TourSettingsSection`](../../packages/ui/src/components/tour-settings-section.tsx))
lists every chapter in two groups: **Start here** (the first-run chapters) and **How do I…** (the task
chapters). The search box matches chapter titles, summaries and every step's text, so "refund" finds the
refund chapter. Any chapter can be played at any time; **Play every chapter** runs them all. Playing from
Settings never changes the completion record.

## Who sees the first-run tour

It plays once per **account**, not per browser. Completion is stored in the Clerk user's `unsafeMetadata`
under `tours.<app>` (`customer`, `driver`, `ops`) as `{ completedAt }`, next to the advertiser's
`companyName`. The write spreads the existing metadata because Clerk's frontend `user.update` replaces
`unsafeMetadata` wholesale (the merge is in `@workspace/ops-contracts/tour`, shared with the phone apps; the rest
is in [`tour-storage.ts`](../../packages/ui/src/lib/tour-storage.ts); self-check:
`npx tsx --test packages/ui/src/lib/tour-storage.test.ts`).

`localStorage` (`admobi.tour.<app>.<userId>`) is still written. It is a fallback if the Clerk write fails,
and a backfill source: a browser that finished the tour before completion moved to the account copies it up
on its next load. An account that finished the tour only on some other browser before this change sees it
once more.

It only starts on the app's home page (`/` for customer and driver, `/overview` for ops), so it never pulls
someone off a page they opened directly, like a driver's SOS form or a payment return.

- **customer-web**: the profile-name nudge waits while any tour is running (it reads `isOpen` from
  `useTourReplay()`; see [AUTH.md](AUTH.md)).
- **driver-web** also waits until the driver's profile is `approved`, since the tour walks the gated pages.
- **ops** plays only the chapters for areas the role can open.

## Phone apps

customer-mobile, driver-mobile and ops-mobile have the same kind of tour, drawn natively. The engine is
[`packages/mobile-ui/src/tour.tsx`](../../packages/mobile-ui/src/tour.tsx) (with the undrawn parts in
`tour-model.ts`) and the chapter list is `tour-list.tsx`. Each app adds its chapters (`lib/tour-chapters.ts`)
and its rules and navigation (`components/app-tour.tsx`).

- **Targets** are `<TourTarget id="…">` around the thing to light up. It's a plain `View`, so pass `style` when
  the child relies on its parent's layout (`flex: 1`). For a floating button, put an empty one inside it with
  `StyleSheet.absoluteFill`, so its touch area doesn't change. Ids must be unique among mounted screens, and every
  visited tab stays mounted. An id with no target on screen after 2 s shows the card alone. `Screen` and the ops
  `RecordList` scroll a target into view (`RecordList` only to its top, so point at its header, not a row).
- **Steps** name a `route` (a path with no parameters) and optionally what they `need`. Steps and chapters
  someone lacks that for are left out.
- **It only points.** Touches don't reach the app while it runs. Android's back goes back a step. If something
  else changes the page, such as a tapped notification, the tour closes and leaves them there. Opening a page must
  not change anything either: ops never opens Money's **Ledger**, which marks payments as seen for the whole team.
- **First run:** the `firstRun` chapters play once per account, only from the app's first tab. Completion is
  `tours["customer-mobile"]`, `tours["driver-mobile"]` or `tours["ops-mobile"]`, separate from the web's because the
  screens differ, so someone who finished the web tour still sees this one. AsyncStorage keeps a copy and retries a
  failed account write.
- **Account → Product tour** (`/tour`) lists and searches every chapter, and replays the introduction slides.

| App | `needs` is | The first run waits for |
|-----|-----------|-------------------------|
| customer-mobile | an advertiser permission | the organization to load |
| driver-mobile | `approved`, or the `deliveries` flag | the driver to be approved. Until then the list offers only what they can use, SOS included |
| ops-mobile | a screen name, checked with `opsScreenRule` like `AccessGate`. Each step defaults to its own page | the role to load |

The introduction slides (`OnboardingScreen`) in the phone apps are separate and stored on the device. The
customer and driver apps show them before sign-in, so there's no account to store them on.
