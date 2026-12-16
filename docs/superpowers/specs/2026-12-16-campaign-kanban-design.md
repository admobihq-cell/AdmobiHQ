# Campaign kanban board — design

Date: 2026-12-16
Status: draft, awaiting approval

## Intent

Campaigns move through a lifecycle (brief → review → booked → running → done), but
today both apps show them as a flat list. The advertiser app (`customer-web`) has a
cards/table toggle; the ops app has a paginated table with bulk approve/reject. Neither
answers "where is everything right now?" at a glance.

Add a kanban board, grouped by lifecycle stage, as the **default** campaigns view in
both apps, with a stat strip above it (like an execution-queue header). Advertiser
first; ops second, with review buttons on its cards.

## Goals

- One stage model shared by both apps, so a campaign sits in the same column everywhere.
- Advertiser: board is the default view; cards and table stay as alternatives.
- Ops: board is the default view; table stays (it owns search, bulk review and export).
- Each card carries: status pill, a stage-specific progress bar, a key figure
  (impressions / delivery / payment), and the people involved.
- Stat strip above the board.

## Non-goals

- Drag-and-drop. Advertisers can't move a campaign between stages themselves (ops
  approves; dates drive scheduled → live → completed). Ops decisions need a reason that
  the advertiser sees verbatim, so ops uses buttons. Drag can be added to the ops board
  later without reworking the board.
- New statuses or schema changes. Stages derive from existing `status` + dates.
- Mobile apps (`customer-mobile`, `ops-mobile`). Web only.

## Anti-goals

- A board that lets someone change a status the API wouldn't allow.
- Showing an ops reviewer's personal identity to advertisers.
- A second copy of the stage logic in each app (the reason `campaignFlightPhase` lives
  in `ops-contracts`).

## Stages

New helper `campaignStage(status, flightPhase)` in
`packages/ops-contracts/src/campaign-phase.ts`, next to `campaignFlightPhase`:

| Stage | From | Pill(s) |
|---|---|---|
| Draft | `draft` | "Draft" |
| In review | `submitted` | "In queue" (advertiser) / "Submitted" (ops) |
| Needs changes | `changes_requested`, `rejected` | "Changes requested" / "Rejected" |
| Scheduled | `approved` + phase `scheduled` or `unscheduled` | "Scheduled" / "Funded" / "Not funded" |
| Live | `approved` + phase `live` | health pill when not on track |
| Completed | `approved` + phase `completed` | "Completed" |
| Closed (collapsed column) | `cancelled` | "Withdrawn" |

`rejected` sits in Needs changes because it is editable and resubmittable
(`EDITABLE_STATUSES` in `apps/api/lib/campaigns/campaign-store.ts`), matching the
existing advertiser "Needs changes" filter. An approved campaign with no dates is
treated as Scheduled (it has been agreed but has no flight yet).

Column order is the table above. Closed renders as a narrow vertical strip with a count
that expands on click. On the advertiser board, Draft only appears for users who can
create campaigns. On the ops board it is hidden (ops doesn't see drafts today:
`DEFAULT_CAMPAIGN_STATUSES` excludes them).

## Card content

Shared layout; the app passes what it has.

- **Header:** name, status pill.
- **Sub-line:** market · format. Ops adds the advertiser company.
- **Progress bar (per stage):**
  - Draft: brief completeness. Count of filled required fields (name, market, format,
    budget, dates, ≥1 creative) out of 6, from `CampaignDto`.
  - In review: no bar; "Waiting 2d" from `submitted_at`.
  - Needs changes: no bar; first line of `review_reason`, truncated.
  - Scheduled: no bar; "Starts in 5 days" from `starts_on`.
  - Live: flight progress "Day 6 of 14" (existing `flightOf` / `FlightTrack` helpers).
    Delivery rate goes beside it as the figure.
  - Completed: delivery rate bar (plays delivered / scheduled).
- **Figure:** impressions (from `ReportCampaignRowDto.impressions`) once plays exist,
  otherwise budget, plus Funded/Not funded.
- **People:**
  - Creator avatar + name (`created_by_name`; initials fallback). Shown when the org
    has more than one member, the same rule as the existing `showOwner`.
  - Advertiser board: "Approved by Admobi · 3 Dec" (from `reviewed_at`). The reviewer
    email is not sent to advertisers and stays that way.
  - Ops board: the reviewer's email/name (`reviewed_by_email`).
- Whole card links to the campaign (drafts to `/campaigns/new?id=`, as today).

## Stat strip

Reuses `KpiStrip` from `packages/ui/src/components/dashboard/kpi-strip.tsx`.

- **Advertiser:** Live now · In review · Needs your attention (needs changes) ·
  Impressions this month (or spent of budget if impressions are unavailable).
- **Ops:** Awaiting review · Oldest in queue (age) · Live now · Delivery health issues
  (live campaigns not on track).

Every figure is computed from the same data the board loads. No new endpoint for the
advertiser strip.

## Approaches considered

- **A. Shared board component, no drag (chosen).** One presentational board in
  `packages/ui` plus the shared stage helper. The advertiser board is view-only. Ops
  cards get Approve / Request changes buttons. Least code, no new dependency, safest for
  decisions that need a reason.
- **B. ReUI kanban (dnd-kit) in both apps.** Drag from day one, but adds a dependency
  the advertiser board has to switch off. Ops drops still have to stop for a reason
  dialog, which is the bulk of the work anyway.
- **C. Separate boards per app.** Fastest first release. The stage logic and card
  layout drift between apps.

Picked A in conversation on 2026-12-16.

## Build shape

### Shared

- `packages/ops-contracts`: `campaignStage()` + `CampaignStage` type, with unit tests
  covering every status × phase combination.
- `packages/ui/src/components/dashboard/kanban-board.tsx`: columns with header (dot,
  label, count), scrollable card list, empty state, collapsed-column variant, and
  horizontal scroll on narrow screens. Generic over the item: it takes
  `columns: { id, label, tone, items, collapsed? }[]` and `renderCard`. It has no
  campaign knowledge.
- A small `ProgressBar` if `packages/ui` doesn't already have one (check
  `progress-card.tsx` / shadcn `progress` first).

### Advertiser (`apps/customer-web/components/campaigns/campaigns-view.tsx`)

- `ViewMode` gains `"board"`, which becomes the default. The localStorage key stays.
  Existing stored `"cards"`/`"table"` choices are still honoured.
- The board uses the existing `useCampaigns` + `useReportCampaigns` data. The existing
  filter chips still apply on the board.
- The card is a new component in `components/campaigns/`. It reuses `flight.ts`,
  `CampaignStatusBadge`, `StatusPill` and the health/format helpers.

### Ops (`apps/ops/app/(dashboard)/campaigns/`)

- New query `listCampaignBoard()` in `apps/ops/lib/queries/entities.ts`. It returns
  every non-draft campaign grouped by stage, newest first, **capped at 50 per column**,
  with the true count per column. Each column gets a "View all" link to the table
  filtered by status. Include `org.name`, `reviewed_by_email` and the report figures
  the card needs. Reuse the report row query if one can be scoped to these ids;
  otherwise skip impressions on ops cards in v1.
- `campaigns-view.tsx` gets a Board/Table toggle; Board is the default.
- In-review cards get **Approve** and **Request changes** buttons. Both call the
  existing `client.campaigns.review(id, { decision, reason })`. Request changes opens
  the same reason dialog the detail page uses; extract it from `campaign-detail-view.tsx`
  into a shared component rather than copying it. Reject stays on the detail page (it is
  the heavier decision). After a decision, invalidate `["ops-campaigns"]`, so the card
  moves on its own (live updates already invalidate this key).

### Docs

Add a short "Campaigns board" section to the closest doc under `docs/customer` and
`docs/ops` in the same change, per CLAUDE.md.

## Open for the builder

- Exact column tones (use existing `StatusPill` tones; no new palette).
- Whether the ops board needs the search box (default: yes, reuse `TableToolbar`'s
  search input; filter client-side within the loaded columns).
- Card density on the ops board (company name may push to two lines).

## Order

1. `campaignStage` + tests.
2. `KanbanBoard` in `packages/ui`.
3. Advertiser board + stat strip, browser check.
4. Ops query, board, review buttons, browser check.
5. Docs.

Steps 1–3 can ship as their own PR before ops.
