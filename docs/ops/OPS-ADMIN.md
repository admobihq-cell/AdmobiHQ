# Ops Admin Console

Internal super-admin platform at **`ops.admobihq.com`** for @admobihq.com staff.

**Deployment:** [DEPLOYMENT.md](../shared/DEPLOYMENT.md) · **API it calls:** [API.md](../api/API.md) · **Ops mobile app:** [MOBILE-OPS.md](./MOBILE-OPS.md) · **APK / OTA:** [MOBILE-BUILDS.md](../shared/MOBILE-BUILDS.md)

## URLs

| Environment | URL |
|-------------|-----|
| Production | `https://ops.admobihq.com` |
| Staging | `https://ops.staging.admobihq.com` |
| Local dev | `http://localhost:3001` |
| Business API | `https://api.admobihq.com` (prod), `http://localhost:3003` (local) |
| Marketing site | `https://admobihq.com` |
| Payload CMS | `https://admobihq.com/admin` |

Ops is **UI-only** for CRUD — entity list/edit/delete calls go to `NEXT_PUBLIC_API_URL/v1/*` via `@workspace/ops-api-client`. Two exceptions read or write Postgres directly in `apps/ops`: server-rendered home, overview, Finances and dashboard stats (read-only; the SQL lives in `@workspace/ops-queries`, which the API also serves under `/v1/ops/finance/*`, `/v1/ops/dashboards/*` and `/v1/ops/action-queue` for ops-mobile), and the integrations ledger (admin-only server actions, see below; the API has matching routes for mobile).

### Routes (dashboard)

**Overview is the landing page.** Sign-in, `/` and `/home` (a permanent redirect for old bookmarks) all land on `/overview`: a compact photo banner under a terracotta wash (the Finances card's brand gradient, deepened for white text) that greets you, holds the page's only range picker (7d / 30d / 90d / all), and carries the period's headline figure (Booked KES when you hold `campaigns` and `finances`, else total submissions), a running-total line of KES booked per day (green when ahead of the previous period, red when behind; `booked` on the campaigns pipeline `trend`), and the top three action-queue items as frosted-glass links (worst tone first, the rest behind "+N more" to Notifications), then a card per public form (its count in the period, the change against the previous window of equal length, and a link to its list; `KpiStrip variant="cards"`) and the charts (submissions per Nairobi day with quiet days as 0 and whole-number ticks, By type as a donut, Drivers by city as a half donut with the top four cities plus Other), then "Where to next" cards. The banner and the dashboard share one `loadOverview` per request (React `cache`). It is the one console page with no permission guard, because every guarded page redirects there when you lack its permission. Instead, each section is cut to your permissions on the server before it reaches the browser ([`overview-scope.ts`](../../packages/ops-contracts/src/overview-scope.ts)): a form's tile and By-type bar need that form's permission (`leads`, `fleet`, `drivers`, `waitlist`, `media_kit`), budget mix needs `leads`, drivers by city needs `drivers`, the submissions-over-time chart needs all five (it is one combined query), CMS health needs `content`, booked budget needs `campaigns` and `finances`, and the action queue and module cards show only the sections you can open. Every other page checks its permission: detail pages (`/support/[id]`, `/driver-applications/[id]`) use their list page's, **Map** needs `drivers` (same as the Fleet dashboard), and Team and Users are admin-only. Settings → Tour is the only other unguarded page, because it holds only your own tour preference.

Overview, **Map**, Campaign Leads, Fleet Partners, Drivers, **Driver Applications**, **Campaigns**, **Media Manager**, **Advertiser orgs**, Waitlist, Media Kit, Announcements, **SOS**, Support, **Finances** (real data from the wallet ledger, payouts and the integrations list, in seven tabs: Overview, Needs attention, Ledger, Wallets, Payouts, Paystack, Tool costs; the **Paystack** tab is the Paystack dashboard inside ops, read live (never cached) through `/v1/ops/paystack/*`: transfer balance, money waiting to settle, collected volume and count for the period; Transactions (every status, with Paystack's reason on failures, find by exact reference or payer email, and an **In Admobi** column: In Admobi, Not credited with a **Sync** button that runs `settlePayment`, or Not an Admobi payment), Settlements (collected, fees, paid out), Transfers (each linked to its payout, or flagged as sent outside Admobi), Refunds (Debited, or Not recorded), Disputes (with the respond-by date); **Sync refunds** imports refunds made in the Paystack dashboard straight away instead of waiting for the nightly run (a dashboard refund skips the "only what's available" check, so if one leaves the org's available balance below zero ops gets an emailed finance alert; refund from Admobi instead), and **Export transactions** opens Paystack's CSV; needs the `finances` permission, and the money stays off the page for anyone without it; the sidebar item carries a badge counting settled Paystack payments nobody has looked at yet (`payments.ops_seen_at` is null); opening the **Ledger** tab stamps them all seen and clears it, and each settled payment also pushes to ops devices and emails `ADMIN_EMAIL`; the Overview shows the live **Paystack transfer balance** (what Paystack holds for transfers; collections Paystack settles to the bank never reach it, so top it up or use Manual Payouts settlement); **Needs attention** is its own tab, so the Overview layout doesn't shift, with payout rows opening the Payouts tab (payment amount mismatches, payments pending over an hour, failed or needs-attention refunds, failed or reversed driver payouts); the Overview has net margin less Paystack fees, **Refund** (org, amount, reason: refunds unused credit to the original M-Pesa/card payments through `POST /v1/ops/payments/refunds`) and **New payout run** (opens the Payouts tab). **Payouts** tab: **New payout run** picks a month and lists approved drivers with payout details (method and last 4 digits only); ops types amounts and **Save as pending** (`finances`); rows stay editable until sent. With the separate `payouts` permission ("Driver Payouts" in Team → Roles), ops can press **Save & disburse** (saves the typed amounts, ticks exactly those rows, and goes straight to the confirmation) or tick pending or failed rows (a header box selects all; ticks survive a save) and press **Disburse**; without the permission both buttons stay visible but disabled, with a note. Each pending row in the Payouts table also has its own **Disburse** button with a confirmation showing the live balance. The confirmation shows the count, total, estimated Paystack fees and the live Paystack transfer balance and is blocked when the balance is short; **Send KES {total} to {n} drivers** moves the rows to Sending and calls Paystack Transfers; the dialog then prints a receipt (one line per driver sent, estimated fees, total, and a **Not sent** list with each reason). A batch Paystack refuses (a 4xx, e.g. "third party payouts as a starter business") is reported under Not sent and the receipt is titled "Nothing was sent" or "Some payouts weren't sent" — never "Payouts sent". Failed rows show Paystack's reason under the status, in the Payouts tab and the run dialog and **Done** closes it. Failed rows get **Retry** (same reference, so Paystack can't pay twice). Status moves to Settled or Failed/Reversed from the Paystack webhook, or from the nightly check after 24 h; drivers get a push and an inbox notice either way; the record-transaction dialog has a "Refund to payer" kind for bank refunds made outside Paystack. Campaign review shows **Funded** with the held amount, or **Not funded**), **Activity** (audit trail), Content (CMS), **Team**, **Users** (customers / admins), Settings (grouped as You, Business, Platform and Health; each person sees only the pages their role can open, and `/settings` opens the first of them: **my alerts**, tour, **company & billing**, **pause switches**, flags, **integrations**, **health**). **Notifications** (`/notifications`) is reached from the header bell rather than the sidebar: a permission-filtered attention queue of open review work and new public-form submissions.

**Dashboard loading states.** Overview, Finances and the four dashboards (`/dashboards/campaigns|fleet|advertisers|support`) each have a `loading.tsx` plus a keyed `<Suspense>` around the open tab. Both use the per-tab shapes in [`components/dashboards/dashboard-skeletons.tsx`](../../apps/ops/components/dashboards/dashboard-skeletons.tsx), built from the shared primitives in [`@workspace/ui` `dashboard/dashboard-skeletons.tsx`](../../packages/ui/src/components/dashboard/dashboard-skeletons.tsx) (hero, KPI strip, chart, list, ledger, toolbar). They mirror each tab's real card grid (hero + KPI strip, chart cards, queue, ledger) so nothing jumps when data lands. Fleet, Advertisers and Support take `money` / `safety` flags because those sections only render for viewers with the permission. Page headings live in [`dashboard-header.tsx`](../../apps/ops/components/dashboards/dashboard-header.tsx) so a page and its `loading.tsx` share one copy. Every Finances tab has its own shape (Needs attention, Ledger, Invoices & quotes, Wallets, Payouts, Paystack, Tool costs), and `LedgerSkeleton` takes `summary` / `tabs` / `actions` / `search` so it matches the `LedgerCard` it stands in for; the quote/invoice editor routes have their own `finances/documents/loading.tsx`. Change a tab's layout and its skeleton together.

**Table pagination.** `LedgerCard` (`@workspace/ui`) pages its rows itself, 25 a page with Previous/Next and a "Viewing 1–25 of 80" line, unless the caller passes a real `footer` because the list is paged on the server (Paystack, customer transactions); `note` adds context to that line. The ops `DataTable` takes `pageSize` for lists fetched whole (integrations, content drafts, team, admins); entity pages page on the server with `TablePagination`. In the Ledger, money in shows green with a `+` and money out red, in the rows and the Net tile. `Skeleton` only pulses under `prefers-reduced-motion: no-preference`.

### Product tour

`/settings/tour` (also in ⌘K as "Settings · Product tour") lists searchable chapters for each queue and task: reviewing driver applications and campaigns, answering an SOS, writing an invoice, recording a wallet top-up, messaging advertisers, adding staff. Each chapter opens the pages it covers. The first run plays once per account and only covers areas the role can open. Details: [PRODUCT-TOUR.md](../shared/PRODUCT-TOUR.md).

### Search (⌘K)

The header **Search** button (or ⌘K / Ctrl+K anywhere) opens the command palette: recent picks, every page the role can open (including the finance and settings tabs), quick actions (new invoice or quote, payout run, record a transaction, new announcement, switch theme), and records from `GET /v1/ops/search`.

Typing an ID jumps straight to it: `#42` or `42` (support case, campaign, SOS, payout), `INV/2026/0001`, `inv-2026-1` or `QT 2026 12` (any separator, any case), or a payout reference (`adm-payout-…`). Anything else matches names, subjects, emails and references. `%` and `_` match literally.

Each record group needs the permission of its list screen, and admins see all: SOS (`safety`); support cases (`support`); campaigns and advertiser orgs (`campaigns`); invoices and quotes, statements and payments (`finances`); payouts (`finances` or `payouts`); driver applications (`driver_applications`); drivers (`drivers`); fleet partners (`fleet`); leads (`leads`); waitlist (`waitlist`); media kit (`media_kit`). Results show at most 5 per group. Nothing is fetched until you type, so opening the palette never wakes the database.

### Live toasts

Ops holds a live stream (`GET /v1/ops/live`). Every event refetches the affected queue and re-renders the sidebar counts. A toast appears only for what the role may see:

| Event | Toast | Needs |
|---|---|---|
| Driver SOS | "SOS reported" in amber, low tone, **stays until dismissed**, Respond → `/sos/<id>` | `safety` |
| Campaign submitted | "Campaign submitted for review", Review → `/campaigns/<id>` | `campaigns` |
| Payment settled | "Payment received", Ledger → `/finances?tab=ledger` | `finances` |
| Support case opened | "New support case", Open → `/support/<id>` | `support` |
| Driver application submitted | "New driver application", Review → `/driver-applications/<id>` | `driver_applications` |

The **Alert sound** button on `/notifications` mutes tones on this device.

### Dashboard charts

**Finances → Overview** opens with two cards:
- **Revenue** (two columns wide):
  - The revenue figure with its change and **Net margin** with a % of revenue pill.
  - A daily revenue column chart (monthly past 120 days; `trend` in `queryFinanceOverview`, filled by `bucketSeries`).
  - Tiles for Driver payouts, and for Tools and Paystack fees.
- **Cash position:** Money in (top-ups and online invoices) with its change and a trend line, Paystack fees on invoices when there are some, Wallet funds held, and the live Paystack transfer balance.

Below them, **Where revenue went** is a cash-flow Sankey (revenue categories → Revenue → driver payouts, Paystack fees, tools, net margin). A loss shows as a **Shortfall** source instead of a negative margin (`financeFlow` in `@workspace/ops-contracts`).

On the other dashboards:
- **Support & safety:** **When cases come in**, an activity grid of cases opened per day.
- **Fleet:** **Payouts by month** is stacked columns.
- **Funnels** use the ribbon style.

### SOS (driver safety incidents)

Sidebar **SOS** (permission: `safety`), placed above Support — an emergency
queue that sorts below the helpdesk is a queue nobody checks first.

The list is ordered by acknowledgement, not recency: unacknowledged incidents
float to the top regardless of the active sort, a live clock counts up beside
each one and turns red past `ACK_TARGET_SECONDS` (5 min), and a red banner
counts all of them, including any that filters, sorting or the page hide, with
**Show new reports** to open just those. If that count fails, the page says so
and offers **Retry**: it never reads as "none waiting". The list is read every 15s while anything is live and
every 60s when quiet. The count is read every 15s, and when it finds a new report
that isn't shown, the list is read again at once.

| Action | Effect | Driver-visible? |
|--------|--------|-----------------|
| Acknowledge | Stamps `acknowledged_at` + reviewer email (first time only) | **Yes** — notification row |
| Mark in progress | Status → `in_progress` | Thread entry |
| Resolve | Status → `resolved`; **resolution note required** | **Yes** — note is shown to them |
| Cancel | Not available to ops — only the driver can cancel | — |

**Log an SOS** is for a driver who phones in: find them, or type a name or number.
The report starts as new and alerts everyone, like one from the app. If nobody
answers, all ops staff are alerted again after 3 minutes and every admin after 10,
whatever their alert settings say. A reply to the driver counts as acknowledging.

Detail view: driver card with `tel:` and WhatsApp links, coordinates plus a
Google Maps link, the photo gallery (served through the authenticated proxy),
and a thread supporting **internal notes** the driver never sees. Full design:
`docs/shared/SAFETY-SOS.md`.

### Campaigns (advertiser review)

Sidebar **Campaigns** (permission: `campaigns`) — list + detail for advertiser submissions. Pending badge counts `status: "submitted"` (same generalized `pendingCounts` map as Driver Applications).

**Calendar.** The third layout beside Board and Table ([`campaigns-calendar.tsx`](../../apps/ops/app/(dashboard)/campaigns/campaigns-calendar.tsx)), a month at a time:

- **Campaigns** shows every non-draft campaign as a bar over its dates, filtered by area, status and advertiser.
- **Area fill** shows the share of each area's space sold on each day. Select a day to see each time of day, what's free and who holds it. "Over" means more is sold than there is.
- **Screen hours** is where ops sets what's for sale: on a typical day, how many hours all screens together spend in each area at each time of day. Empty means not limited; 0 means nothing for sale. Update it when taxis join or leave. Until screens report GPS these are estimates typed by hand.
- Approved campaigns with no space booked (approved before space was tracked) are listed on top with **Book space**. That books even over a full area, because the campaign was already agreed.

How space is counted and held is in [APP.md](../customer/APP.md).

**Book for a customer.** For someone who called or emailed and has no account. **Book for a customer** on Campaigns (or **Book campaign** on a lead, which fills in what they sent) opens `/campaigns/book`:

1. Enter the customer and the campaign. If they may already be in Admobi, the page says who, so their campaigns stay in one place.
2. Choose how long to hold the space: 1 to 7 days, 3 by default, never past the first day of the campaign. Nothing runs unpaid; the space frees itself when the time is up.
3. They get an emailed link where they pay and add artwork without signing in. You can also copy the link into WhatsApp. Each email or copy makes a new link and the older ones keep working. Cancelling the booking, or changing the contact's email, turns them all off.

The ops phone app can do all of this too: [MOBILE-OPS.md](./MOBILE-OPS.md#book-for-a-customer).

**Waiting** (beside Calendar) lists bookings not yet in review. The booking card on the campaign has **Resend email** (also offered right after booking), **Change hold**, **Edit**, **Add artwork** for files they sent you (from your computer or the [Media Manager](#media-manager)), **Send for review** and **Cancel booking**. **Record payment** (needs `finances` as well) is for bank or paybill money. **Cancel booking** works until the campaign starts, also for a paid or approved one: the space is freed, the links stop working, and what wasn't spent becomes credit on their account. A rejected campaign can't be cancelled.

If payment arrives after the hold ended and the space has gone, the money is kept on their account, the booking shows as unfunded, and both ops and the customer are told, so you can move the dates or refund.

Nobody can log into the organization until the customer claims it: after paying they can ask for an account link, which only works for the email on the booking. See [AUTH.md](../shared/AUTH.md).

**Board / Table.** The list opens on a **Board** (toggle persisted per browser under `admobi.ops.campaigns.view`; [`campaigns-board.tsx`](../../apps/ops/app/(dashboard)/campaigns/campaigns-board.tsx)). Columns come from `campaignStage()` in `@workspace/ops-contracts`, the same helper the advertiser board uses: In review → Needs changes (changes requested or rejected) → Scheduled (approved, not yet flying, including undated) → Live → Completed, plus Closed (withdrawn). Drafts are not shown. Columns are a fixed height (`min(70dvh, 720px)`, at least 384px) and their cards scroll inside them, with no visible scrollbars (the board scrolls sideways the same way). Completed and Closed start collapsed to a narrow strip, and In review and Needs changes are a strip while empty; the others are open even when empty; any column folds with its « button and opens by clicking its strip, remembered per browser (`admobi.ops.campaigns.board.columns`). In review and Needs changes open whenever they hold campaigns; folding one is not remembered, and lasts only until its count changes or the page reloads. Open columns are 300px and shrink to 240px before the board scrolls. Columns past either edge get a fade and an arrow button. While loading, the route and the view show a board-shaped skeleton (`KanbanBoardSkeleton`) under soft-tile stat skeletons (`KpiStripSkeleton variant="cards"`). Data is `GET /v1/campaigns/board`: every non-draft campaign grouped in memory, newest first (in In review, budget being added to an existing campaign comes first), **50 cards per column** with the true total in the header; a capped column gets **View {status} in table** (e.g. "View approved in table"), which switches to the Table filtered by that one status; the table filters a single status, so for Needs changes it opens changes requested only, and for Scheduled / Live / Completed it opens every approved campaign. Cards show the company, market and format, a stage line ("Waiting 3d", red from 3 days; the review note with "Waiting on advertiser · 4d" since the review; "Starts in 5 days" with Funded / Not funded; a neutral flight bar when live), budget, and who reviewed it and when. No stage badge, since the column names it: only **Rejected** gets a pill, and Closed cards keep their status badge so an unexpected status is visible. In-review cards carry **Approve** and **Request changes** (asks for a reason the advertiser sees verbatim); Reject stays on the detail page. Both call the same `PATCH /v1/campaigns/[id]/review` as the detail page; if someone else decided first, the error toasts and the board refetches. Above the board, figures the column counts don't give: Oldest in queue ("Queue is clear" when empty), Approved, not funded, Starting this week and Ending this week (next 7 Nairobi days). These four read only the loaded cards, so they can under-count once a column passes 50. The Table has search, filters (status, area, when it was submitted, open artwork changes, newest first or longest wait first), bulk review and export. A **New artwork to review** or **New artwork to load** pill, on cards, in the Status column and in exports, marks a campaign with an open artwork change; the artwork filter finds the same campaigns. **Adds budget** marks a submitted campaign that adds budget to one that still exists. "Longest wait first" is the review queue: those campaigns first, then everything else by when it was submitted (`campaignPage` in `apps/api/lib/queries/campaigns.ts`, shared by the list and the export). The layout can be in the address too (`?layout=board`). An address that holds filters or a page opens the Table, whatever this browser used last.

| Decision | Effect | Advertiser-visible reason? |
|----------|--------|----------------------------|
| Approve | Status → `approved`; flight phase derived from dates | No |
| Request changes | Status → `changes_requested`; campaign editable again | **Yes** — required |
| Reject | Status → `rejected` | **Yes** — required |
| Unapprove | Walks an approval back (with reason) | **Yes** |

**New artwork on an approved campaign.** The campaign page shows a **New artwork** card with the old and new files side by side. **Approve new artwork** or **Reject** it (the advertiser reads the reason word for word). After approving, load it on the screens, then press **Mark as loaded**: only then does it replace the old file on the campaign, and the advertiser is told. Until then keep the old artwork on. A video has to be watched here, because the phone app can't play it. If the advertiser withdraws the file or sends another while you are deciding, the step closes and the card says so; check the new file before you decide.

**Advertiser feedback.** When the advertiser has answered the feedback email, the campaign page shows each score out of 5 with its comment and date.

**Linked campaigns.** Extensions and added budget are listed on the campaign page. Each is paid for and runs by itself, so stopping one doesn't stop the others. If the original was withdrawn or unapproved while this one is in review or running, the page says so at the top: ask the advertiser what they want.

**Bulk review** (Campaigns and Driver Applications): tick rows, then **Approve** or **Reject** in the selection bar. A confirm step states the count. Reject asks for one reason, and every selected advertiser or driver sees it. Only rows still `submitted` change; anything already decided is skipped and counted in the toast ("2 approved, 1 skipped (not in review)"). Bulk never walks back an approval, and has no request-changes option; both stay on the detail page. Each row gets the same audit entry, notification and email as a single review.

Creative tiles use the authenticated ops file proxy (image lightbox / `<video controls>`) and show `checkCreativeDimensions` compliance. Do not confuse with **Campaign Leads** (marketing `/start-campaign` form) — that is a different entity and alert type (`campaign` vs `campaign_submission`).

### Advertiser orgs

Sidebar **Advertiser orgs** (permission: `campaigns`) — directory of `AdvertiserOrg` rows (each with the owner's profile photo or initials, billing email, amber "No billing email" / "No KRA PIN" flags, members, live vs total campaigns, wallet balance, and last activity) plus detail: active members and roles, pending invitations, org campaigns (links into Campaigns detail), and the same allowlisted activity projection advertisers see. Campaign detail **Company** links here when `org_id` is set, and **Created by** names the org member who authored the campaign (resolved from the retained `Campaign.clerk_user_id`). ops-mobile has the same list + detail under **Browse → Advertiser organisations**.

A deleted org is **retired**, not removed: it stays in this directory as "Java House (former advertiser)" with its campaigns, payments and history, but no members. Campaigns detached before retirement existed (`org_id` null) show as "Former advertiser". People who left show as "(former team member)", deleted drivers as "(former driver)", and ops users no longer on the team as "(former staff)" — see docs/shared/DATA-PROTECTION.md.

### Account controls (bans, suspensions, payout holds)

Ops admins only, except a payout hold, which needs `payouts`. Someone who can't use a control doesn't see it. What each one blocks is in [SECURITY.md](../shared/SECURITY.md#bans-suspensions-and-payout-holds).

- **Where.** Click a name in **Users** for that person's page (`/users/customers/[id]`, `/users/drivers/[id]`): details, controls, notes and warnings, and the staff history. An organization's page has the same for the organization, plus its removed members. A driver application links to the driver's page under **Account and access**. A payout hold can also be placed and released in **New payout run**, where a held driver can't be ticked or sent.
- **Placing one.** The dialog says what happens and what keeps working, and asks for two texts: a **private reason**, for staff only, and the **message they will read**. Then type the name to confirm. A suspension of a person needs an end date; for an organization it's optional. A payout hold has only the private reason, and the driver isn't told.
- **If the sign-in service is down**, the dialog says so and shows the user id to copy. Typing the id instead of the name lets a ban through without waiting.
- **"Blocked, still signed in"** means the block is in place but their sessions couldn't be ended. Press **Try again**. They can't use the app meanwhile.
- **If the answer is lost**, the dialog looks again before it says anything, so it never calls a saved ban a failure.
- **The only owner.** When nobody else can run the person's organization, their page says so and links to **Move ownership** on the organization's page.
- **A repeat sign-up** is a hint: a banned person had the same email or phone number. It isn't proof, and blocks nobody. **Open the banned account** leads to the other person.
- **Someone who deleted their account** has no page any more. If a ban, suspension or payout hold still stands, their address shows only that, with the button to lift it; type the user id to confirm. The way there is the repeat sign-up hint, or the user id in the address (`/users/customers/[id]`): they are no longer in the **Users** list.
- **Bookings for a suspended organization** can't be made, and an existing one can't get a longer hold or a changed campaign. Its contact can still be corrected.
- **Campaigns of a suspended organization** can't be approved, one by one or in bulk, and neither can new artwork: the button is off and says why. Rejecting and asking for changes still work. Before a running campaign is unapproved, ops is warned that it can't be approved again until the suspension is lifted.
- **A payment for a suspended organization** that came from a booking link alerts finance by email, with who to contact and how. The customer gets a receipt that names the booking and a note that someone will be in touch. We don't tell them automatically that it is held.

### Media Manager

`/media` (after Campaigns in the menu) keeps the team's own files: PNG, JPG, GIF and MP4 up to 50 MB. Anyone with `campaigns` **or** `announcements` sees and manages all of it. It is the same screen advertisers have (folders, stars, search, filters, grid and list, rename, move, delete), from [`packages/ui/src/components/media`](../../packages/ui/src/components/media); each app passes in its own data and words. Folder and view are in the address. Stars are your own, everything else is shared.

- **Private.** Files are stored in Cloudinary like advertisers' files, under `ops-media/`, and shown through the API. Advertisers never see this library, and it never shows theirs.
- **Details** in a file's menu has its description and everywhere it is used: coming greetings, sent messages and bookings.
- **In a message:** see [Pictures](#pictures).
- **In a booking:** **Add artwork → From the Media Manager** makes the customer's own copy in their Media Manager, under your name. It gets the same checks as an upload, and a file that is already on the booking isn't added twice. Changing or deleting either file never touches the other.
- **Deleting** is for everyone and can't be undone. The question names the coming greetings that use the file. They keep their picture, and so do messages already sent and bookings.
- **Pictures from before the Media Manager** are here too. Only the 1200×600 copy of them exists, so they work in messages but not in bookings.
- **Uploads** stop after a minute plus the time the file needs at 8 KB a second, which is 1 hour and 48 minutes for 50 MB ([`send-to-storage.ts`](../../packages/ops-api-client/src/send-to-storage.ts)). A picker can be closed while a file uploads: it still arrives here.

The picker ([`ops-media-picker.tsx`](../../apps/ops/components/media/ops-media-picker.tsx)) is one component. A new place to use a file passes its own `check`, and adds its kind to "used in" in [`media-store.ts`](../../apps/api/lib/ops-media/media-store.ts).

### Announcements

Compose supports merge tags `{{first_name}}` (Clerk) and `{{org_name}}` (active `AdvertiserOrg` membership). Org name is filled for customer recipients only; drivers and anonymous tokens get the tag stripped. **Personalise** buttons under the message insert a tag at the cursor of the last-focused field (title or message).

The composer ([`announcement-form-dialog.tsx`](../../apps/ops/app/(dashboard)/announcements/announcement-form-dialog.tsx)) has the form on the left and a live phone preview on the right ([`announcement-preview.tsx`](../../apps/ops/app/(dashboard)/announcements/announcement-preview.tsx)). The preview runs the same `renderAnnouncementTemplate` the API uses (now in `@workspace/ops-contracts`) with sample values “Jordan” / “Acme Ads”, and has a Customer / Driver switch when both audiences are targeted, since drivers lose `{{org_name}}`. Title and message show live counts against the push limits (65 / 178). A picture is chosen from the Media Manager, see [Pictures](#pictures). **Review & send** opens the confirmation on top of the composer, so Cancel returns to the draft. If a send gets no answer (a timeout or a server error), the message says it may already have gone out and the list refreshes; check it before sending again.

Record views and edit forms on the generic list pages (Campaign Leads, Fleet Partners, Drivers, Waitlist, Media Kit, via [`entity-page.tsx`](../../apps/ops/components/entity/entity-page.tsx)) open as a floating sheet on the right (`<SheetContent floating>` from `@workspace/ui`), so the table stays visible behind it; delete and bulk confirmations stay as centred alerts.

Clicking a row's message or the eye icon opens the detail view, a floating right-hand sheet ([`announcement-detail-dialog.tsx`](../../apps/ops/app/(dashboard)/announcements/announcement-detail-dialog.tsx)): the same preview at the sent time, the raw template when it used merge tags, a delivery bar (reached / device no longer registered / awaiting a receipt, out of `target_count`), status, type, audience, and Delete / Resend. People who turned a type off only get the inbox note, so some receipts never come; the sheet says so.

Banned and suspended people, and members of suspended organizations, get no announcements and aren't counted. A phone nobody is signed in to still gets the app-wide ones.

#### Messaging advertiser organizations

The composer's **Organizations** tab sends to chosen advertiser organizations instead of whole apps (`POST /v1/notifications/broadcast-orgs`, separate from the app-wide broadcast, which is unchanged). Pick organizations, then **Owners & admins** (default: the Owner plus anyone holding the role named Admin) or **Everyone** (all active members; removed members are never messaged). Channels are any mix of **In-app notice** (web bell and the app inbox), **Push** (customer mobile app, signed-in members only, never anonymous devices) and **Email**. The send button and confirm dialog show how many people in how many organizations it reaches, from `POST /v1/notifications/broadcast-orgs/preview`; a send is capped at 500 organizations and organizations with nobody eligible are counted out, not failed.

Emails are personalised per person, say why they got it ("owner or admin of {org}"), and carry reply-to `support@admobihq.com` (`SUPPORT_EMAIL` overrides it), so a reply lands in the support inbox. They go out through Resend's batch endpoint, 100 a call. Org messages are stored with `audience = "orgs"` and an empty `target_apps`, so they never appear in the public announcements feed. History shows them as "N organizations · owners & admins", the detail sheet adds channels and email sent/failed counts, and **Resend** is not offered for them.

**Templates** (the Sent / Templates switch under the page heading) are reusable wording kept in `announcement_templates`: a name, what it is for (dormant, short of funds, rejected repeatedly, spend down, general), the notification title and message (65 / 178 characters), the email subject and body, and which channels are ticked by default. Five ship seeded (Dormant check-in, Short of funds, Rejected repeatedly, Spend down, Need a hand?). Placeholders are `{{first_name}}` and `{{org_name}}` only; anything else (`{{name}}`, `{first_name}`) is rejected on save and on send. Archiving hides a template from the picker but keeps it on past sends. Picking a template in the composer fills every field and they stay editable; **Custom message** starts blank. API: `GET/POST /v1/ops/announcement-templates`, `PATCH/DELETE /v1/ops/announcement-templates/[id]`.

**Holidays** (the third tab, `?view=holidays`, [`holidays-panel.tsx`](../../apps/ops/app/(dashboard)/announcements/holidays-panel.tsx)) lists the greetings of the coming 12 months. They go out by themselves soon after 08:00 Nairobi time (Vercel starts the job some time within that hour), while the `holiday_greetings` flag is on. While it is off, the list says so and the switches are still saved.

- **Dates.** New Year, Labour, Madaraka, Mazingira, Mashujaa, Jamhuri, Christmas and Boxing Day are fixed, and Easter is worked out. Ramadan, both Eids, Islamic New Year, Mawlid and Diwali show an expected date, and **nothing is sent until someone confirms it**. Ops gets an email and a phone alert in the week before, the day before and on the expected day itself. If nobody confirms in time, the job's result in Health says which greeting was missed. Only a day within three days of the expected one can be confirmed. Confirming today sends at once, or from 08:00 when it is still night. Expected dates come from the Umm al-Qura calendar, and for Diwali from drikpanchang.com for Nairobi, listed up to 2035. For Diwali 2027 we expect 28 October, and the list says that many calendars show 29 October. When a Muslim holiday falls twice in one year (Ramadan in 2030, Eid al-Fitr in 2033), the list asks ops to add the second by hand, until somebody does.
- **The switch.** Every row has one, and it saves at once. It is locked once the greeting is sending, sent, skipped or past. Turning one on never confirms its date. Turning one on that is due today can send it at the next run, so it asks first. After 17:00, when the last run was due, it says it may be too late today. Off carries over to next year; **Skip** is for this year only. Islamic New Year, Mawlid and Boxing Day start off.
- **Changes.** Who gets it, channels, wording and picture. They carry over to next year.
- **Add a holiday** is for one that isn't listed, from tomorrow to 12 months ahead. It is refused when one with nearly the same name ("Christmas", "christmas day") is within three days, and so is renaming or moving one into that. The next day of a yearly holiday, listed or added, counts even before the list shows it. It shows **This year only** or **Every year**. With **Repeat every year**, next year's greeting is planned the day after this one, with the same day, month, wording, picture, channels, audiences and switch; 29 February becomes 28 February in other years. Two added holidays with the same name are always separate: neither stops or moves the other's later years. Two **yearly** ones with nearly the same name can't be within three days of the same day of the year, also across New Year: adding, changing or pressing Repeat is refused, and so is a yearly copy of a listed holiday with a fixed day. A yearly holiday that was skipped this year still counts, because it comes back next year by itself. To greet people this year after all, add it again for **This year only**. When a yearly one would meet another with that name (a moon holiday moves each year), only one greeting is planned that year: the one already on the list, then the listed holiday, then the one added first. **Stop repeating** also removes next year's greeting, unless somebody has already changed it.
- **Who gets it.** Members of advertiser organizations, and approved drivers. Each person gets one greeting. Someone who is an advertiser and a driver with the same email address is greeted as an advertiser. Someone who turned greetings off only gets the inbox note. Banned people and members of suspended organizations get nothing. When addresses can't be looked up, people who might be greeted twice, or might be somebody banned, are left out of that run and counted in its result. The wording is the same for everyone: we never guess or store anyone's religion.
- **Two holidays within a day** don't both go out in full: one does, and the other goes to the inbox only. Listed holidays come before added ones, then those with an email, then one that already went, then the earlier. A greeting is only kept to the inbox when the other one goes to everybody it would. The list says which.
- **Once, and never late.** A day that was missed stays missed, and switching the flag on sends nothing from before. The job runs at 08:00, 11:00, 14:00 and 17:00, and a later run sends only what is left; nobody gets it twice. The job starts no greeting before 08:00 or after 18:00, even when someone runs it by hand. Confirming today's date in the evening is different: a person chose it, so it sends at once, until midnight, and the question says so first. If a greeting was due and never started, the next run says so once in Health, for up to three days. Until it is done it stays on **Sending**. Failed messages are emailed to the team at once, and ones there was no time for only after the last run. A message is tried three times; after that the team is told it won't be tried again. Messages that will be tried again are counted separately. **Holiday greetings** in **Settings → Health** can be run by hand too, until midnight. One that is still unfinished then is closed the next day, and the team is told how many people it reached, out of everyone it was for, those left out included: **Sent** if anybody got it, **Failed** if nobody did.
- **History.** Each greeting is one row in **Sent** (`audience = "holiday"`), without Resend or Delete.

#### Pictures

A message to whole apps, a message to organizations and a holiday greeting can each have one picture, chosen from the [Media Manager](#media-manager) or uploaded to it there and then ([`picture-field.tsx`](../../apps/ops/app/(dashboard)/announcements/picture-field.tsx)). `?view=pictures`, the old tab, opens `/media`.

- **What can be chosen.** PNG and JPG. Videos and GIFs stay in the list, with the reason they can't be used.
- **A public copy.** Emails and phone alerts load a picture without signing in, so choosing a file makes a public copy on Vercel Blob, cut to 1200×600 around the middle. The file remembers it: choosing it again makes no second copy. A file without a description asks for one first, which is read out to people who can't see the picture.
- **Where it shows.** In the inbox of all four apps, in the phone alert (Android only for now) and in the email. Phones and inboxes can hide pictures, so the message has to make sense without it. Sending never loads the picture, so a broken one can't stop a send.
- **Only ours.** A message accepts a copy made here, or a picture uploaded by an older phone app. Any other address is refused, including an advertiser's file.
- **Changing a description** also changes it on the coming greetings that use the picture, not on messages already sent.

On the **Advertisers dashboard**, "Accounts at risk" has a tick box per row and a **Message** button per row (visible only with the `announcements` permission). Messaging one or several accounts opens `/announcements?orgs=1,2&intent=dormant`: the composer on Organizations with those accounts picked and the template for their shared blocker applied (a mix of blockers loads the general one).

### Network map (demo fleet)

Ops web **Map** (`/map`) shows a **simulated** fleet: no GPS or screen data is wired yet, and the rail footer says so. The simulation is in [`@workspace/geo/demo-fleet`](../../packages/geo/src/demo-fleet/), shared with the [phone app's map](./MOBILE-OPS.md#network-map) so both show the same vehicles and ads at the same moment; the website's panels and markers are in [`components/maps/demo-fleet/`](../../apps/ops/components/maps/demo-fleet/):

- [`fleet.ts`](../../packages/geo/src/demo-fleet/fleet.ts) — 13 made-up vehicles (taxi-tops + delivery bikes, active / idle / offline), zone geotargeting (the eleven made-up advertisers live in [`@workspace/ops-contracts` `demo-ads.ts`](../../packages/ops-contracts/src/demo-ads.ts), shared so the marketing site's products page rotates the same ads), and the simulation. Position, the ad on screen, "up next" and the play log are pure functions of wall-clock time (15 s slots), so the marker, popup and detail rail always agree. Routes in `routes.json` are real road centrelines fetched once from the public OSRM router.
- Click a vehicle (or a row in the rail) for a popup with the live 3:1 (taxi) or 1:1 (bike) screen; **Open details** swaps the rail for the vehicle: now playing, location, play log, zone rotation, screen health, driver. The camera follows the vehicle until you drag the map. Esc steps back.
- **Markets (H3)** — the six campaign-wizard markets (CBD, Westlands, Karen, Kilimani, Mombasa Rd, Eastlands) as sets of H3 resolution-8 cells from [`@workspace/geo/markets`](../../packages/geo/src/markets.ts) — the same keys as `marketZoneIds` in pricing and the same resolution as the planned audience index. The fleet looks up a screen's zone in `market-shapes.json`, those same cells written out as coordinates, because `h3-js` can't be loaded on a phone (`npx vitest run -u` in `packages/geo` rewrites it after an anchor changes, and the test fails if it's out of date); road outside every market plays the run-of-network rotation. A market pulses when a screen's next spot is booked from it.
- **Campaigns tab** — every campaign with screens showing it now and plays since 06:00. Picking one shades its booked markets' hexes in its colour (chips show each market's pricing tier), fades every vehicle not showing it, and shows plays today, est. views (illustrative: plays × a per-zone traffic factor) and the next airing when it's between spots.
- **Needs attention** (Vehicles tab) — offline screens, panels ≥ 42 °C, weak signal, firmware behind. Each row opens the vehicle.
- **Deep links** — the address bar tracks the view: `/map?vehicle=KDH-482T` opens a vehicle, `/map?campaign=savanna-air` a campaign. **Copy link** in either view copies it.
- Vehicle sprites in `public/demo-fleet/vehicles/` are Blender renders — regenerate with [`scripts/render-demo-vehicles.py`](../../apps/ops/scripts/render-demo-vehicles.py) (instructions in its header).
- Ad clips in `public/demo-fleet/ads/` are 640×360 stock footage from Pexels (free licence, no attribution required; don't redistribute the files standalone): Safari Cola ← 4465062, Pesa Mint ← 7821646, Nairobi Nights ← 3042698, Soko Fresh ← 15645011, Kahawa House ← 6950167, Mtaa Kicks ← 7644257, Savanna Air ← 11282762, Chakula Express ← 8627109, Kasi 5G ← 6754320, Fit254 ← 4367572, Tatu Heights ← 4783895 (`pexels.com/video/<id>`). Brand names and copy are drawn over them in code.
- Self-check: `npm test -w @workspace/geo`.

When real telemetry lands, replace `poseAt` / `playAt` / `playLog` with API data — the UI only reads those.

### Activity / audit

Ops web **Activity** (`/activity`) and ops-mobile Activity list events from `GET /v1/audit`. A filter value it doesn't know gets a 400, never the whole list. Anything new that is written to the log needs its `entity_type` in `AUDIT_ENTITY_TYPES`; a test checks this.

- Rows are written by the API after successful mutations (ops CRUD, bulk, broadcasts) and public form submissions.
- Each event stores `app`, `actor_type`, `actor_email`, `action`, `entity_type`, `summary`, and `created_at`.
- Apply the table with `npm run db:ops-schema -w web` (see [`ops-schema-additive.sql`](../../apps/web/prisma/scripts/ops-schema-additive.sql)).
- Future customer apps: record from API handlers via `recordAuditEvent` — never from the client. Details in [DATA-LAYER.md](../shared/DATA-LAYER.md).

### List page toolbar

Every ops list page uses the same toolbar, from `components/ui/table-toolbar.tsx`: a search box, the page's filters, an **Export** menu, and page actions (e.g. **Add**). Ticking rows (`lib/use-row-selection.tsx`) shows a bar with the count, the page's bulk actions, **Export selected**, and clear. Changing the page, page size, search or any filter clears the selection, so rows you can't see are never exported or acted on. **Team → Roles** is the exception: it's an editable permission matrix (rows are permissions, cells are per-role checkboxes), so it has search and export but no row selection. **Notifications** is a feed, not a table, and has neither.

Campaigns, Driver applications, Advertiser orgs, Campaign leads, Fleet partners, Drivers, Waitlist, Media kit, SOS, Support, Announcements, Activity and Users go through `components/entity/list-toolbar.tsx`, which builds the filter menus from `OPS_LISTS` in `@workspace/ops-contracts`. To add a filter, add it there and in the list's `where` in `apps/api/lib/queries/list-filters.ts`. The lists that load everything at once (Team, Integrations, Content) still keep their filters on the page only.

**Filters in the address.** `lib/use-list-params.ts` keeps the filters, page, rows per page and sorting in the address, so Back, Forward, refresh and a link sent to a colleague all show the same list. A value that makes no sense is treated as not there. If it was a filter, a note above the table names it, because the list then shows more than the link meant. The Finances tabs keep their filters in the address too, without saved views. Vercel Analytics gets the page only, without the query, because a search can be a name or phone number (`components/page-analytics.tsx`).

**Saved views.** **Views** keeps a set of filters under a name, for one list. Only the person who saved a view can see it, up to 30 per list. A view holds filters only, never the page or the results, and "Last 30 days" stays the last 30 days. One view per list can be the default: it opens when you come to the list with nothing in the address. SOS has no default view, so a plain link to it always shows every report (the API refuses one too). Drivers and Customers under Users share their view names and their one default, and the page says so. **Clear filters** puts `?all=1` in the address, so a refresh keeps showing everything. API: `GET/POST /v1/saved-views`, `PATCH/DELETE /v1/saved-views/[id]`.

### Exports

The **Export** menu has the **visible page** and, when more rows match than fit on it, **All N matching**. The selection bar has the **selected rows**. All come as Excel, PDF or CSV, with the columns in `LIST_EXPORT_COLUMNS` (`@workspace/ops-contracts`). ID numbers, payout numbers and internal notes are never among them. A person's status in the Users file is our restriction first (Banned, Suspended, Payouts on hold), as on the page. A PDF with more than 10 columns, such as Campaigns, is printed sideways. Filenames come from `exportFileName()`.

**All matching** is made by the API (`POST /v1/ops/exports`), with the same permission and the same filters as the list. Limits: 10,000 rows for Excel and CSV, 500 for PDF. Over the limit there is no file, only a message asking for narrower filters, so a file is never cut short without saying so. One person can make 20 exports in 10 minutes, 5 for Users. Each one is recorded in Activity before the file is sent; if it can't be recorded, there is no file. Cells that start like a formula are made safe. Column sorting doesn't change the file: it is newest first, or longest wait first when Campaigns is filtered that way, and the menu says which. If people join or leave while the Users list is read, it is read once more, then refused with a message, so nobody is silently missing.

The visible page and the selected rows:

| Format | Built where |
|--------|-------------|
| CSV | In the browser (`toCsv` from `@workspace/ops-contracts/format`, re-exported by `lib/format.ts`) |
| XLSX | In the browser, styled header row (`buildStyledXlsx` in `@workspace/ops-contracts/xlsx`, `exceljs`) |
| PDF | Rows are posted to `POST /v1/ops/documents/export`, which renders the `EntityExportPdf` template with `takumi-pdf` (logo, footer, page numbers). See [API.md](../api/API.md). |

### Integrations ledger

**Settings → Integrations** (`/settings/integrations`, ops admins only via `requireOpsAdmin`) tracks every third-party tool and subscription: category, purpose, plan, cost, currency, billing cycle, status and owner. Rows live in the `Integration` table. The console writes them with server actions in `app/(dashboard)/settings/(prefs)/integrations/actions.ts`; ops-mobile reads and writes them through `GET/POST /v1/ops/integrations` and `PATCH/DELETE /v1/ops/integrations/[id]` (ops admin; each write is audited). Both paths validate with `integrationInputSchema` from `@workspace/ops-contracts/integration-costs`, and the API's totals are that package's `totals()` over `queryIntegrations` in `@workspace/ops-queries`. The view rolls every subscription up to monthly USD and KES totals with a by-category pie chart. Exchange rates are constants in [`packages/ops-contracts/src/integration-costs.ts`](../../packages/ops-contracts/src/integration-costs.ts) (`USD_KES`, `EUR_USD`, `RATES_AS_OF`); bump them when rates move. The same file holds the seed list (seeding is console-only).

### My alerts

**Settings → My alerts** (`/settings/alerts`, everyone) sets which alerts reach you by phone and by email. The list and its rules are `OPS_ALERTS` in `packages/ops-contracts/src/ops-alerts.ts`: people see only what their role covers. By default phones are on, and email is on for admins only. SOS always rings every phone.

`ADMIN_EMAIL` should be **one shared inbox**. It gets every alert email whatever anyone chooses, so an alert can never reach nobody; a person listed there can't turn theirs off. Every `sendAdminEmail` call names its alert type, or `"system"` (job failures, pauses) for the shared inbox only. If staff can't be looked up, phone alerts go to everyone and emails to the shared inbox.

### Company & billing

**Settings → Company & billing** (`/settings/company`, admins) holds what Admobi prints about itself: contact details, KRA PIN, bank and paybill, and the standard wording new invoices and quotes start with. It is one row in `company_settings`; until it is first saved, the defaults in `apps/api/lib/billing/company.ts` apply.

- **Sent documents never change.** Sending an invoice or quote, or issuing a Paystack receipt, copies the details into its `seller` column, and the PDF prints that copy. Drafts print the current details.
- Unpaid invoices show a **Pay to** block with the bank account and paybill.
- Changing bank or paybill details shows the old and new values to confirm, is written to Activity (last four digits), and emails every admin and `ADMIN_EMAIL`.

### Pause switches

**Settings → Pause switches** (`/settings/pauses`, permission `flags`) stops part of Admobi for everyone, straight away.

| Switch | Refused | Still works |
|---|---|---|
| New payments | Every checkout and top-up, including from a booking link | Payment pages already open, webhooks, refunds, recording bank payments |
| Driver payouts | Disburse and Retry | Preparing and saving a run; a run already being sent finishes |
| New bookings | Customers submitting or paying for an unpaid campaign, and ops creating a booking | Booking links already sent, drafts, top-ups, resubmitting a paid campaign |
| Driver sign-ups | The public form and submitting an application | Saving a profile, SOS, ops adding a driver |

Pausing needs a reason (staff only) and a message (shown to whoever is refused). Anyone with `flags` can pause; resuming payouts also needs `payouts`, and resuming payments also needs `finances`. While something is paused, a strip shows on every console page; after the optional reminder time it turns red. Nothing resumes by itself. Each change is written to Activity and emailed to the team. The API refuses with `409` through [`lib/pauses.ts`](../../apps/api/lib/pauses.ts).

### Health

**Settings → Health** (`/settings/health`, admins) shows the four scheduled API jobs with their last 14 runs, and the services Admobi depends on.

- **OK, Failed, Late, No runs yet.** Failed also covers a run that was cut off (still running after 10 minutes). Late means no run two hours after it was due, for any of its times when it has several a day. Schedules live in `JOBS` (`packages/ops-contracts/src/jobs.ts`), tested against `apps/api/vercel.json`.
- **Run now** does the real work, asks first, and is written to Activity. A failed run emails the admin addresses; failed and late jobs also show in Notifications for admins.
- **Paystack** is asked live. Email and live updates only say "Set up" or "Not set up".
- The page is served by the API, so it can't report the API itself being down.

## Secrets (Infisical)

All environment variables live in **Infisical**, not in the repo.

### One-time

```bash
infisical login
cd apps/web
infisical init
```

### Add these keys in Infisical (dev + staging + prod)

| Variable | Required | Notes |
|----------|----------|--------|
| `DATABASE_URL` | Yes | Same Postgres as web — server-rendered stats/content overview |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes | Clerk app `app_3GALZRS50nwbrWeiFLZXxsgDIid` |
| `CLERK_SECRET_KEY` | Yes | Server-only; ops middleware |
| `NEXT_PUBLIC_API_URL` | Yes | `http://localhost:3003` (dev), `https://api.admobihq.com` (prod) |
| `NEXT_PUBLIC_OPS_URL` | Recommended | Ops UI origin — `http://localhost:3001` (dev), `https://ops.admobihq.com` (prod) |
| `NEXT_PUBLIC_WEB_URL` | Recommended | Marketing + CMS links |

Optional: `PAYLOAD_SECRET` if you extend Payload reads later.

### Pull locally

```bash
npm run env:pull                 # all apps (recommended)
npm run env:check -w ops
```

Or start everything with auto-pull:

```bash
npm run dev                      # web + api + ops + customer-web + driver-web
```

## Local development

```bash
npm install
npm run dev                      # pulls secrets + starts web, api, ops, customer-web, driver-web
# Or ops only (API must be running for CRUD):
npm run dev -w api & npm run dev -w ops
```

Open **http://localhost:3001**. Sign in with an `@admobihq.com` Clerk account.

Apply ops schema once on a fresh DB:

```bash
npm run db:ops-schema -w web
```

Do **not** run `db:push` on a database that already has Payload tables.

## Clerk setup

Linked Clerk application: **`app_3GALZRS50nwbrWeiFLZXxsgDIid`**

Clerk auth is **separate** from Payload CMS users at `/admin`.

Also add **API origins** in Clerk (see [API.md](../api/API.md)) so cross-origin JWT calls from the ops UI to `api.admobihq.com` work in production.

## Vercel deployment

Full checklist: [DEPLOYMENT.md](../shared/DEPLOYMENT.md).

1. Monorepo project with root directory `apps/ops`.
2. Domain: `ops.admobihq.com` (prod), `ops.staging.admobihq.com` (staging branch).
3. Env vars: `CLERK_*`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_OPS_URL`, `NEXT_PUBLIC_WEB_URL`, `DATABASE_URL`, Sentry.
4. Redeploy ops whenever `NEXT_PUBLIC_API_URL` changes (build-time var).

## Data access

| Data | Source | Managed in ops UI |
|------|--------|-------------------|
| Campaign leads, fleet, drivers, waitlist, media kit | Prisma via **API** (`/v1/*`) | Full CRUD (client-side) |
| Home/overview stats | Prisma direct (server components) | Read-only |
| Integrations ledger | Console: Prisma server actions. Mobile: `/v1/ops/integrations` (admin-only) | Full CRUD |
| Blog, help, media | Payload (Postgres) | Read-only overview; edit at `/admin` |

Public form POSTs go to `api.admobihq.com/v1/public/*`. Ops admin routes require Clerk + `@admobihq.com`.

## Env check

```bash
npm run env:check -w ops
```

### Invoices & quotes (Finances > Invoices & quotes)

Ops writes quotes and invoices by hand for work billed **outside the Paystack wallet**: bank transfer, M-Pesa paybill, cheque or cash. Open the tab for the list (outstanding and overdue totals, filters, search), then **New** opens the editor at `/finances/documents/new`. The form is on the left, and the live A4 preview on the right is the real PDF the advertiser will download, re-rendered about 0.6 s after you stop typing. The preview renders from the first keystroke: until the form is complete, blank or invalid fields are filled with placeholders ("Customer name", "Item description", today's date, clamped numbers) for the preview only, and a note above the page says so. Saving still validates every field. Needs the `finances` permission.

- **Customer:** pick an advertiser organization. That fills the name, billing email and KRA PIN, and the campaign picker lists only that org's campaigns. Tick **Not a customer yet** to type a prospect's details instead; those documents are never visible in any advertiser app.
- **Numbers:** `QT/2026/0001` and `INV/2026/0001`, assigned on first save from a per-kind, per-year counter. They can't be edited, never repeat, and never look like the Paystack receipts (`INV-2026-000123`). A numbered document is never deleted, only voided, so the sequence stays gapless.
- **Money:** subtotal, then discount %, then tax % on the taxable lines after discount, then the extra fee. The server always recomputes the totals; whatever the browser sends is ignored.
- **Lifecycle:** a draft is editable. **Mark as sent** locks it, makes it visible to the advertiser in Billing, and emails the PDF to the customer address on the document (the org's billing email, or what you typed for a prospect). If there's no address or the email fails, the send still goes through and the toast says so. A sent quote can be marked accepted or declined, or **converted to invoice**, which creates a new draft invoice with its own `INV/` number. Any document, including a saved draft, can be **voided**, which retires its number without showing it to anyone; to change a sent document, void it and issue a new one. Percentages and amounts take at most 2 decimals.
- **Payments:** **Record payment** on a sent invoice takes amount, method, reference and date. Payments are append-only and audited, and can't exceed the balance. If saving a payment, a payout run or a ledger transaction gets no answer, the dialog says it may have been saved and refreshes the figures behind it. They **never touch the advertiser's wallet** or the finance revenue figures. An organization can also pay the full balance online, and answer a quote, in its own app (the `invoice_payments` flag turns new online payments on and off; ones already open still finish). An online payment shows on the invoice by itself, marked **Online**, and ops is alerted. If more came in than was owed the invoice shows **Overpaid by**. A quote shows who answered it (the customer online, or the colleague who recorded it), when, and the reason if it was declined. If the invoice was voided or paid another way meanwhile, the money is still recorded and the alert says **Check this payment**. If Paystack received a different amount, the invoice shows what was received. To give it back, refund it **in the Paystack dashboard**: the Refund button in Finances only returns wallet balance. The refund then comes off the invoice by itself, so void the invoice if it shouldn't be paid again. A chargeback comes off the invoice too, and goes back on if we win. When a refund and a chargeback are on the same payment, an alert may ask you to compare them in the Paystack dashboard: **Check this refund**, or a chargeback alert that mentions an earlier refund. The refund Paystack makes to pay out a chargeback we lost needs no check. While a chargeback is open, a refund that may be its payout is taken off as well, so the money can't be used twice. If it proves to be the payout, the same amount goes back by itself. The customer is told nothing until that is clear. **Check this chargeback** means Paystack didn't say for how much we lost one, or archived one without saying how it ended. If we won that one, give the money back by hand. When it says **its payout failed**, the money stays off, and the next refund of that amount counts as the new payout. If you refund the customer the same amount for another reason, take it off by hand. If Paystack named no amount for that chargeback, the alert says the next refund may come off as well: compare them, and give back by hand what came off twice. If it was a refund for another reason and did not come off, take it off by hand. **Was never confirmed** means a refund you sent got no answer from Paystack, and Paystack has another refund on that payment that may be the same one. All of this works the same for wallet payments. Paid, part-paid and overdue are worked out from the payments, never stored. The PDF carries a red **UNPAID** or **OVERDUE** pill, amber **PART-PAID**, green **PAID**, or grey **VOID** / **DRAFT**.
- **Company details:** Admobi's name, contact lines, KRA PIN, bank and paybill, and the default note, payment instructions and terms come from [Company & billing](#company--billing). The KRA PIN and payment details are empty until someone fills them in there.

### Record transaction (Finances > Ledger)

Ops can add a wallet ledger row by hand: organization, type (top-up, spend, refund or adjustment), amount, optional campaign, category, optional reference and a reason. Nothing else writes the ledger on prod yet, so this is how an account manager adds funds after a payment arrives, which is what the advertiser app tells people to ask for.

- **Sign:** enter a positive amount for a top-up, spend or refund and the type sets the sign. An adjustment is entered signed (negative takes money out).
- **Rules:** zero is refused, spend and refunds need a category, a reference can only be used once, and a campaign must belong to the chosen organization.
- **Append-only:** there is no edit or delete. A mistake is corrected with an adjustment, and every entry is audited (Activity) with who recorded it. Rows are marked `provider = manual`.
- **Numbers:** revenue is spend net of refunds, tax left out. Money in and out also counts invoices paid and refunded through Paystack; they aren't revenue, so their Paystack fees are a separate figure (`invoiceFeesKes`) and never part of the other fees or net margin. The all-time chart starts with the first money, invoices included; tool costs still count from the first wallet day. "Wallet funds held" is money owed to advertisers, not revenue. Tool costs are today's monthly run-rate from Integrations, scaled to the period, because that list keeps no history. Pages are cached for five minutes; recording a transaction or receiving a live update refreshes them straight away. Live updates cover new public-form submissions (with a toast), campaign withdrawals, campaign and driver-application decisions by colleagues, invoices paid and quotes answered online (the payment toast opens the invoice), and open campaign and application pages.

