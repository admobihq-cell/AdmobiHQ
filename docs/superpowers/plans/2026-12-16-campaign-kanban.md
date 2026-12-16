# Campaign Kanban Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A stage-grouped kanban board with a stat strip, as the default campaigns view in the advertiser app (`customer-web`) and the ops app, with Approve / Request changes buttons on ops cards.

**Architecture:** One stage helper in `@workspace/ops-contracts` decides each campaign's column. A generic, campaign-agnostic `KanbanBoard` lives in `@workspace/ui`. The advertiser board groups data it already loads. The ops board reads a new `GET /v1/campaigns/board` route in `apps/api`, which groups in memory with the same helper.

**Tech Stack:** Next.js App Router, React, TanStack Query, Prisma, Vitest, Tailwind, shadcn-style `@workspace/ui`.

**Spec:** `docs/superpowers/specs/2026-12-16-campaign-kanban-design.md`

## Global Constraints

- No drag-and-drop and no new dependencies (no dnd-kit).
- No schema changes and no new statuses. Stages derive from `status` + `flight_phase`.
- Advertiser surfaces never receive `reviewed_by_email`. They show "Approved by Admobi · {date}" from `reviewed_at`.
- Ops board caps each column at **50** cards and still reports the true per-column total.
- Ops never sees drafts (same as `DEFAULT_LIST_STATUSES` in `apps/api/app/v1/campaigns/route.ts`).
- The review reason is advertiser-visible verbatim. Keep the existing copy: "The advertiser sees this text exactly as written, in the app and by email."
- Use existing `StatusPill` tones (`good | warning | serious | neutral`). No new palette.
- Web only. Mobile apps are untouched.
- Work on branch `feat/campaign-kanban` off `master` in the main checkout (no worktree). Stage files by path; another agent may share the tree.
- Run vitest from an uppercase-drive cwd: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/..."`. A lowercase `c:\` makes every file fail with "reading 'config'".
- No `Co-Authored-By` trailers on commits.

## Review Focus

1. **Unknown or future status string.** The board must not crash or drop the card silently. It lands in `closed` (pinned by a test in Task 1).
2. **Advertiser without `reports:read`, or with no plays yet.** The card shows budget/funding instead of impressions, never "0 impressions" or "—%" (Task 3 card rule; checked in the browser step).
3. **Ops review race.** Someone else already decided the campaign, so the review call errors. Show the API error as a toast and refetch the board so the card moves (Task 5).
4. **Org with zero campaigns, or a filter that empties most columns.** Zero campaigns keeps today's empty state, not seven empty columns. With a filter active, empty columns are hidden (Task 3).
5. **Ops column with more than 50 campaigns.** The header shows the true total and a "View all" link to the table filtered by that column's statuses (Tasks 4–5).

---

### Task 1: Stage model in ops-contracts

**Files:**
- Modify: `packages/ops-contracts/src/campaign-phase.ts`
- Create: `packages/ops-contracts/src/campaign-phase.test.ts`

**Interfaces:**
- Produces:
  - `CAMPAIGN_STAGES = ["draft","in_review","needs_changes","scheduled","live","completed","closed"] as const`, and `type CampaignStage = (typeof CAMPAIGN_STAGES)[number]`
  - `CAMPAIGN_STAGE_LABELS: Record<CampaignStage, string>` = Draft, In review, Needs changes, Scheduled, Live, Completed, Closed
  - `campaignStage(status: string, flightPhase: CampaignFlightPhase): CampaignStage`
  - `type StageColumn<T> = { stage: CampaignStage; total: number; items: T[] }`
  - `groupByStage<T>(items: T[], stageOf: (item: T) => CampaignStage, cap?: number): StageColumn<T>[]`. It always returns all 7 columns in `CAMPAIGN_STAGES` order, keeps input order inside a column, and sets `total` to the uncapped count.
  - `briefCompleteness(c: { name: string; market: string | null; format: string; budget_kes: string | null; starts_on: string | null; ends_on: string | null; creative_count: number }): { filled: number; total: 6 }`. The dates count as one field, and creatives count when `creative_count >= 1`. Empty or whitespace strings count as unfilled.
- All of these are exported through the existing `export * from "./campaign-phase"` in `index.ts`.

- [ ] **Step 1: Write failing tests** in `campaign-phase.test.ts`:
  - `campaignStage` table test:
    - `draft` → `draft`; `submitted` → `in_review`; `changes_requested` → `needs_changes`; `rejected` → `needs_changes`; `cancelled` → `closed`
    - `approved` + `scheduled` → `scheduled`; `approved` + `unscheduled` → `scheduled`; `approved` + `live` → `live`; `approved` + `completed` → `completed`
    - `"paused"` (unknown) → `closed`
  - `groupByStage`:
    - 3 items in `in_review` with `cap = 2` → that column has `items.length === 2` and `total === 3`
    - result length 7; `result.map(c => c.stage)` equals `CAMPAIGN_STAGES`
    - empty input gives 7 columns, each with `total: 0`
  - `briefCompleteness`:
    - all fields set and `creative_count: 1` → `{ filled: 6, total: 6 }`
    - `market: "  "`, `ends_on: null`, `creative_count: 0`, everything else set → `{ filled: 3, total: 6 }`

- [ ] **Step 2: Run and confirm the tests fail**
  Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/packages/ops-contracts" && npx vitest run src/campaign-phase.test.ts`
  Expected: FAIL (`campaignStage` is not exported)

- [ ] **Step 3: Implement the exports above** in `campaign-phase.ts`, below `canWithdrawCampaign`. Add a doc comment on `campaignStage` saying `rejected` maps to `needs_changes` because it is in `EDITABLE_STATUSES` (resubmittable).

- [ ] **Step 4: Run and confirm the tests pass.** Same command. Expected: PASS. Then run `npx tsc --noEmit` in the package and expect no errors.

- [ ] **Step 5: Commit**
  `git add packages/ops-contracts/src/campaign-phase.ts packages/ops-contracts/src/campaign-phase.test.ts && git commit -m "feat(contracts): campaign stage model for the kanban board"`

---

### Task 2: Generic KanbanBoard in @workspace/ui

**Files:**
- Create: `packages/ui/src/components/dashboard/kanban-board.tsx`
- Create: `packages/ui/src/components/dashboard/progress-bar.tsx`

**Interfaces:**
- Produces:
  - `type KanbanColumn<T> = { id: string; label: string; tone: StatusTone; total: number; items: T[]; collapsed?: boolean; footer?: React.ReactNode }`
  - `KanbanBoard<T>(props: { columns: KanbanColumn<T>[]; getKey: (item: T) => string | number; renderCard: (item: T) => React.ReactNode; emptyLabel?: string; "aria-label": string })`
  - `ProgressBar(props: { value: number /* 0–1, clamped */; tone?: StatusTone; label: string /* aria-label */; className?: string })`
- Consumes: `StatusTone` from `status-pill.tsx`.

Behaviour the implementer can't infer:
- Columns sit in a horizontal flex row that scrolls (`overflow-x-auto`). Each open column is `w-[300px] shrink-0`.
- The column header has a tone dot, the label, and a count badge showing `total`, not `items.length`.
- A column with no items shows `emptyLabel` ("Nothing here") in muted text.
- `footer` renders under the cards (used for "View all").
- A `collapsed` column renders as a narrow vertical strip (`w-12`): rotated label plus count, as a `<button aria-expanded>`. Clicking it expands the column. The board keeps this state locally.
- Columns are `<section aria-label={label}>` and cards go in a `<ul>`, so a screen reader can read column by column.
- `ProgressBar` uses `role="progressbar"` with `aria-valuenow` (0–100) and a `h-1.5` rounded track.

- [ ] **Step 1: Implement both components** with the props above. Before writing the bar, check `progress-card.tsx`: if it already contains a standalone bar, export that bar instead of creating `progress-bar.tsx`.
- [ ] **Step 2: Typecheck.** Run `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/packages/ui" && npx tsc --noEmit && npx eslint src/components/dashboard/kanban-board.tsx src/components/dashboard/progress-bar.tsx`. Expected: no errors.
- [ ] **Step 3: Commit**
  `git add packages/ui/src/components/dashboard/kanban-board.tsx packages/ui/src/components/dashboard/progress-bar.tsx && git commit -m "feat(ui): generic kanban board and progress bar"`

---

### Task 3: Advertiser board (customer-web)

**Files:**
- Create: `apps/customer-web/components/campaigns/campaign-board.tsx` (board, card and stat strip)
- Modify: `apps/customer-web/components/campaigns/campaigns-view.tsx` (the `ViewMode`, `useViewMode`, `ViewModeToggle` and `CampaignsView` render branch)
- Modify: `docs/customer/APP.md` (add a "Campaigns board" section)

**Interfaces:**
- Consumes: `campaignStage`, `groupByStage`, `briefCompleteness`, `CAMPAIGN_STAGE_LABELS` (Task 1); `KanbanBoard`, `ProgressBar` (Task 2); `flightOf`, `flightLabel`, `shortDate`, `FORMAT_LABELS` from `components/campaigns/flight.ts`; `CampaignStatusBadge`; `HEALTH_LABEL`, `HEALTH_TONE`, `percentOrDash` from `components/reports/format`; `KpiStrip` from `@workspace/ui/components/dashboard/kpi-strip`.
- Produces: `CampaignBoard(props: { campaigns: CampaignDto[]; reports: Map<number, ReportCampaignRowDto> | null; showOwner: boolean; hideEmptyColumns: boolean })` and `CampaignStatStrip(props: { campaigns: CampaignDto[]; reports: Map<number, ReportCampaignRowDto> | null })`.

Decisions:
- `ViewMode = "board" | "cards" | "table"`. The default is `"board"`. A stored `"cards"` or `"table"` is still honoured. The toggle's first option is Board (`KanbanSquare` icon).
- The draft completeness input is the `CampaignDto` with `creative_count: c.creatives.length`.
- Column tones: draft and closed `neutral`; in_review `warning`; needs_changes `serious`; scheduled `neutral`; live and completed `good`.
- Closed is `collapsed: true`. Drop the Draft column when the viewer can't create campaigns (use the same permission check the "New campaign" button uses).
- Card body by stage (spec, "Card content"):
  - draft: `ProgressBar` showing filled/6, with the label "Brief 4 of 6".
  - in_review: "Waiting {n}d" from `submitted_at`; "Waiting <1d" under a day.
  - needs_changes: the first line of `review_reason`, `line-clamp-2`.
  - scheduled: "Starts in {n} days" (from `flightOf().startsInDays`), or "No dates yet". Add a Funded / Not funded pill.
  - live: a `ProgressBar` of `flight.fraction` labelled `flightLabel(flight)`. Add a health `StatusPill` only when not `on_track`.
  - completed: a `ProgressBar` of `deliveryRate` labelled "Delivered {percentOrDash}".
- Card figure: impressions from the report row when `playsScheduled > 0`, otherwise the budget. Leave impressions out entirely when `reports` is null.
- Card footer:
  - creator initials avatar plus `created_by_name`, when `showOwner`
  - for statuses `approved`/`changes_requested`/`rejected` with `reviewed_at`: "Approved by Admobi · {shortDate}" (approved), or "Reviewed by Admobi · {date}" (the others)
- The whole card is a `Link` to `campaignHref(campaign)`. Export `campaignHref` from `campaigns-view.tsx`, or move it into `campaign-board.tsx` and import it back.
- Filter chips still apply. Pass `hideEmptyColumns = filter !== "All"`. With zero campaigns, render the existing empty state, not the board.
- Stat strip (4 cells, `KpiStrip`):
  - "Live now": live count
  - "In review": submitted count
  - "Needs your attention": needs_changes count
  - "Impressions": sum of `impressions.likely` (use the field the reports tab already shows) across report rows, or "Budget committed" (sum of funded budgets) when `reports` is null
  The strip shows above the toolbar in every view mode.

- [ ] **Step 1: Branch.** `git switch -c feat/campaign-kanban` (if Tasks 1–2 were committed on master, create the branch before them instead).
- [ ] **Step 2: Implement `campaign-board.tsx`** and wire it into `campaigns-view.tsx` as described.
- [ ] **Step 3: Typecheck and lint.** Run `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/customer-web" && npx tsc --noEmit && npx eslint components/campaigns`. Expected: clean.
- [ ] **Step 4: Browser check.** Run the customer-web dev server and open `/campaigns`. Expected:
  - the board is the default
  - every seeded status lands in its column
  - Closed is collapsed and expands on click
  - choosing the "Live" chip hides the empty columns
  - switching to Cards, reloading, and seeing Cards persist
  - at a 375px width, the board scrolls horizontally and the strip stacks
  Also sign in as a member without `reports:read` and confirm no impressions figure shows.
- [ ] **Step 5: Docs.** Add a "Campaigns board" section to `docs/customer/APP.md` covering the columns, what each card shows, and that the board is view-only.
- [ ] **Step 6: Commit**
  `git add apps/customer-web/components/campaigns/campaign-board.tsx apps/customer-web/components/campaigns/campaigns-view.tsx docs/customer/APP.md && git commit -m "feat(customer-web): campaign kanban board as the default view"`

---

### Task 4: Ops board API

**Files:**
- Modify: `packages/ops-contracts/src/types.ts` (beside `CampaignListItemDto`)
- Modify: `apps/api/lib/campaigns/campaign-dto.ts` (beside `toCampaignListItemDto`)
- Create: `apps/api/app/v1/campaigns/board/route.ts`
- Create or modify: `apps/api/lib/campaigns/campaign-dto.test.ts`
- Modify: `packages/ops-api-client/src/index.ts` (the `campaigns` type at ~L288 and its implementation at ~L819)

**Interfaces:**
- Produces:
  - `type CampaignBoardItemDto = CampaignListItemDto & { reviewed_at: string | null; reviewed_by_email: string | null; review_reason: string | null; funded_at: string | null }`
  - `type CampaignBoardDto = { columns: StageColumn<CampaignBoardItemDto>[] }`
  - `toCampaignBoardItemDto(campaign, today?: Date): CampaignBoardItemDto`. It spreads `toCampaignListItemDto` and adds the 4 fields (`toISOString()` or null).
  - `GET /v1/campaigns/board`, guarded by `requireOpsPermissionAccess("campaigns")`, returns `CampaignBoardDto`.
  - client: `campaigns.board(): Promise<CampaignBoardDto>`, requesting `${apiPrefix}/campaigns/board`.
- Consumes: `campaignStage`, `groupByStage`, `StageColumn` (Task 1).

Route body: `findMany({ where: { status: { in: DEFAULT_LIST_STATUSES } }, orderBy: { created_at: "desc" }, include: { _count: { select: { creatives: true } }, org: { select: { name: true } } } })`. Map each row with `toCampaignBoardItemDto`, then call `groupByStage(items, i => campaignStage(i.status, i.flight_phase), 50)` and drop the `draft` column. Export `DEFAULT_LIST_STATUSES` from `../route.ts` and import it; don't copy it. Add `// ponytail: loads every non-draft campaign and groups in memory; switch to per-stage queries if this passes a few thousand rows.`

- [ ] **Step 1: Write a failing test** in `campaign-dto.test.ts`: `toCampaignBoardItemDto` on a fixture row with `status: "approved"`, `reviewed_by_email: "ops@x.co"`, `reviewed_at: new Date("2026-12-01T09:00:00Z")` and `funded_at: null` returns `reviewed_by_email: "ops@x.co"`, `reviewed_at: "2026-12-01T09:00:00.000Z"`, `funded_at: null`, and `flight_phase` equal to `campaignFlightPhase(...)` for the same dates.
- [ ] **Step 2: Run and confirm the test fails.** Run `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run lib/campaigns/campaign-dto.test.ts`. Expected: FAIL (not exported).
- [ ] **Step 3: Implement** the DTO type, the mapper, the route and the client method.
- [ ] **Step 4: Run the test and typechecks.** Run the same vitest command (expect PASS), then `npx tsc --noEmit` in `apps/api`, `packages/ops-contracts` and `packages/ops-api-client` (expect clean).
- [ ] **Step 5: Commit**
  `git add packages/ops-contracts/src/types.ts apps/api/lib/campaigns/campaign-dto.ts apps/api/lib/campaigns/campaign-dto.test.ts apps/api/app/v1/campaigns/route.ts apps/api/app/v1/campaigns/board/route.ts packages/ops-api-client/src/index.ts && git commit -m "feat(api): ops campaigns board endpoint"`

---

### Task 5: Ops board UI with review buttons

**Files:**
- Create: `apps/ops/app/(dashboard)/campaigns/campaigns-board.tsx` (board, card, stat strip)
- Create: `apps/ops/components/review/request-changes-dialog.tsx`
- Modify: `apps/ops/app/(dashboard)/campaigns/campaigns-view.tsx` (Board/Table toggle; Board is the default, persisted under localStorage key `admobi.ops.campaigns.view`)
- Modify: `docs/ops/OPS-ADMIN.md` (add a "Campaigns board" section)

**Interfaces:**
- Consumes: `client.campaigns.board()` (Task 4); `client.campaigns.review(id, { decision, reason })` (existing); `KanbanBoard`, `ProgressBar` (Task 2); `CAMPAIGN_STAGE_LABELS` (Task 1); `KpiStrip`.
- Produces:
  - `CampaignsBoard()`, which takes no props and runs `useQuery({ queryKey: ["ops-campaigns", "board"], queryFn: () => client.campaigns.board() })`. The `["ops-campaigns"]` prefix means existing live-update invalidation refreshes it.
  - `RequestChangesDialog(props: { open: boolean; onOpenChange: (o: boolean) => void; campaignName: string; onConfirm: (reason: string) => Promise<void> })`. It's an `AlertDialog` modelled on `BulkReviewActions`. Confirm is disabled until the reason is non-blank, and the Global Constraints copy sits under the textarea.

Decisions:
- The detail page's review panel is inline, not a dialog, so leave `campaign-detail-view.tsx` unchanged. This is a deviation from the spec's "extract": nothing there is reusable as a dialog.
- Card sub-line: `advertiser_org_name` · market · format. Card body follows the same per-stage rules as Task 3, except:
  - no draft column
  - in_review shows "Waiting {n}d" and turns that text `serious` at 3 days or more
  - no impressions figure (spec allows it for v1); show the budget plus Funded/Not funded
  - the reviewer line shows `reviewed_by_email`
- In-review cards get **Approve** (calls `review(id, { decision: "approved" })` and toasts "Campaign approved") and **Request changes** (opens the dialog, then `decision: "changes_requested"`). The buttons call `e.preventDefault()` and `e.stopPropagation()` so the card link doesn't fire. A button shows its loading state while its call is in flight.
- After success or error, `invalidateQueries({ queryKey: ["ops-campaigns"] })`. On error, show `toast.error(formatApiError(e))`.
- Column footer when `total > items.length`: "View all {total}" switches to Table view with the status filter set to that column's first status. Mapping: in_review→submitted, needs_changes→changes_requested, closed→cancelled, scheduled/live/completed→approved.
- Stat strip:
  - "Awaiting review": in_review `total`
  - "Oldest in queue": max age from `submitted_at` among in_review items, as "{n}d", or "—"
  - "Live now": live `total`
  - "Not funded, approved": the count of scheduled items with `funded_at === null`

  This last cell stands in for the spec's "delivery health issues", because the board payload carries no report data in v1. Leave the spec cell as a follow-up.
- Server prefetch: `page.tsx` keeps prefetching the table data. The board fetches client-side and shows column skeletons while loading.

- [ ] **Step 1: Implement** the dialog, `campaigns-board.tsx` and the toggle in `campaigns-view.tsx`.
- [ ] **Step 2: Typecheck and lint.** Run `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/ops" && npx tsc --noEmit && npx eslint "app/(dashboard)/campaigns" components/review`. Expected: clean.
- [ ] **Step 3: Browser check** against the dev DB. Expected:
  - the board is the default, with no Draft column
  - Approve on an in-review card moves it to Scheduled or Live without a reload
  - Request changes with a blank reason stays disabled; with a reason, the card moves to Needs changes
  - approving the same campaign in a second tab first, then clicking Approve here, shows an error toast and the card moves
  - clicking the card body opens `/campaigns/{id}`
  - the Table toggle still offers bulk review and export
- [ ] **Step 4: Docs.** Add a "Campaigns board" section to `docs/ops/OPS-ADMIN.md` covering columns, buttons, the 50-per-column cap and "View all".
- [ ] **Step 5: Commit**
  `git add "apps/ops/app/(dashboard)/campaigns/campaigns-board.tsx" "apps/ops/app/(dashboard)/campaigns/campaigns-view.tsx" apps/ops/components/review/request-changes-dialog.tsx docs/ops/OPS-ADMIN.md && git commit -m "feat(ops): campaigns kanban board with review buttons"`
- [ ] **Step 6: Refresh the knowledge graph.** Run `graphify update .`

---

## Spec addendum (2026-12-16, made while planning)

- The ops board data comes from `apps/api` (`GET /v1/campaigns/board`), not `apps/ops/lib/queries`, because the ops client reads campaigns through the API. Grouping happens in memory, with a 50-per-column cap.
- The detail page's reason UI is inline, so the board gets its own `RequestChangesDialog`. The detail page is unchanged.
- The ops stat strip's "delivery health issues" cell is deferred, because the board payload has no report data in v1. "Not funded, approved" takes its slot.
