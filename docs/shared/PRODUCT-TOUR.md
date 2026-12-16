# Product tour (web apps)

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
`unsafeMetadata` wholesale ([`tour-storage.ts`](../../packages/ui/src/lib/tour-storage.ts); self-check:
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

The mobile apps' onboarding carousels are separate and still stored on the device (AsyncStorage). The
customer app's runs before sign-in, so there's no account to store it on.
