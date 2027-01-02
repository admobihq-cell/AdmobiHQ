# Customer web app (`apps/customer-web`)

Advertiser product at **`app.admobihq.com`**. Mobile twin: [APP-MOBILE.md](./APP-MOBILE.md). Auth: [AUTH.md](../shared/AUTH.md).

**Deployment:** [DEPLOYMENT.md](../shared/DEPLOYMENT.md) · **Local dev:** [DEV-SETUP.md](../shared/DEV-SETUP.md)

## URLs

| Environment | URL |
|-------------|-----|
| Production | `https://app.admobihq.com` |
| Staging | `https://app.staging.admobihq.com` |
| Local dev | `http://localhost:3002` |
| Business API | `https://api.admobihq.com` (prod), `http://localhost:3003` (local) |

## Notification choices, report recipients and share links

- **Settings → Notifications** has a phone and an email checkbox for each optional message (`NotificationChoices` in `packages/ui`, the same in driver-web). Each press saves one choice (`/v1/customer/notification-preferences`). If it isn't saved, the checkbox goes back and the page names it. If the answer is lost, the choices are read again first. When that fails too, the page says we don't know and offers **Check again**. A type whose feature switch is off isn't listed. Messages that are only emailed (weekly summary, reports, reminders) have no phone choice and no inbox message, and the page says so.
- **Who gets the reports**, on the same page, needs `org:manage` and the `campaign_reports` switch. Until someone saves, the owner and admins get both reports. A lost answer is handled the same way: the saved lists are read again and compared with what was picked (`saveRecipients` in `report-sharing-ui.ts`). If someone else saved the lists after they were opened, the save is refused and their lists are shown, to choose again.
- **Share link** on the report of an approved campaign with dates (`report-share.tsx`, same switch). `reports:read` sees the links, `campaigns:write` makes and cancels them. The address is shown once and only kept on the page: the API stores a hash. If the connection drops while a link is being made, the list is read again before another can be made. While the organization is suspended the links don't open, and the list shows them as **Paused**; they can still be cancelled.
- **Inbox labels** come from `packages/ops-contracts/src/inbox-kinds.ts`, for all four apps. A new kind in `NOTIFICATION_SENDS` fails its test until it has a label there.

### Links that open without signing in

`/report/<token>`, `/feedback/<token>` and `/unsubscribe/<token>` skip Clerk in `middleware.ts`. `isPublicLinkPath` in `packages/ops-contracts/src/public-links.ts` allows exactly those three shapes, and its test lists look-alikes that must stay closed.

- Opening one never changes anything, because mail scanners open links too. Feedback and unsubscribe wait for a button.
- Every dead link says the same thing. Too many requests, or no answer from the API, says something else and offers **Try again**.
- The address is the secret: the pages send `no-referrer` and `noindex`, page analytics skip them, and Sentry doesn't start on them in the browser. What the server, or a page before it, sends to Sentry has the token taken out ([SECURITY.md](../shared/SECURITY.md)).
- The inbox, the bell and live alerts open these links with a full page load (`openLink` in `packages/ui`), so nothing that records the session follows. A message's link that isn't a path in the app is ignored (`localPath` in `packages/ops-contracts`, the check push taps use too).

## Current scope

Sidebar app shell. What is real vs placeholder:

| Route | Status |
|-------|--------|
| `/` Overview | **API-backed.** A KPI strip (live campaigns from `/v1/customer/campaigns`; available funds and spend from `/finance/summary`; est. impressions and delivery from `/reports/overview`), a Spend / Impressions / Plays trend with the previous period dashed beneath, a **Needs attention** list (the org-level funding alert first, then campaigns whose health isn't on track), active campaign progress cards, upcoming flights, and recent activity from the merged notification inbox. Each block follows the viewer's permissions: without `billing:read` the funds and spend figures and the Spend tab are absent, and without `reports:read` the impressions, delivery and health rows are. The range is in the URL (`?range=`). A figure with no data behind it shows a dash, never an invented number |
| `/campaigns`, `/campaigns/[id]` | **API-backed** — list/detail against `/v1/customer/campaigns`; status + review-reason banner; **Proof of play** PDF download on approved, dated campaigns. The list has a **Board / Cards / Table** layout toggle in the page header (persisted per browser under `admobi.campaigns.view`; **Board** is the default), beside Calendar and **New campaign** (on phones New campaign is a floating button instead). The board (`components/campaigns/campaign-board.tsx`) groups campaigns into Draft → In review → Needs changes (changes requested or rejected, both resubmittable) → Scheduled (approved, not yet flying, including undated) → Live → Completed, plus Closed for withdrawn ones; the column comes from `campaignStage()` in `@workspace/ops-contracts`, shared with the ops board. It is view-only (no drag): ops approves and dates move a campaign on. Columns are a fixed height (`min(70dvh, 720px)`, at least 384px) and their cards scroll inside them, with no visible scrollbars (the board scrolls sideways the same way). Columns are tinted lanes without a border; headings are `h2`. Completed and Closed start collapsed to a narrow strip, and In review and Needs changes are a strip while empty; the others are open even when empty; any column folds with its « button and opens by clicking its strip, and that choice is remembered per browser (`admobi.campaigns.board.columns`). In review and Needs changes open whenever they hold campaigns; folding one is not remembered, and lasts only until its count changes or the page reloads. Open columns are 300px and shrink to 240px before the board scrolls. When columns run past either edge, that edge fades and gets a round arrow button that pages the board sideways (there is no visible scrollbar). While loading, the route and the view show a board-shaped skeleton (`KanbanBoardSkeleton`) under soft-tile stat skeletons (`KpiStripSkeleton variant="cards"`). Cards carry no stage pill, since the column names the stage; the only pill is **Rejected** (to tell it from changes requested), plus Funded / Not funded on scheduled cards and a health pill on a live card that isn't on track. Each card shows a stage line: drafts get a brief completeness bar and their next step named from the first missing part ("Next: add creative", or "Ready to send for review"; `briefCompleteness().missing`); in review, "Waiting 2d for our team"; sent back, the review note and "Read the note and resubmit"; scheduled, "Starts in 5 days"; live, a neutral time bar ("Day 6 of 14") with delivery % coloured by rate; completed, a delivery bar coloured by rate. Bars for time are neutral so colour always means delivery. Cards also show est. impressions once plays are scheduled (else budget), the creator only when the board holds campaigns from more than one person, and "Approved by Admobi · date" (the reviewer's identity is not shown to advertisers); a closed card says "Withdrawn. Nothing ran." for a cancelled campaign, else "Closed". The filter chips (All, Live, In review, Scheduled, Needs changes, Draft) show only in Cards and Table; the board always shows every campaign, its columns being the filter. A stat strip above every layout shows figures the columns don't: Budget committed (with the funded count), Next flight (the soonest scheduled start and its name) and, with `reports:read`, Est. impressions (all time; "Loading reports…" or "Reports unavailable" instead of a false 0); the table adds a Created-by column once the org has more than one member. Filters show counts. Flights read "Day 6 of 14" / "Starts in 3 days" (or "14-day flight requested" before approval; `components/campaigns/flight.ts`, Nairobi calendar days), and approved cards draw a progress line (`FlightTrack`). Cards show the review note on a brief sent back, and a third figure by stage: delivery % (with health if not on track) once plays are scheduled, else Funded / Not funded, else a draft's last edit. Viewers with `reports:read` get a Delivered column in the table; delivery comes from `/reports/campaigns?range=all`, the same cached query the detail page reads. The detail page's stat cards are Budget (funded date), Creative (image/video mix) and Flight; approved, dated campaigns add a **Flight progress** card with plays delivered, delivery rate, est. impressions, spend and a Full report link; the record lists submitted and approved dates |
| `/media` | **API-backed** Media Manager against `/v1/customer/media` — upload, search, a Filter & sort menu (All files / Starred / Images / Videos / Used / Unused, sorted by newest, name or size), and a grid or list view held in `?view=list`. Org-shared folders open in place (`?folder=<id>`, and uploads land in the open folder). Stars are per person. Rename, Move to folder and delete sit in each file's menu. While loading, tiles show the LED panel skeleton (`.led-skeleton`). Files are org-wide and reusable; a file in use by a campaign can't be deleted. Video previews load on click |
| `/campaigns/new` | **Full-page** four-step wizard (Brief → Flight & budget → Creative → Review; the Creative step uploads a new file or picks one from the Media Manager), not a side sheet; resume via `?id=`; the budget step prices the flight off the shared rate card. The Review button reads **Pay KES {due} and submit** when the available balance (from the finance summary, if the viewer has `billing:read`) doesn't cover the budget, or **Submit (KES {budget} from your balance)** when it does; a `402` from submit switches it to the pay label. The campaign page shows a **Funded** / **Not funded** pill |
| `/calendar` | **API-backed** FullCalendar — drag only while editable (`draft` / `changes_requested`); submitted/approved refuse the gesture; active-budget total + statement PDF download |
| `/notifications` | Merged inbox: ops announcements + campaign lifecycle rows from `/v1/customer/notifications` |
| `/map` | mapcn/MapLibre with `@workspace/geo` Nairobi fixtures |
| `/deliveries`, `/deliveries/[id]` | Placeholder booking UI, **only when** the `deliveries` platform flag is on |
| `/reports` | Real data from `/v1/customer/reports/*`, gated on `reports:read`. Tab, date range and filters (campaign, market, format, time of day) live in the URL. **Views** saves them under a name, for that person only; one can be the default, which opens when the address has no filters (`?all=1` keeps it shut). A saved campaign that isn't in the current organization, or a filter that no longer exists, is left out and a note says so (`readReportView` in `@workspace/ops-contracts`). A **Measurement** badge in the toolbar shows the lowest measurement level in view (booked, logged, modelled or calibrated) and opens a plain-language "How we estimate" panel. Impressions are always estimates and show their low-to-high range; reach shows only when one campaign is selected. Money (cost per 1,000, spend, budget) is hidden without `billing:read`, by the API as well as the page. **Overview** tab: headline impressions, delivery summary, pacing, what's working, campaign health ledger. Charts across Overview, Reports, a campaign report and Billing open with a one-line plain-language takeaway (`ChartCard takeaway`, helpers in `components/reports/takeaways.ts`), e.g. "Your ad was seen most in Westlands in the evening" or "Campaign A took 62% of your spend"; KPI change pills read "vs last period". |
| `/billing` (sidebar **Finance & Billing**) | Real data from `/v1/customer/finance/*`, gated on `billing:read` (without it: "Ask your account owner for billing access.", and no request is made). Overview tab: opens with a **funding statement**: the status (Healthy / Running low / Short of funds) and one sentence answering "am I covered, and until when?" ("You're covered until about 14 Dec", "Your funds run out around…", or "Your active budgets need KES X more than you have", or "Your balance is KES X below zero" when nothing is held but more has gone out than came in), with **Top up** and **Request refund** beside it. Underneath, **the money breakdown** (`MoneyBreakdown` in `billing-panels.tsx`, from the summary's all-time `lifetime` totals) is a running sum that adds up exactly: Paid in, Refunded to you (money sent back to M-Pesa or card), Spent on campaigns, Adjustments (only when non-zero), = Balance, Held for campaigns, = Available; spent in the selected period (with its delta) sits beside it. The Overview page shows the same breakdown as a **Your money** card for `billing:read` viewers with ledger rows. Then **Upcoming charges** (planned total, next charge, the next three scheduled campaigns), where the money went, and three **Shortcuts** (budget statement PDF, transactions CSV, billing help), then money in vs out and spend by campaign. The header **Top up** button shows on the other tabs only. Tabs and the date range share one row under the title; they live in the URL (`?tab=&range=` or `&from=&to=`). **Top up** (needs `billing:write`) takes an amount (whole KES 3–1,000,000; 3 is Paystack's KES minimum) and opens Paystack hosted checkout (M-Pesa or card); bank transfers are still recorded by ops. Both money dialogs use `KesAmountInput` (`components/billing/kes-amount-input.tsx`): a `KES`-prefixed field that groups digits as you type and ignores commas, spaces and letters (top-up takes whole shillings; refund allows two decimals). The top-up dialog offers quick amounts ("Covers the shortfall" when available is negative, else "Covers the next charge" when it's more than available, then 5,000/10,000/25,000/50,000), shows available now and after the top-up, and names the problem inline when the amount is out of range. `/billing?topup=<amount>` opens it prefilled (the param is then dropped from the URL); a failed top-up's **Try again** uses it. **Request refund** (needs `billing:write`, shown when available > 0) opens a `billing` support case for up to the available amount (an amount over it is called out inline); ops refunds it to the original M-Pesa number or card. Paystack returns the payer to `/billing/payment-return?reference=`, which polls the payment every 3 s for up to 5 minutes and shows a receipt printer (the shared `ReceiptPrinter` from `@workspace/ui`) working on "Confirming payment" with the amount on its screen, then prints the receipt once settled (date, reference, M-Pesa/card, invoice number, total) and offers **View invoice** and **Back to campaign**/**Go to billing** or "Payment didn't go through" (Try again). When a payment is slow or can't be read, the page offers **Check again**; only a reference we don't have says "not found". Money paid back to the payer shows as "Refund to payer" and counts as money out. Orgs with no ledger rows see "Your funding details appear after your first top-up" rather than an alert. The **Invoices** tab lists Paystack receipts together with the quotes and invoices ops writes by hand (`/v1/customer/finance/documents`), newest first. Hand-written documents appear only once ops marks them sent (drafts are never shown), carry an Unpaid / Overdue (red), Part-paid (amber), Paid (green) or Quote / Accepted / Declined / Void pill, and open in a side panel with the amounts and **Download PDF**. An invoice with money owing has **Pay** (Paystack, for all that is left), and a sent quote has **Accept** and **Decline** (with an optional reason), each confirmed first. These buttons need `billing:write`. Pay also needs the `invoice_payments` flag; without it the panel shows everything but Pay. If the amount changed since the panel was read, Paystack doesn't open: the panel shows the new amount to press Pay on. Closing the panel while Paystack is opening cancels that. An invoice for a campaign says that paying it doesn't pay for the campaign. If the connection drops, the panel reads the invoice again and never says the payment failed. `?tab=invoices&document=ID` opens one. Coming back from paying an invoice, `/billing/payment-return` says what happened to that invoice by number and links back to it; someone without `billing:read` is told the payment is safe but they can't see it. Wording and rules are shared with the phone app in `@workspace/ops-contracts` (`billing-format.ts`, `customerDocumentActions`). Paystack receipts, ops-written invoices and quotes, and every finance statement (budget statement, monthly wallet statement, proof of play, campaign report) share one document layout: Admobi logo and company details, letter-spaced labels, a black total bar and a customer footer. The Open and Overdue totals add the remaining balance of manual invoices. Replaces the old on-device Wallet. `/settings/billing` redirects here. |
| `/settings/support`, `/settings/support/new`, `/settings/support/[id]` | Support cases via the business API. Raising a case is its own **full page** at `/settings/support/new` — not a sheet — so it survives a reload and can be linked to directly. `?category=&subject=` pre-fill the form; Signed-in advertisers aren't asked for name or email. With the **Campaign** category they can tag one of the org's campaigns (`campaigns:read`), with **Billing** a payment, invoice or quote (`billing:read`); the tag is optional and shows on the case here and in ops. The support page's **Your data** card links to the export and to **Request data deletion** (category `privacy`) |
| `/settings/data` (**Your data**) | Personal data export: toggle sections (profile, organization, invitations, campaigns, billing, activity, support, notifications, how we process your data) and download one PDF from `/v1/customer/privacy/export`; sections the role can't see are disabled. Downloading and deleting the account first open Clerk's identity check (emailed code or password), and deleting also needs `DELETE` typed to confirm. A **Download history** list under it shows the last 5 downloads (date and time, the account email that downloaded it, the sections in it) from `/v1/customer/privacy/exports`, and refreshes after each download. Also links to correction/deletion. See [DATA-PROTECTION.md](../shared/DATA-PROTECTION.md) |
| `/settings/account` (**Delete account** calls `DELETE /v1/customer/privacy/account`, which enforces the sole-owner guard server-side), `/settings/team`, `/settings/team/roles`, `/settings/activity` (search by campaign, person or action; kind, period and order), `/settings/notifications`, `/settings/tour` | Working UI — **Product tour** is a searchable library of chapters that open the pages they cover (launch a campaign, fund your account, request a refund, add a team member…); the first run plays once per account ([PRODUCT-TOUR.md](../shared/PRODUCT-TOUR.md)). Team has Members / Roles tabs (permission matrix), **Billing details** (invoice email + KRA PIN, `billing:read` / `billing:write`), and **admin access requests** (members ask with a reason; the owner or an existing Admin approves or declines with a note, granting the "Admin" role — an org can have any number of Admins). Reviewed requests stay visible via a small note icon on the requester's row, not just while pending |
| `/invitations/[token]` | Public accept-invitation landing — shows who invited you and what accepting would replace, then **Accept** or **Decline**. Never auto-accepts. Offers **Create an account** first for signed-out visitors, since most invitees have never used Admobi |
| `/booking/[token]` | Public page for a campaign ops booked for someone without an account: what was booked, how long the space is held, **Pay** (M-Pesa or card, then the same printed receipt as `/billing`, from `components/billing/payment-printer.tsx`), artwork upload, **Send for review**, status, and an optional account link. Search engines and page analytics never see the token |
| `/report/[token]`, `/feedback/[token]`, `/unsubscribe/[token]` | Public pages behind links in emails and shared reports. See [Links that open without signing in](#links-that-open-without-signing-in) |
| `/auth/login`, `/auth/signup`, … | Clerk (email code + Google), always on |

### Org permissions in the UI

`GET /v1/customer/org` returns the caller's `isOwner` and `permissions[]`. Read it through [lib/use-org.ts](../../apps/customer-web/lib/use-org.ts) (`useOrg` / `useOrgPermissions`) with the shared `orgCan()` helper rather than inferring capability from a failed request — a network blip must not read as "demoted". What this gates today:

**Owner vs Admin.** `isOwner` (displayed as "Owner") is exactly one member per org — it bypasses every permission check and is the only one who can delete the org, edit/create/delete roles, or transfer ownership. "Admin" is an ordinary, invitable starter role (`ADVERTISER_STARTER_ROLES.Admin`) holding every other permission (team, org settings, billing, campaign submission); an org can have as many Admins as it wants, either invited directly or promoted via an admin access request.

- **Campaign wizard steps stay labelled.** The stepper is pinned under the flow bar (`FlowChrome` is a fixed `h-14`, the stepper sits at `top-14`). The shared `Stepper` in `@workspace/ui` hides the per-step labels below `sm`, so on a phone it spells the current step out underneath ("Step 2 of 4 · Flight & budget") — driver-web's profile stepper gets the same.
- **Brief picks several markets and objectives.** Both are multi-select chips (aria-pressed on web); at least one market is required. They're sent as `", "`-joined lists, first = primary (see `docs/api/API.md`). Plays bill at each market's own rate; detail views, ops and ops-mobile show every selection with friendly labels (`describeCampaignObjectives`). Reports' spend-by-objective counts spend under the primary objective only.
- **Creative step has one box per panel.** A "Both panels" campaign shows a box for the taxi top (3:1) and one for the bike box (1:1), each with its own upload and Media Manager buttons, its own spec line and a "Needs artwork / N added" status. Uploads are checked against *that box's* spec, so a 1:1 file dropped in the 3:1 box is refused with the reason. There is no stored "panel" on a creative: it is read from the file's shape (`panelForCreative` in `@workspace/ops-contracts` — 3:1 and 1:1 can't both pass the 2% aspect gate). Files that fit none of the campaign's panels (e.g. bike art left after narrowing the format to taxi-top) are listed under "Doesn't fit this campaign" for removal. The 6-file cap is shared across boxes. *Skip to review* stays available (drafts don't need art), but *Submit* is disabled until `missingPanels(format, creatives)` is empty — the same check the API's submit route enforces.
- **Campaign wizard** hides *Submit for review* without `campaigns:submit` and explains why, instead of letting a Member fill in the whole flow and eat a 403 on the last click.
- **Settings nav** hides Activity without `activity:read`; the Team tab strip hides Roles without `team:manage` (and disappears entirely when only one tab is left).
- **Team settings** shows non-admins a read-only org card (name, member count, their role) rather than an error page.

Hiding is a UX affordance — the server check stays authoritative. Any mutation that can change the caller's own role must invalidate the `["customer-org"]` query key.

Campaign create/submit, creative upload (PNG/JPG/GIF/MP4 via Cloudinary private delivery), and the merged notification inbox all hit `/v1/customer/*` when auth is on. Creative thumbnails load through the authenticated file proxy (blob URL), never a Cloudinary URL.

**Funding (pay at submission).** A campaign must be funded to be submitted. Submitting funds it from the available balance in the same transaction; if the balance is short the API answers `402` with `dueKes` (and `owedKes`) and the advertiser pays that amount through Paystack (`checkout`), after which the server funds and submits it with no second click. `dueKes` is `dueNowKes(budget, available)` from `@workspace/ops-contracts`, shared by the API and the web wizard: budget minus available, so **a below-zero balance is added to what's due** (budget 1, available −97 → due 98), and the wizard and mobile confirm say "Includes KES 97 your account owes". Paystack's 3 KES minimum still rounds a smaller amount up; the extra stays as credit. If a payment settles but still doesn't fund the campaign (a budget raised after checkout opened), the "Payment received, campaign not submitted" notice names how much is still needed, and the campaign page shows **Not sent for review yet: KES X still to pay** with a **Pay and submit** link. If the space was taken while they paid, the money stays in the balance and both the payment screen and the campaign page say it has not gone to review and link back to finish it (`campaignSubmitted: false`). The same happens if the artwork or a required detail was removed while they paid, or the ad length was made shorter than an attached video (`isReadyToSubmit` checks all of it under the lock). For a booking ops made, the campaign is funded and waits as `changes_requested`, with the reason in `review_reason`. Once funded, the **budget is locked** (`PATCH` with a different `budget_kes` is `409`); dates, market, format and creative stay editable. `changes_requested` keeps the campaign funded. A hold ends when the flight's last day passes, and that credit can then fund other campaigns or be refunded, so editing a funded campaign whose flight has already passed clears `funded_at`: resubmitting it pays again instead of reviving a hold on money that may be gone. A rejection clears `funded_at` and the unspent budget returns to available credit (the advertiser gets a "back in your balance" notice). Each night the cron writes straight-line `screen_time` spend for approved, funded campaigns from the approval day on; budget for days before approval becomes credit when the flight ends.

**Delete and withdraw.** A **draft** can be deleted (`DELETE /v1/customer/campaigns/[id]`, `campaigns:write`): **Delete** in the wizard on web (drafts open there) and **Delete draft** on the mobile campaign screen. Payments, ledger rows and invoices keep their history (`campaign_id` is set to null), so money paid for a deleted draft stays in the balance. A campaign that hasn't run can be **withdrawn** (`POST /v1/customer/campaigns/[id]/withdraw`, `campaigns:submit`): `submitted` or `changes_requested` at any date, `approved` until its first flight day (Nairobi). The rule is `canWithdrawCampaign` in `@workspace/ops-contracts`, shared by the API, web and mobile. Withdrawing sets `cancelled`, clears `funded_at`, and the unspent budget is available again straight away (holds are not ledger rows, so nothing is written); billing readers get the "back in your balance" notice. The update is conditional on the status the request saw, so an ops decision landing at the same moment wins and the advertiser gets a 409. A live or finished flight can't be withdrawn by the advertiser.

**New artwork on an approved campaign** (feature switch `artwork_changes`, off by default). On the campaign page, **Replace** on a file (`creatives:write`) takes an upload or a file from the Media Manager and sends it for review, and a card shows where it stands, with **Withdraw new artwork** while it is open. A change goes `pending` → `approved` → `loaded`, or ends `rejected` or `cancelled`. Nothing changes on the campaign until ops says the new file is loaded on the screens: then the new creative replaces the old one, as a new row because creative files are cached by id. One change can be open per campaign. Withdrawing or un-approving the campaign, cancelling its booking or deleting the organization closes an open change in the same transaction, and the daily `booking-reminders` job closes changes whose campaign has ended. The advertiser gets one notice when the flight ends first (`campaign_artwork_closed`); for an un-approval it is part of that message. A closed change lets go of its file, so the file can be deleted from the Media Manager. The code is `lib/campaigns/creative-changes.ts`, and the words the web and phone show are in `ops-contracts/campaign-change-format`.

**Copies** (feature switch `campaign_copies`, off by default). The campaign page offers them under **Run more of this campaign** to people with `campaigns:write`; each asks first and then opens the wizard on the new draft. `/campaigns/<id>?copy=duplicate`, used in emails, opens that question and never makes a copy by itself. After a lost connection the page reads the campaigns again before Duplicate can be pressed a second time. Linked campaigns are listed on the campaign page and in its report. **Duplicate** makes a separate draft with no dates. **Extend** starts the day after the last linked campaign ends, and **Add budget** runs from today (or the original's first day) to the original's end with the budget left blank. Both link to the first campaign of the group: `continues_campaign_id` always holds that first campaign and `continues_mode` says which kind it is. A copy takes only the fields in `COPIED_FIELDS` (`lib/campaigns/duplicate-campaign.ts`) and the artwork, never payment, approval or plays, and it is paid for and reviewed like any other campaign.

**Booking space (what a budget buys).** Screens move, so an advertiser books **plays in an area at a time of day**, not a screen: any Admobi screen in Westlands in the morning plays the Westlands morning loop. The Flight & budget step has:

- **Ad length** (10, 15, 30 or 60 seconds) and **times of day** (Morning 6–11 am, Midday 11 am–4 pm, Evening 4–9 pm, Night 9 pm–6 am; `DAYPART_HOURS`).
- **Areas and times** (`footfall-picker.tsx`): a grid of areas by time of day, shaded Quiet to Peak, whose row and column headings are the pickers, plus an hour-by-hour chart of commuters, shoppers and nightlife. A time of day that is full in every chosen area can't be picked. The busyness figures (`footfall.ts`) are our own rough patterns, always labelled "Typical pattern, not measured", and never feed a price, plays or availability.
- **What the budget buys** (`budget-result.tsx`): total plays, plays a day, and plays per area at **each area's own rate**. If there isn't enough space it says how much budget fits, with a button to use it.
- **Bikes** (delivery bike or both): bikes and sides, charged per side per day at the highest rate among the areas. On a "both" campaign the bikes are paid for first and the rest buys plays.

The preview (`previewBooking`) and the API's real booking both run `allocatePlays` in `@workspace/ops-contracts/area-slots`, so they can't disagree about the sums; only availability can change in between. The API works out the plays itself and never takes a number of plays from an app.

**How space is counted.** A 120-second loop has eight 15-second slots; seven are sold and one is kept for make-goods. Slots for sale in an area = screen hours there × 30 loops × 7. A 10 or 15-second ad uses one slot a play, 30 seconds two, 60 seconds four. Ops enters the hours (see `docs/ops/OPS-ADMIN.md`); an area with none entered isn't limited. The budget is spread over the days and times in proportion to what's free.

**No double booking.** Opening checkout holds the space for 30 minutes; paying (or submitting from the balance) confirms it. Each booking locks the areas it touches and counts again before saving. Bookings are never released by a job: a booking counts only while its campaign is approved, in review and funded, or inside its checkout hold, so rejecting or withdrawing frees the space at once. If a payment arrives after the hold ran out and the space has gone, the money stays in the balance and billing readers are told the campaign wasn't submitted. A paid campaign sent back for changes books again when it's resubmitted.

**Bookings by ops.** When ops books for a caller, the hold lasts until the deadline ops chose (1 to 7 days) instead of 30 minutes. See [OPS-ADMIN.md](../ops/OPS-ADMIN.md).

Plays per day can't go below `MIN_PLAYS_PER_DAY` (20, in
`@workspace/ops-contracts/pricing`). The marketing `/pricing` simulator reads it, so the
smallest taxi-top booking it quotes is one screen for one day at 20 plays:
KES 160 at the base rate. The cost blog post quotes that figure and a few
worked examples; `pricing.test.ts` ("published blog prices") pins them, so a
rate change that breaks the post fails the test.

The calendar's "Active campaign budget" counts approved campaigns whose flight
is `live` or `scheduled`, matching `isActive()` in
`apps/api/lib/campaigns/campaign-statement.ts` so the figure on screen equals the one in
the downloaded statement. Both PDF downloads go through `useDownloadPdf()` —
the API is a separate authenticated origin, so the bytes are fetched with the
bearer token and handed to the browser as a blob, never linked to directly.

- `GET /api/health` on this app for deploy smoke tests (separate from `api.admobihq.com/v1/health`)
- Builds & APKs: [MOBILE-BUILDS.md](../shared/MOBILE-BUILDS.md)

### When an account is restricted

The app reads `GET /v1/customer/account-status` at sign-in and when the tab comes back, and again when any request answers `403` with `code: "account_restricted"`. The shared parts are `packages/ui/src/components/account-restriction.tsx` and `@workspace/ops-contracts/account-gate`; the open pages are listed in `components/shell/account-gate.tsx`.

- **Banned or suspended person:** "Your account is restricted" replaces the page, with Admobi's message, the end date if there is one, and links to what still works: support, Finance & Billing (receipts, refunds), notifications, data export and account settings (leaving, deletion). Those pages open with a banner on top.
- **Suspended organization:** everything can still be read, under a banner. Buttons that create, change, pay, upload or invite are off and give the reason. Leaving, withdrawing, declining, removing someone and cancelling an invitation still work.
- **A `503` or a lost connection is not a restriction.** It never shows the screen, and never lifts one we already know about.
- **The server's answer decides, not the device's clock.** An end date that has passed lifts a restriction only when the status can't be read.
- While restricted the app checks every minute. Once lifted, it opens and reloads by itself, without signing in again.

A button for something a restricted organization can't do is a `BlockableButton`. A new fetch client must call `noticeRefusal(body)` when an answer isn't OK.

### Side sheets

Detail sheets (invoice, transaction, campaign quick view, How we estimate) use `<SheetContent floating>` from `@workspace/ui`: inset from the viewport edges, with a fixed header and a scrolling body.

### Search (⌘K)

The header **Search** button (or ⌘K / Ctrl+K) opens the command palette: recent picks, pages (including billing and report tabs and settings), quick actions (new campaign, top up, upload media, contact support, switch theme), and the organization's own records from `GET /v1/customer/search`.

Typing an ID jumps straight to it: `#42` or `42` (support case, campaign, SOS, payout), `INV/2026/0001`, `inv-2026-1` or `QT 2026 12` (any separator, any case), or a payout reference (`adm-payout-…`). Anything else matches names, subjects, emails and references. `%` and `_` match literally.

Record groups follow the org permissions: campaigns (`campaigns:read`); invoices and quotes, statements and payments (`billing:read`, sent documents only, never drafts); support cases (`support:read_all`); media (`media:read`). Every query is pinned to the caller's org. Teammates are not searchable (their names live in Clerk); the Team settings page is.

### Live updates and alert sound

The app holds a live stream (`GET /v1/customer/live`) while it's open. When ops approves or rejects a campaign, a payment settles, or ops sends a quote or invoice:
- The affected screens refetch in place (campaigns, Billing, inbox). Bursts are coalesced into one refetch per query within 300 ms.
- A toast appears, worded from the new inbox row: approvals and payments in green with a "ping", rejections and changes requested in amber with a lower tone, everything else with a soft "chime".
- You aren't toasted about your own actions.
- More than 3 new rows at once become a single "N new updates" toast.

**Settings → Notifications → Play a sound with live alerts** mutes the tone on this device. With several tabs open, only one plays it. Mapping and tone rules are in `packages/ops-contracts/src/live-routing.ts`.

### Dashboard charts

- **Billing → Overview** ends with **Where your money went**, a Sankey from each campaign's spend to what it paid for. If the two totals differ (rounding, folded campaigns), the short side gets an **Unallocated** node so it still balances (`spendFlow`).
- **Reports → Spend:** **Spend and cost per 1,000** is two stacked panels: daily spend as columns over cost per 1,000 as a line, on one day axis with one crosshair. It uses `costPerThousandTrend[].spend` from `/v1/customer/reports/spend`, and the table view lists both.
- **Everywhere:** charts use the shared mark system in `DESIGN.md`.

### Loading skeletons

Every page here is a thin server component wrapping a client component that
fetches through react-query, so the server render finishes instantly and
`loading.tsx` is on screen for barely a frame — the wait people actually see is
the client one. A route's `loading.tsx` and its view's `isPending` branch must
therefore render the **same** skeleton component (`components/skeletons/*`), or
the page shows two differently-shaped skeletons back to back and shifts twice.

The dashboard pages (Overview, Billing, Reports, a campaign report) follow this with
[`components/skeletons/dashboard-skeletons.tsx`](../../apps/customer-web/components/skeletons/dashboard-skeletons.tsx),
one skeleton per tab built from the shared primitives in `@workspace/ui`
(`dashboard/dashboard-skeletons.tsx`). Each mirrors its tab's real card grid, so
change a tab's layout and its skeleton together. Ledger tabs show a table
skeleton on first load only; the queries use `keepPreviousData`, so paging or
filtering keeps the table (and the search box's focus) on screen.

`/campaigns/new` additionally needs its own `loading.tsx`: the wizard is a
`fixed inset-0` overlay, so inheriting `campaigns/loading.tsx` would flash the
campaign *list* skeleton inside the app shell before the overlay takes over.
`NewCampaignChrome` / `NewCampaignSkeleton` are shared by the route loader and
the screen's own pending branch.

### Stale-deploy reload

A tab left open across a deploy still references the previous build's content-hashed `_next/static` chunks. Those now 404, and Vercel's HTML fallback shows up as a "non-JavaScript MIME type" error or a failed dynamic `import()`. [`lib/stale-deploy-reload.ts`](../../apps/customer-web/lib/stale-deploy-reload.ts) catches both cases and reloads the page **once per tab session**, so a genuinely broken deploy still surfaces as an error on the second load instead of looping. It is wired twice in the root layout:

- `StaleDeployBlockingScript`: an inline `<script>` in `<head>`, placed before any module script, so it can catch a chunk that fails before React hydrates.
- `StaleDeployReload`: a client component that handles chunk failures after hydration.

Only `_next/static` failures trigger the reload. Analytics, ad-blocker, and image failures are ignored.

## Secrets (Infisical)

| Variable | Required | Notes |
|----------|----------|--------|
| `NEXT_PUBLIC_APP_URL` | Recommended | `http://localhost:3002` (dev), `https://app.admobihq.com` (prod) |
| `NEXT_PUBLIC_WEB_URL` | Optional | Link back to marketing site |
| `NEXT_PUBLIC_OPS_URL` | Optional | Cross-link to ops console |
| `NEXT_PUBLIC_API_URL` | Yes (for support, announcements, flags) | Business API origin |
| `NEXT_PUBLIC_CUSTOMER_CLERK_PUBLISHABLE_KEY`, `CUSTOMER_CLERK_SECRET_KEY`, `CLERK_ENCRYPTION_KEY` | Required | Customer Clerk instance — see [AUTH.md](../shared/AUTH.md) §4 |

No database vars on this app — Prisma lives in `apps/api` / `apps/web`. Auth is the one exception, see [AUTH.md](../shared/AUTH.md).

### Pull locally

```bash
npm run env:pull -w customer-web
npm run env:check -w customer-web
npm run dev:customer-web
```

Or start with all core apps: `npm run dev`.

## Vercel

Separate Vercel project (third customer-facing app; fourth in the monorepo):

| Setting | Value |
|---------|--------|
| Root Directory | `apps/customer-web` |
| Include files outside root | **Enabled** |
| Production Branch | `master` |
| Build | `cd ../.. && npm run build -w customer-web` if default fails |

Sync **only app env vars** from Infisical — not the full web secret set. Include customer Clerk keys (`NEXT_PUBLIC_CUSTOMER_CLERK_PUBLISHABLE_KEY`, `CUSTOMER_CLERK_SECRET_KEY`, `CLERK_ENCRYPTION_KEY`).

Domains: `app.admobihq.com` (prod), `app.staging.admobihq.com` (`staging` branch).
