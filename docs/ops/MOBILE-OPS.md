# Ops mobile (`apps/ops-mobile`)

Expo app for **Admobi ops staff** — Clerk auth, calls the business API with session JWT.

**Customer mobile** (own Clerk instance, see [AUTH.md](../shared/AUTH.md)): [APP-MOBILE.md](../customer/APP-MOBILE.md)

**Builds, APKs, OTA:** [MOBILE-BUILDS.md](../shared/MOBILE-BUILDS.md)

---

## Getting around

One stack holds every screen, with the tabs at the bottom of it, so swiping from the left edge (or Android's back) always returns to the screen before, and a notification that starts the app still has the tabs behind it.

- **Tabs.** Overview first, Browse last, and up to three between them that the person may open: Campaigns, Money, Respond, then Drivers, Fleet and Leads. Respond is called **SOS** for someone with only `safety` and **Support** for someone with only `support`. The rule is `opsTabs` in `packages/ops-contracts/src/ops-access.ts` (tested there).
- **Browse** (`lib/sections.ts`) lists every other section the person may open. It replaced the drawer.
- **Respond** puts live SOS reports first (unacknowledged ones at the top, refreshed every 15 seconds while someone waits), then open support cases. "All incidents" and "All cases" open the full searchable lists: both have the web list's filters and saved views, and a **Sort** menu with the orders the web's columns have. All incidents counts the unacknowledged reports separately every 15 seconds, so a filter never hides that somebody is waiting.
- **Access.** `OPS_SCREEN_RULES` in the same file says which permission each route needs, matching the page guards in `apps/ops`. `components/app/access-gate.tsx` applies it to every route, so a screen someone may not open is never mounted and sends no request. The API checks again on every request. The network map needs `drivers`, as on the web.
- **Needs you** (`lib/use-needs-you.ts`) feeds the bell, the tab badges, Overview and `/(ops)/notifications`, most urgent first: SOS, failed payouts, scheduled jobs that failed or are late (ops admins), open cases, campaigns, driver applications, then money to know about. **New enquiries** come last: new leads, pending fleet partners and driver sign-ups, and the waitlist and media kit requests of the last three weeks. Each needs the permission of its own list, as on the web. Enquiries aren't counted in the bell, which stops at "9+", so they can't hide something urgent. There is no "mark as read": the web keeps that in the browser, so the phone can't share it. A lead leaves when its status changes.
- **Links** from notifications, the attention queue and search go through `useOpenHref` (`lib/open-href.ts`), which switches to a tab instead of stacking a second copy of it.
- **Product tour.** A short tour plays once by itself on Overview, covering only what the person's role can open. Account → Product tour (`/tour`) replays it and has a guide for each other task. When you move or rename something a chapter describes, update `lib/tour-chapters.ts` and keep its `TourTarget`. See [PRODUCT-TOUR.md](../shared/PRODUCT-TOUR.md#phone-apps).

To add a section: add the route, its rule in `OPS_SCREEN_RULES`, and a line in `SECTION_GROUPS`.

To look at screens without signing in, run a development build with `EXPO_PUBLIC_DESIGN_PREVIEW=1` and point `EXPO_PUBLIC_API_URL` at a stub. It does nothing in a released app.

An eye on Overview and Money hides every amount in the app. See [Hiding amounts](../shared/HIDDEN-AMOUNTS.md).

While our API is down, the app shows what it saved and greys the buttons that send something. See [When Admobi can't be reached](../shared/API-DOWN.md).

## Local development

```bash
npm run env:pull -w ops-mobile   # maps EXPO_PUBLIC_* + Clerk from Infisical
npm run dev -w ops-mobile        # Metro on port 8081
npm run dev:clear -w ops-mobile  # same, clears Metro cache
```

Staff must sign in with an **`@admobihq.com`** Clerk account (same restriction as the ops web console). Sign-in is an emailed code only; the first screen takes the name before `@admobihq.com`. The privacy policy and terms open before signing in, and from Account. The code screen stays up until Overview replaces it: the gate in `app/_layout.tsx` keeps the navigator mounted once a screen has been shown.

**Account** also has **Edit** (your name and picture) and **Where you're signed in**, which can sign out your other devices. The email can't be changed there, because it is how staff sign in.

---

## Env

| Variable | Required | Notes |
|----------|----------|--------|
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes | From Infisical / Clerk dashboard |
| `EXPO_PUBLIC_API_URL` | Yes | Business API (`http://localhost:3003` locally) |
| `EXPO_PUBLIC_OPS_URL` | Optional | Ops web console URL |

---

## Identity

| Platform | ID |
|----------|-----|
| iOS | `com.admobihq.ops` |
| Android | `com.admobihq.ops` |
| Scheme | `admobihq` |
| EAS slug | `admobihq-ops` |

---

## Forms and the keyboard

Android no longer shrinks the window for the keyboard, so every form uses
`react-native-keyboard-controller`:

- A scrolling form: `KeyboardAwareScrollView`.
- A screen with a pinned footer or reply box: `KeyboardView` (`components/app/keyboard-view.tsx`), which measures where the screen really starts.
- A sheet in a `Modal`: the library's `KeyboardAvoidingView` with `behavior="padding"`.

Use one of them per screen. Two would make room twice.

## Building an APK for the team

From **`apps/ops-mobile`** (not repo root):

```powershell
npx eas-cli login
npx eas-cli build -p android --profile preview
```

Download the APK from the EAS dashboard when the build completes. See [MOBILE-BUILDS.md](../shared/MOBILE-BUILDS.md) for OTA updates, keystores, and customer app builds.

---

## Campaigns review

`/(ops)/campaigns` is a tab. Chips pick a stage (In review, Live, Scheduled, Needs changes and so on, the same stages and counts as the web board, from `GET /v1/campaigns/board`). It opens on In review, longest wait first (`GET /v1/campaigns?sort=oldest`), after any that add budget to an existing campaign, and each row says Funded or Not funded. An API without those fields still works: the word is hidden and the order is newest first.

Under the buttons are the board's figures, the same as on the web (`campaignQueueFigures` in `@workspace/ops-contracts`): oldest in queue, approved but not funded, and starting or ending this week. A column sends at most 50 campaigns, so a figure from a fuller one ends in "+". A campaign and a driver application each have a **Timeline**: created, submitted, reviewed, last updated.

**Calendar and free space** opens `/(ops)/campaigns/calendar`: a **Month**, **Week** or **Day** view, opening on the month. Month and week show how much of each day's space is sold (the same `dayFill` rule as the web's Area fill, in `@workspace/ops-contracts`) and how many campaigns run; tap a day to open it. Day shows how full each area is and which campaigns run. The search and the area and status filters work in all three, but only the area changes how full a day looks. Tap an area to see who holds each time of day. Approved campaigns with no space booked are listed at the top with **Book space** (`POST /v1/campaigns/:id/slots`). **Screen hours** edits one area at a time and saves only what changed (`changedScreenHours` in `@workspace/ops-contracts`, which the web uses too): empty means no limit, 0 means nothing for sale.

List + detail, gated on the `campaigns` permission (label already in `permission-labels.ts`). Uses `client.campaigns.*` from `@workspace/ops-api-client`. Same decisions as ops web (Approve / Request changes / Reject / Unapprove); reason required for non-approve and is **advertiser-visible**. The artwork comes first, with a thumbnail for each file and whether its size fits the screens; tap to see it full size. Decisions stay at the bottom of the screen, and Reject and Request changes offer common reasons to start from. Files load via the authenticated proxy. Ops push for a new submission uses alert type `campaign_submission` and deep-links to `/(ops)/campaigns/:id`.

Rows also say "Adds budget" and when new artwork waits for review or loading. The detail has the same New artwork card, linked campaigns, advertiser feedback and warning as [ops web](./OPS-ADMIN.md); Approve, Reject and Mark as loaded each ask first. Artwork opens full size, and videos play on the phone: `PrivateVideo` loads the file with the person's token into a small web page (`videoPageHtml` in `@workspace/mobile-ui`), because the app has no native video player.

### Book for a customer

For someone who called or emailed and has no account, with the same rules as [ops web](./OPS-ADMIN.md) and the same API (`client.bookings.*`). Gated on `campaigns`.

- **Book for a customer** on the Campaigns tab opens `/(ops)/campaigns/book`. **Book campaign** on a lead opens it filled in from that lead (`?lead=`). The form's rules live in `@workspace/ops-contracts` (`booking-form.ts`), shared with the web.
- After booking, **Share link** opens the phone's share menu (WhatsApp, SMS and so on) with the message written, and **Copy link** copies it.
- **Waiting** opens `/(ops)/campaigns/bookings`: bookings that still need payment or artwork, soonest deadline first.
- The booking card on the campaign shares or emails the link, records a payment (needs `finances`), adds artwork, changes the hold, edits, sends to review and cancels.
- **Add artwork** picks from the phone's photo library, so a file that arrived by email has to be saved there first. The app has no file picker: adding one needs a new build, not an OTA. **Add from the Media Manager** gives the customer a copy of one of our files.

## Advertiser orgs

`/(ops)/advertiser-orgs` — list + detail from **Browse → Advertiser organisations**, gated on the `campaigns` permission like ops web. A row shows the billing email (or the owner), live campaigns, wallet balance and last activity, and says **No billing email** or **No KRA PIN** when one is missing. The detail has the same facts under **Account** (`account` on `GET /v1/advertiser-orgs/:id`; an older API leaves it out and the card is hidden). Detail also shows active members and roles, pending invitations, the org's campaigns (each opens `/(ops)/campaigns/:id`), and the same allowlisted activity feed advertisers see. Membership is managed by the advertiser's own admins. Ops admins can also suspend the organization, add notes, move ownership, put a removed member back and resend an invitation. See [OPS-ADMIN.md § Advertiser orgs](./OPS-ADMIN.md#advertiser-orgs).

## SOS review

`/(ops)/sos` — list + detail, gated on the `safety` permission. Uses
`client.safety.*` from `@workspace/ops-api-client`. Unacknowledged incidents
float to the top of the list regardless of the active filter, with a red
banner counting them; the list polls every 15s while anything is live and
every 60s when quiet.

While nobody has acknowledged a report, its row on Respond and All incidents and the top of its screen show how long it has waited, counting every second. It is amber, and red with "Late" after 5 minutes (`ACK_TARGET_SECONDS`, as on the web). Every clock shares one timer (`lib/ack-clock.ts`), which stops when none is on screen.

The driver's name, **Call driver**, **WhatsApp** and **Open map** are first, then the coordinates, which can be copied. "Within 12 m" shows only for the place it was reported from, because that is the only reading we have an accuracy for. Updates are marked **To the driver** or **Team only** before they are sent.

**Log an SOS**, on the Respond tab and All incidents, is for a driver who phones in. Unanswered reports alert everyone again after 3 minutes and every admin after 10. A reply to the driver counts as acknowledging.

Actions: Acknowledge / In progress / Resolve (resolution note **required** —
the API returns 400 without one). Only the driver can cancel. Photos the
driver attached show as a strip of thumbnails on the detail screen (tap for full
size). The file route is private, so each image loads with the same bearer token
as the API calls (`client.safety.photoFileUrl`). **Open map** opens Google Maps at
the last known location, falling back to where it was reported.

Ops push for a new SOS uses alert type `safety`, the **MAX-importance
`"safety"` Android channel** registered in `lib/push-notifications.ts`, and
deep-links to `/(ops)/sos/:id`. Without that registered channel Android
silently downgrades the alert to the default channel and no heads-up banner
appears. Full design: `docs/shared/SAFETY-SOS.md`.

## Support cases

`/(ops)/support/:id` (permission `support`): status, priority and **Assign to me** as chips over the conversation. The reply box says who will read it: **Reply** goes to the person, **Team only** is an internal note, shown in yellow. The conversation refreshes every 15 seconds. When the case is about a campaign, invoice, quote or payment, a card above the conversation names it and opens it, for people who may open that screen. A payment opens Money.

## Money (finances and payouts)

`/(ops)/finances`, the **Money** tab (permission `finances`; without it **no request is made**), on `GET /v1/ops/finance/*` and `/v1/ops/paystack/*` (the same data as the web). The open view lives in the address (`?tab=`), so a link from Needs you lands on it even when Money is already open.

- **Overview**: wallet funds held, the Paystack balance and what is waiting to settle, **New payout run** and **Refund**, **Needs attention** (each row opens the view that fixes it), the latest movements, then the period's figures and charts. **Revenue by day** turns into months on long periods. **Where revenue went** has the same figures as the web's flow diagram (`financeFlow`), as ranked bars. **Money in** is top-ups plus invoices paid online; **Invoice fees** (Paystack's fees on those) shows only when there are some.
- **Payouts**: one month at a time, opening on the latest month with something left to pay. Someone with `payouts` ticks pending or failed rows and presses **Review and send**; **Retry** on a failed row opens the same sheet with that one row. Paid rows say when. Below is the share of all payout value that has been settled.
- **Ledger** (with **Record a transaction**; a row opens its advertiser, for people with `campaigns`), **Wallets**, **Tools** (monthly cost).
- **Paystack**: Paystack's own payments, settlements, transfers, refunds and disputes, live, each matched to our records. A payment it took that we never credited is red, and **Check this payment again** credits it. **Match refunds** imports refunds made on Paystack. Search takes an exact reference or email.
- **Invoices**: quotes and invoices written by hand for work billed outside the wallet, on `/v1/ops/billing-documents`. Search, filter by unpaid, invoices, quotes or drafts, and write a new one. The list and an open document refresh by themselves when a customer pays or answers. Opening one shows what is still owed and offers only what its state allows: edit or email a draft, mark a sent quote accepted or declined, turn a quote into an invoice, record a payment, void it. It also shows **Overpaid by** when more came in than was owed, which payments were made online, and who answered a quote, with the reason if they declined. **Share PDF** shares the same PDF the web makes. While writing, **Preview the PDF** draws the real document from the form as it stands (`POST /v1/ops/billing-documents/preview`), with placeholders for blanks; it needs a connection, because the page that draws it (`components/billing/pdf-html.ts`) loads a pinned pdf.js. The rules (`billingActions`, `matchesBillingFilter`, `blankBillingDocument`) are in `@workspace/ops-contracts` (`billing-document.ts`) and the web uses them too. A payment recorded here never changes an advertiser's wallet.

The Ledger badge counts settled payments nobody has looked at; opening the Ledger clears it (`POST /v1/ops/payments/unseen`).

**New payout run** (`/(ops)/finances/payout-run?month=`) lists approved drivers with method and last 4 digits only, takes an amount for each and saves them as pending (`finances`). Here and on the web, saving sends only the amounts you changed, so a colleague's newer amount on another row stays. Saving alone pays nobody, and rows already sent are read-only.

Someone with `payouts` also has **Save and send** (**Save & disburse** on the web). It saves, reads the run back, and opens the send sheet below with the drivers that were filled in. It stops if a saved amount isn't the one on your screen (`payoutsToSend` in `payout-ui.ts`, shared with the web), and the sheet names anyone left out because they're on hold or weren't saved. If the answer to the save is lost, the screen says it may have been saved and that no money was sent, and the sheet doesn't open.

 When a driver changed where their money goes in the last 30 days, unsent rows say "Payout details changed 12 Dec", here and on the web, and the send sheet names them.

**Sending** (`components/finances/send-sheet.tsx`):

- Shows the total, estimated fees, the live Paystack balance and what is left after. Sending waits while the balance is short or can't be read, and the API checks again (`402 { balanceKes, requiredKes }`).
- Takes a press and hold (`hold-button.tsx`). Letting go, leaving the app or closing the screen first sends nothing. With a screen reader on, a double tap asks for confirmation instead.
- The receipt lists what was sent and what wasn't, with each reason. It never says "Payouts sent" when nothing was.
- **No answer isn't a failure.** A timeout, a dropped connection or a 5xx may come after money moved (`moneyOutcomeUnknown`). The sheet then says it doesn't know and points to the payouts or the ledger, instead of "try again". These calls wait up to 310 seconds, because the API may take 300 for a large batch. A payout can't go out twice (its reference is reused); a **refund can**, so its form doesn't offer to send again.

**Refund** also takes a hold. `createInFlightGuard` turns away a second press before the screen updates. The pure rules are in `@workspace/ops-contracts` (`payout-ui.ts`) and tested there, including the fee estimate the API uses too.

**Deploy order:** the `/v1/ops/finance/*`, `/v1/ops/payments/unseen` and `/v1/ops/dashboards/*` routes exist only on a deployed API of this version; ship the API before any ops-mobile OTA that contains these screens. Never call disburse or refund from a script: try them with the Paystack **test** key.

## Dashboards

The **Dashboards** group in Browse opens `/(ops)/dashboards/{campaigns,fleet,advertisers,support}`, the four ops-console dashboards on `GET /v1/ops/dashboards/*` (same SQL as the web, from `@workspace/ops-queries`). Each entry shows only with the web's permission: Campaigns and Advertisers need `campaigns`, Fleet `drivers`, Support `support`. Money (booked budget, budget by format, payout figures, spend and balances) is **absent from the API response** unless the user also holds `finances`, and the Support safety cards need `safety`; the screens draw only what arrived. Campaigns has the Pipeline / Delivery / Inventory mix tabs and opens on the one named by `?tab=`. Every dashboard has the 7d / 30d / 90d / All range toolbar and pull to refresh. Labels, health tones and wait wording are shared with web through `@workspace/ops-contracts` (`dashboard-format.ts`). Funnels draw as ranked bars on mobile, and the delivery gauge is a percentage. **When cases come in**, on Support, is the web's grid: a column for each week, darker on busier days; tap a day to read it. On Advertisers, tick several accounts at risk to message them together.

## Needs you (header bell)

The bell at the top of every tab opens `/(ops)/notifications`, **Needs you**: the actual things waiting, in groups. **Now** (SOS not acknowledged, failed payouts), **To review** (campaigns, driver applications), **Respond** (open support cases) and **Money** (payouts ready to send, new payments). Chips filter to one kind.

`lib/use-needs-you.ts` is the one source for the bell, the tab badges, the card on Overview and this screen, so their numbers always agree. Each part is only requested when the person holds its permission. Activity is in Browse (`activity` permission), with search, filters by record, action and app, and oldest first. The push previews are at `/(ops)/notification-preview` (Account → Alert previews).

## Overview

Built from what the person may open: the Needs you card first, then the period's figures for their areas. `scopeSubmissions` in `@workspace/ops-contracts` (`overview-scope.ts`, shared with ops web) decides which form figures a permission allows, and no request is sent for a figure the person can't see. Until the API has said what the person's role is, it shows loading placeholders and "Checking what needs you…"; if that fails, it shows the error with a retry.

## Network map

`app/(ops)/map.tsx` (More → Network map, needs the `drivers` permission) is the website's [network map](./OPS-ADMIN.md#network-map-demo-fleet) on a phone, with the same **simulated** fleet from `@workspace/geo/demo-fleet`; the foot of every list says it's demo data.

- The map is on top and the list under it: vehicle counts, then **Vehicles** (needs attention, active vehicles by road, on screen now) or **Campaigns** (plays today, booked areas, vehicles showing it now).
- Tapping a vehicle opens a short card; **Open details** adds location, play log, booked ads, screen health and driver, and follows it until you drag the map. Android's back button closes one step at a time.
- `/map?vehicle=KDH-482T` and `/map?campaign=savanna-air` open the same view as on the website, and **Copy link** copies the website's address.
- The buttons on the map hide the list for a bigger map, and show where you are (asks for location the first time).
- **Different from the website:** ads are one still frame (`assets/demo-fleet/*.jpg`, from the same clips), to keep the map light; the clips aren't in the app.
- `components/maps/fleet-map-model.ts` holds what is drawn and how the camera moves, for both the native map (`ops-map-native.tsx`) and the web page used in Expo Go and the browser (`ops-map-html.ts`). Add a layer there once and both get it. Vehicles are the website's pictures with the roof screen lit in the playing ad's colour (`taxi-screen.png` and `bike-screen.png`, white shapes the map tints).

## Live updates

While the app is open, `components/live-updates.tsx` listens to `GET /v1/ops/live`, the same stream as the web console, and refreshes the lists an event touches (`opsKeysForEvent` in `@workspace/ops-contracts`). It shows no message of its own; the push banner is the alert. The stream closes when the app leaves the screen, and coming back refreshes everything it covers.

## Search

The magnifier at the top of every tab opens `/(ops)/search`, on the same `GET /v1/ops/search` as the web palette: SOS, support cases, campaigns, quotes and invoices, payments, payouts, advertisers, drivers, fleet, leads, waitlist and media kit. The API leaves out whatever the person's role doesn't include. A driver, fleet partner, lead, waitlist or media kit result opens that record rather than its list. Before anything is typed it lists the sections the person may open. **Quick actions** come first and match what is typed: log an SOS, book for a customer, new invoice or quote, new payout run, record a transaction, new announcement (each by permission) and switch theme. They are in `app/(ops)/search.tsx`.

## Announcements

`/(ops)/announcements` (permission `announcements`) has **Sent**, **Templates** and **Holidays**. **New** writes one of two kinds:

- **Everyone**: a push or in-app notice to every user of the chosen apps.
- **Chosen advertisers**: in-app notice, push and email, in any mix, to the owners and admins (or every member) of the advertisers picked. It can start from a template, and shows how many people it reaches before sending. **Message** on an at-risk account in the Advertisers dashboard opens it on that account with the matching template (`?orgs=1&intent=dormant`).

Either kind, and a holiday greeting, can have a picture from the [Media Manager](#media-manager), or one uploaded to it there and then. A file without a description asks for one first. Phones without this version still upload through `POST /v1/notifications/broadcast-image`. The rules are in [OPS-ADMIN.md](./OPS-ADMIN.md#pictures).

**First name** and **Organisation** insert `{{first_name}}` or `{{org_name}}` at the cursor of whichever field was used last, and are refused if they would pass the limit (**65** title, **178** message). A tag that nothing would fill in stops the send. The preview uses sample values; drivers have no organisation. Templates are written, changed and archived at `/(ops)/announcements/templates/[id]`.

Sending waits up to 310 seconds, because a large send takes minutes. If no answer comes back, the screen says so and points to the list instead of offering to send again. Wording, limits and rules shared with the web are in `@workspace/ops-contracts` (`announcement-ui.ts`, `outreach.ts`).

**Holidays** lists the automatic greetings of the coming 12 months. Each has a switch that saves at once. Open one to confirm its date, change or skip it, and **Add a holiday** for one that isn't listed, this year only or every year. Confirming today sends at once (from 8 am when it is still night), and turning on one that is due today can send it at the next run, so both ask first. **See who gets it and the email** looks everyone up, so it waits for a tap. A reminder to confirm a date opens this tab. The rules are in [OPS-ADMIN.md](./OPS-ADMIN.md#announcements). **See the full email** then shows the whole email as people receive it.

## Media Manager

`/(ops)/media`, from **Browse → Media Manager**, for anyone with `campaigns` or `announcements`. The same files, folders and stars as `/media` on the web: search, filter, order, upload several at once, rename, describe, move and delete. A folder opens as its own screen (`?folder=3`), so going back leaves it. iPhone photos arrive as JPG. Tapping a file lists where it is used; tap its picture to see it full size or play the video. The rules are in [OPS-ADMIN.md](./OPS-ADMIN.md#media-manager).

## Shared list, record and form screens

- Lists use `RecordList` (`components/app/record-list.tsx`): search, filters, rows, paging, pull to refresh, and loading rows shaped like the real ones.
- Records and forms use `components/entity/*`.
- Controls come from `@workspace/mobile-ui`. Charts in `@workspace/mobile-charts` use the same fonts.

## Users

`/(ops)/users`, from **Browse → Users**, ops admins only (as on web, where `/users` needs `requireOpsAdmin`; `GET /v1/users` is `requireOpsAdminAccess`). Anyone else gets a no-access screen and no request is made. **Advertisers** and **Drivers** come from `GET /v1/users?type=` with a debounced search (name, email, phone) and 25-row pages loaded as you scroll; each row shows name, company (customers), email, phone, joined date and status (Active / Banned / Locked). **Staff** is the ops team list (`GET /v1/team`), searched on the phone by email or role and filtered by Admins or Members. Tap an advertiser or driver for their screen (`/(ops)/users/[type]/[id]`).

**Account controls** work as on the web: [OPS-ADMIN.md § Account controls](./OPS-ADMIN.md#account-controls-bans-suspensions-payout-holds). They are on the person's screen, on an organization's screen (ops admins) and, for payout holds, in the payout run. The person's screen, the organization's and the payout run aren't saved on the phone, because they hold private reasons.

## Bulk approve and reject

On **Campaigns** and **Driver applications**, long-press a row to start selecting; tap more rows to add or remove them (up to 100, the API's batch limit). A bar shows the count with **Approve** and **Reject**. Both ask first and state the count; Reject needs one reason, which is shown to every row it applies to. Only rows still in review change; the rest are skipped, and the result line reads like the web's: "2 approved, 1 skipped (not in review)". Changing the status filter clears the selection. A second tap on Approve/Reject while a batch is in flight is ignored. Calls `POST /v1/campaigns/bulk-review` and `POST /v1/driver-applications/bulk-review`.

**Leads**, **Waitlist** and **Media kit** can also delete the selected rows, after asking. On the other lists with an Export button, apart from Roles and the Ledger, selecting only chooses what to export.

## Filters and saved views

A filter on a list is always a dropdown (`FilterMenus`). `FilterChips`, with every choice in view, is for the parts of one
screen, such as the campaign stages, and for actions.

Campaigns, Leads, Fleet, Drivers, Waitlist, Media kit, Driver applications, Advertisers, Support, Activity, Announcements, SOS and the Advertisers and Drivers parts of Users have the web list's filters and a **Views** chip, in one row under the search. A chip with an arrow opens a list to choose from. On Campaigns (**Stage**), Driver applications, Leads, Fleet and Drivers (**Status**) the main filter comes first in that row, with counts where there are any. Views are the same ones as on ops web ([OPS-ADMIN.md](./OPS-ADMIN.md), "Saved views"): save, open, rename, delete, or make one open by itself. SOS has no default. A view holds filters, not the order. If a saved filter no longer exists, it is left out and a note names it.

On Campaigns, the In review stage and All can be filtered and saved. Live, Scheduled, Needs changes, Completed and Closed show the board's column, without filters. A search looks through every stage, and clearing it brings the stage back. The code is `lib/use-list-view.ts`, `lib/list-state.ts` and `components/app/list-filter-bar.tsx`.

## Exporting lists

Every entity list (Leads, Fleet, Drivers, Waitlist, Media kit), **Campaigns**, **Driver applications**, **SOS**, **Support**, **Activity**, **Announcements**, **Advertisers**, **Users**, **Team**, **Roles**, **Ledger**, **Integrations** and content drafts has an **Export** button: pick **Excel**, **CSV** or **PDF** and the file opens in the system share sheet. It exports the rows loaded so far, or just the selected rows when a selection is active (the button then reads "Export selected" and the file name ends in `-selected`). Excel and PDF made this way hold at most 500 rows, the route's limit. Lists with saved views also offer **All N matching** when more rows match than are loaded: the API makes that file (`POST /v1/ops/exports`), up to 10,000 rows, or 500 for PDF. A format that can't hold them all says so and can't be chosen. A campaign stage that holds more than the board sends says which part you get, such as "The newest 50 of 83". With no rows the button is off. Columns match the ops web tables' CSV columns. CSV is built on the phone with `toCsv` and written with `expo-file-system`; PDF and Excel come from `POST /v1/ops/documents/export` (Excel with `format: "xlsx"`) and are refused unless the file really is one (a proxy error page is never shared as a PDF, and an API that predates Excel answers with a PDF). File names come from `exportFileName()`, e.g. `drivers-2026-11-12.csv`. The code is `lib/export-list.ts` and `components/app/export-button.tsx`. Team and Roles export under the `admin` permission, like the web.

## Campaign funding

A pill on the campaign screen reads **Funded · KES 12,500 held** when the advertiser's budget was paid for and held (`funded_at` is set; the budget is locked and a rejection releases it), or **Not funded**. Same wording as the ops web review panel.

## Settings

The same rules and API as the web: [OPS-ADMIN.md](./OPS-ADMIN.md). The first three are under **Browse → Settings**.

- **Pause switches** (`/(ops)/settings/pauses`, permission `flags`) stops payments, payouts, bookings or driver sign-ups for everyone. Pausing asks for a reason, the message people see and when to remind us; resuming asks first. While something is paused, Overview shows a notice that turns red after the reminder time. Only people with `flags` see that notice on the phone, because `GET /v1/pauses` needs it; the web shows it to all staff.
- **System health** (`/(ops)/settings/health`, admins) lists the scheduled jobs, the ones needing attention first, with their last runs and **Run now**, which asks first because it does the real work. Below are Paystack, email and live updates.
- **Company and billing** (`/(ops)/settings/company`, admins) edits what is printed on invoices and quotes. Each card is saved by itself, and new bank or paybill details are shown old and new before they are saved. **See a sample invoice** opens the real PDF from what is typed, saved or not. These details are never kept on the phone.
- **My alerts** (`/(ops)/settings/alerts`, from **Account**, everyone) chooses what reaches you by phone and by email, and sends you a test.

## Integrations ledger

**Browse → Integrations** (ops admins only) opens `/(ops)/settings/integrations`: every tool and subscription the company pays for, from `GET /v1/ops/integrations`. The header shows the monthly cost in KES and USD, annual cost, active and free counts, and a donut by category; the totals are computed on the server with the ops console's own `totals()`, so the two always agree. Tap a row to edit it, or **Add integration**; **Delete** is inside the edit sheet and asks first. The form validates with `integrationInputSchema` (`@workspace/ops-contracts/integration-costs`), the same schema the console's server actions and the API use. The list has a search, and filters by category and status. An empty ledger offers **Load the starter list** (`POST /v1/ops/integrations/seed`). Every create, update and delete writes an audit event (entity `integration`).

## Push notifications (ops staff)

When someone submits a **driver application**, **fleet partnership**, **campaign brief** on the marketing site, or an **advertiser campaign for review**, the registered devices of staff who may open that screen receive the matching alert (`AdminAlert` / `campaign_submission`): admins, and roles with the permission it needs (finance alerts need `finances`, support needs `support`, and so on). An SOS reaches everyone. If the roles can't be read, everyone gets it rather than nobody.

| Piece | Location |
|-------|----------|
| Token registration (after Clerk sign-in) | `apps/ops-mobile/lib/push-notifications.ts` |
| API store + send | `apps/api/app/v1/push-tokens`, `apps/api/lib/push/ops-alerts.ts` |
| Delivery receipts | `apps/api/lib/push/receipts.ts`, `apps/api/app/v1/push-receipts/check` |
| DB tables | `ops_push_tokens`, `push_tickets` (see `apps/web/prisma/scripts/ops-schema-additive.sql`) |

### Tickets vs receipts

Expo answers a send with a **ticket**, which only means it queued the message. Whether FCM or APNs actually accepted it is in the **delivery receipt**, available a few minutes later and kept for 24 hours.

Every message is written to `push_tickets` as `pending`. Resolving those rows to `ok` or `error` deletes tokens that came back `DeviceNotRegistered` and recomputes `delivered_count` on `announcement_broadcasts`.

Only the **nightly cron** at 03:00 UTC (`apps/api/vercel.json`), or ops calling the route, does this. Vercel's Hobby plan permits **one cron run per day**, and a `*/15 * * * *` schedule fails the deploy outright; on Pro, tighten it, because a push sent just before 03:00 has no receipt left to read the next night (it counts as `expired`). An announcement that also went in-app, to the web or by email isn't marked failed when only its pushes failed. Tickets are deleted after 30 days.

So the `delivered_count / target_count` shown in the ops console is **0 right after sending** and fills in once the nightly check has read the receipts. A broadcast stuck at `0/N` with a `MismatchSenderId` error means the FCM V1 key and `google-services.json` belong to different Firebase senders.

The endpoint accepts either an ops session or `Authorization: Bearer $CRON_SECRET`. Set `CRON_SECRET` in the API environment.

### Resend

See **Announcements** above for writing and sending from the phone.

Ops web and ops-mobile list past broadcasts with a **Resend** action. It reuses `POST /v1/notifications/broadcast` with the same title/body, so a resend creates a **new** `announcement_broadcasts` row and a fresh fan-out — it does not mutate the original send.

### One-time setup

1. **Database** — run the additive SQL (safe; does not touch Payload tables):

   ```bash
   npm run db:ops-schema -w web
   ```

2. **FCM (Android)** — in [expo.dev](https://expo.dev) → **admobihq-ops** → **Credentials** → **Push notifications**, upload your Firebase Cloud Messaging **service account key** (FCM v1). Without this, tokens register but Android push will not deliver.

3. **Deploy API** — redeploy `apps/api` so `/v1/push-tokens` and form hooks are live.

### OTA vs rebuild

Push **registration and handlers are JavaScript only** — ship fixes with:

```bash
npm run update:preview -w ops-mobile
```

No new APK is required unless you change native config (`app.json` plugins, permissions) or bump `runtimeVersion`. Your current preview APK already includes `expo-notifications`.

### Test on a physical device

1. Install the EAS preview APK (not the local Gradle dev client).
2. Sign in with `@admobihq.com`.
3. Accept the notification permission prompt.
4. Submit a test driver/fleet/campaign form on the marketing site.
5. Tap the notification — it should open the matching record in ops.
