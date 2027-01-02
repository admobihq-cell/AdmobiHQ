# Lifecycle messages, reports and ops controls: build tasks

Spec: `docs/superpowers/specs/2027-01-01-lifecycle-and-ops-controls-design.md` (approved 2027-01-01).
Code maps, in the SDD workspace: `map-campaigns-payments.md` (F3, F5, F6), `map-messages-reports.md` (F1, F4, F7, F23, F24), `map-ops-sos-controls.md` (F28, F29, F33, F34).

## Global Constraints

- **Precedence: the spec beats the maps.** Not built although a map mentions it: money on share links, skipping review for copied artwork, resetting 2FA, a driver weekly summary, paying documents that have no organization.
- Run `graphify query "<question>"` before searching code. Start commands from `C:/Users/victo/Documents/GitHub/AdmobiHQ` (uppercase C).
- **Do not commit, push, deploy, switch branch, stash, or touch production.** The controller commits. List every file you changed in your report.
- **Edit only files your task owns.** Other builders work in this folder at the same time. If you need another file, say so in your report; do not edit it. Ignore type errors in files you don't own.
- **Tests:** write them first for money, access and SOS. Run tests that don't use the database yourself. Write database-backed tests too, but do not run them: list them for the controller. Never run a whole suite.
- Inside a transaction, pass `tx` to `assertOrgMayAct` and `payoutsHeld`: Vercel has one database connection, and a second one hangs. Local tests won't show it.
- No subagents. No Claude names or trailers anywhere.
- Screen tasks also own the matching function in their app's `lib/*-client.ts`: add only, never rewrite.
- The report `task-1-report.md` in the SDD workspace lists every shared type, client method and route: use those, don't invent new ones.
- Smallest change that works; reuse what exists. Never cut validation, money safety or access checks.
- User-facing text: short, plain sentences. No invented numbers (views, taxi counts). "they" for people.
- Days are Nairobi days: compare `nairobiDay`, never times.
- Jobs and sends are safe to run twice. Customer-visible features sit behind their platform flag.
- Another organization's record is always 404. Money needs `billing:read`, checked per person.
- New web UI follows the nearest existing screen, works in light, dark and at 375px. New phone UI uses the existing mobile components.
- Update the matching living doc in `docs/` for your feature, in files your task owns.

## Task 1: Database, shared types, API client and route notes

One additive, hand-written migration `20270101000000_lifecycle_and_ops_controls`, schema.prisma to match, `npx prisma generate` and `npx prisma validate`. Apply it with nothing: the controller runs `db:migrate:deploy`.

**New tables** (snake_case, style of `ops_alert_preferences`):
- `notification_preferences`, `notification_sends`, `campaign_feedback`, `report_share_links` (NO include_money), `org_report_recipients`: as in map-messages-reports.md section 2. Also `advertiser_orgs.report_recipients_set_at`: null means never configured, so owner and admins get reports; set with no rows means nobody.
- `campaign_creative_changes`: map-campaigns-payments.md F6, with the partial unique index.
- `saved_views` (+ `is_default`, at most one default per audience+user+page by partial unique index), `account_restrictions` (+ `email_hash`, `phone_hash` nullable, indexed; kind ban|suspend|payout_hold), `account_notes` (+ `kind` note|warning): map-ops-sos-controls.md F33/F34b.
- `holiday_greetings`: id, holiday_key, year, name, date (date), enabled, date_confirmed_at, date_confirmed_by, channels text[], audiences text[] (customer|driver), title, body, email_subject, email_body, reminded_week_at, reminded_day_at, status (planned|sending|sent|skipped), started_at, sent_at, broadcast_id nullable, updated_by_email, timestamps; unique (holiday_key, year).

**New columns:** `payments.billing_document_id` (Restrict, indexed); `billing_document_payments.payment_id` (unique) and `provider_ref` (unique); `billing_documents.decided_at/decided_by/decline_reason`; `campaigns.continues_campaign_id` (self, SetNull, indexed); `safety_incidents`: driver_clerk_user_id nullable, `reported_place`, `logged_by_clerk_id`, `logged_by_name`, `client_request_id` unique, `escalated_at`, `admins_alerted_at`; `platform_flags.first_enabled_at` (set once, the first time it is switched on: the "launch date" that stops old campaigns getting messages).

**Flags** in PLATFORM_FLAG_KEYS, all off: `lifecycle_messages`, `campaign_reports`, `invoice_payments`, `artwork_changes`, `campaign_copies`, `holiday_greetings`.

**Contracts** in ops-contracts, one new file per area: notification types and `wantsNotification` (copy ops-alerts.ts; optional types listed in spec feature 4 plus `holiday_greetings`; weekly summary off by default, rest on), campaign copies, creative changes, document checkout/decision, reports and share links, feedback, saved views, exports, account restrictions/notes/timeline, SOS log, holidays (catalogue above, Easter computation, expected Islamic dates with built-in `Intl` `islamic-umalqura`, Diwali from a small table 2027-10-29 and 2028-10-17 and none after). Request schemas are strict and bounded.

**Jobs** in jobs.ts + vercel.json: `holiday_greetings` 05:00 UTC, `lifecycle_daily` 05:30, `reports_daily` 06:30.
**Route notes** in route-catalog.ts for every route in tasks 3 to 14, its test updated (system count 7 to 10). **Client methods** in ops-api-client for every route staff or phone apps call.
Keep the three job routes as minimal `jobRoute` handlers that do nothing yet, so the tests pass.

**Owns:** schema.prisma, the migration, packages/ops-contracts/**, packages/ops-api-client/**, route-catalog.ts + test, vercel.json, the three new cron routes, and any file that stops compiling only because of these changes.
**Tests:** Easter 2027 = 28 March, 2028 = 16 April; Eid al-Fitr expected 2027-03-09; preference defaults and always-on refusal; schema bounds.

## Task 2: Sending foundation and restriction check

- `apps/api/lib/notifications/send-once.ts`, `wants.ts`, signed unsubscribe tokens (`UNSUBSCRIBE_SECRET`, HMAC, no expiry, scoped to audience+user+type; optional email without the secret set is not sent, and says so in the job summary), email options: map-messages-reports.md section 2 and bugs 7 to 9. A helper that sends one optional or always-on notice to one person across channels through the ledger and the preference check, rechecking restriction.
- Preference check added to `fanOutCustomerCampaignNotice`, `notifyCustomerUsers`, `notifyDriver` (push only, inbox always).
- `apps/api/lib/access/restrictions.ts`: read active restrictions (ended suspensions are inactive on read), cached about 60 s, `restrictionFor(subject)`, `assertOrgMayAct(orgId)`, `payoutsHeld(driverIds)`, `restrictedUserIds(audience)`. No screens or routes.
- `platform-flags` write path sets `first_enabled_at` once; a helper `flagLaunchedAt(key)` returns null when off. Plain labels for the six new flags in the ops flags screen.

**Owns:** apps/api/lib/notifications/**, lib/access/restrictions*, lib/email/send-email.ts, lib/advertiser/advertiser-notify.ts, driver notify file, the platform flag store/route, apps/ops/components/settings/platform-flags-view.tsx (FLAG_COPY), docs/shared/EMAIL.md.
**Tests:** claim, retry, two runs at once, always-on, token tampering, expired suspension.

## Task 3: Pay an invoice, answer a quote (API), payout email

Spec feature 5; map-campaigns-payments.md F5 in full, including every listed bug. Also the driver payout email (spec feature 7). Checkout needs flag `invoice_payments`; settlement, refunds and disputes must work even when the flag is off.
**Owns:** apps/api/lib/payments/**, lib/billing/**, v1/customer/finance/documents/**, v1/ops billing-documents and payments routes, packages/ops-queries/src/finance.ts, DriverPayout template, docs for billing and payments.
**Tests (database-backed, listed for controller):** no wallet row and no extra invoice; replayed webhook; void mid-checkout; same-amount top-up; refund reopens the balance; dispute; cross-org 404; expired quote; under KES 3 refused.

## Task 4: Notification choices, team notices, welcomes (API)

Spec features 4, 7 (welcomes only), 24; map-messages-reports.md F4, F7, F24. Preference routes for advertiser and driver, public unsubscribe (GET never changes anything; POST does; supports one-click header), announcements and organization outreach respect the choice and skip restricted people, role/removal/ownership notices, welcomes keyed to the person.
**Owns:** v1/customer/notification-preferences, v1/driver/notification-preferences, v1/public/unsubscribe, lib/push/broadcast-*.ts + tests, lib/customer/customer-auth.ts (welcome only), driver-profile-store.ts, v1/customer/org/members/**, org/transfer-ownership, welcome and TeamChange templates, lib/email/templates fixtures and new-emails.test.tsx.

## Task 5: Log an SOS, and escalation

Spec features 28, 29; map-ops-sos-controls.md F28, F29 and bugs 1 to 11. API, ops web and ops phone screens. At 3 minutes alert all ops staff again; at 10 minutes alert every ops admin by push and email, whatever their alert settings say. There is no backup person setting. Timer: `@vercel/queue` `send()` with `delaySeconds` 180 and 600 behind one small function; the claim-and-alert logic is a separate tested function. Load the `vercel:queues` skill. A failed or missing queue never fails the SOS. Inside a transaction always pass `tx` to shared helpers: Vercel has one connection, and a second one hangs. Live delivery can't be tested here: say so in docs as a release check.
**Owns:** v1/driver/sos/**, v1/safety-incidents/**, lib/safety/**, lib/push/ops-alerts.ts, the queue consumer, vercel.json (functions trigger), apps/api/package.json + lockfile, ops web sos screens, ops-mobile sos screens, docs/shared/SAFETY-SOS.md.
**Must test:** acknowledge beats escalation; cancelled never escalates; duplicate delivery alerts once; no staff name reaches the driver.

## Task 6: Artwork changes and campaign copies (API)

Spec features 6 then 3; map-campaigns-payments.md F6, F3. No review skip. `createBooking` calls `assertOrgMayAct`. Check video length against paid seconds on normal uploads too if it is missing. Flags `artwork_changes`, `campaign_copies`. Store the copy mode so an extend draft is never returned for add budget. Always write `continues_campaign_id` and `continues_mode` together, and treat the link as the truth. Fill `same_artwork_as` and `feedback` only in ops routes, with a test. `retireOrgRows` clears open artwork changes before deleting files, revokes report links and deletes report recipients. Close changes still open when a flight ends.
**Owns:** apps/api/lib/campaigns/** , lib/bookings/**, v1/customer/campaigns/**, v1/campaigns/[id]/** (NOT v1/campaigns/route.ts), advertiser-org.ts deletion part, media delete guard, docs for campaigns.

## Task 7: Filters in the address, saved views, export (API and ops web)

Spec features 33, 34a; map-ops-sos-controls.md F33, F34a, bugs 12 to 23. Includes the `market` and `artworkChange` filters on the campaigns list.
**Owns:** v1/campaigns/route.ts, v1/saved-views, v1/customer/saved-views, v1/ops/exports, apps/api/lib/queries/**, apps/ops/lib/queries/**, apps/ops/lib/table-export.ts, apps/ops/components/entity/**, table-toolbar.tsx, every ops web list view (campaigns-view.tsx included), docs/ops.

## Task 8: Restrictions and account controls (API)

Spec feature 34b; map-ops-sos-controls.md F34b, bugs 24 to 39. Enforcement at every entry point, plus the ops routes, and `/v1/customer/account-status` and `/v1/driver/account-status` so the apps can show why. `restrictionFor` throws when the database can't be read: the always-open routes (SOS, support, receipts, refund requests, export, deletion) must not call it, or must catch that. SOS, support, receipts, refund requests, export and deletion stay open.
**Owns:** lib/customer/customer-auth.ts, lib/driver/driver-auth.ts, lib/access/**, v1/users/**, v1/advertiser-orgs/**, live stream and invitation routes, push-tokens routes, lib/payments/start-checkout.ts, settle-payment.ts, payouts.ts (hold), public booking writes (invoice checkout too: `startCheckout` covers it, and `checkoutErrorResponse` returns `restrictedResponse`), docs/shared/SECURITY.md.
**Must test:** banned driver can send an SOS; suspended organization can't start a campaign by any route, nor through a payment already open; hold placed while a payout is pending; expired suspension lets the person in.

## Task 9: Invoice and quote screens

Spec feature 5 screens: customer-web billing, customer-mobile wallet, ops web billing payments panel, ops-mobile finance documents, and both payment return screens. Show "Overpaid by", online payments and the decline reason; say on a campaign-linked invoice that paying it doesn't pay for the campaign; the return pages use `billingDocumentId` and never say "added to your balance" for an invoice; ops Finances shows `invoiceFeesKes` on its own line and renames "Money in (top-ups)", which now includes invoices; the same label on the ops phone overview ("Top-ups against spend"); never print a raw user id for who answered a quote. Hide Pay and the answer buttons from people without `billing:write`.
**Owns:** those screen files, and `overview-tab.tsx` in ops web and ops-mobile finances.

## Task 10: Lifecycle messages and reports (API)

Spec features 1, 7 (feedback, win-back), 23, weekly summary; map-messages-reports.md F1, F7, F23 and bugs 1 to 35. `lifecycle_daily`, `reports_daily`, report settings, share links, public report and feedback routes. People without an account get live and wrap-up emails only: no feedback, win-back or weekly emails, because they have no way to store an opt-out. If a campaign contact is also a member, send once and apply that member's choice. Both jobs call `sendNotices` a second time in the same run to retry failures.
**Owns:** v1/cron/lifecycle-daily, v1/cron/reports-daily, lib/reports/**, lib/analytics/**, lib/campaigns/lifecycle-messages.ts, v1/customer/reports/**, v1/customer/finance/statements/**, v1/customer/org/report-settings, v1/public/campaign-reports, v1/public/campaign-feedback, their templates and fixtures, docs/shared/EMAIL.md, docs for reports.
**Must test:** no money to a member without billing access; old campaigns get nothing at launch; second run sends nothing; recipients never share one email.

## Task 11: Account control screens

Spec feature 34b screens: ops web and ops phone person pages, organization and payout controls, and the "Your account is restricted" screen in all four customer and driver apps (driver keeps the SOS button).
**Owns:** ops users, advertiser-orgs, driver-application detail and payout screens (web and phone); the access gate in the four apps.

## Task 12: Artwork and campaign copy screens

Spec features 3, 6 screens: customer-web and customer-mobile campaign detail, ops web and ops-mobile campaign detail, linked campaigns in reports.
**Owns:** those campaign detail and campaign report screens.

## Task 13: Choices, report settings and public pages

Spec features 4, 7, 23 screens: notification settings in four apps, report recipients, share link buttons, public report, feedback and unsubscribe pages, inbox labels by type (also `role_changed`, `ownership_transferred`; see item 4 under "Needed from others" in task-4-report.md).
**Owns:** notification settings screens, customer-web middleware.ts, customer-web app/report, app/feedback, app/unsubscribe, notifications-map files. Share button goes in a new component; Task 12 has already finished with the report screens when this runs.

## Task 14: Holiday greetings

Spec addendum. Job, sending through the announcement records and the send ledger, ops routes (list coming 12 months, edit, confirm date, preview, add, skip), ops web page under Announcements and a phone list. Flag `holiday_greetings`. Claim the row before sending; each person once; respects choices and restrictions; one email per person, never a shared "to". The daily job runs once, so call `sendNotices` a second time in the same run to retry failures, within the time limit. Also do items 3 and 7 under "Needed from others" in task-4-report.md (preview count for email-only outreach; say that some people only get the inbox note), and add plain labels for the six new flags to `FLAG_COPY` in ops-mobile `profile.tsx`.
**Owns:** v1/cron/holiday-greetings, v1/ops/holidays/**, lib/holidays/**, HolidayGreeting template, ops web announcements holidays files, ops-mobile announcements holidays file, ops-mobile profile.tsx (FLAG_COPY), the ops web and phone announcement composer and detail screens, v1/notifications/broadcast-orgs/preview, docs/ops holiday section.
**Must test:** unconfirmed date never sends; second run sends nothing; confirm today sends once; missed day isn't sent late; opted-out person gets inbox only.

## Task 15: Saved views and export on phones, and customer Reports

Spec features 33, 34a remaining screens.
**Owns:** ops-mobile filter and export components and lists, customer-web reports filters.

## Task 16: Privacy, docs and API requests

New tables in account deletion, retention, data export and privacy categories (map-messages-reports.md bug 36, map-ops-sos-controls.md bugs 10, 40). Ban evidence (hash) survives deletion, with the reason documented. Apply every doc, privacy and export item listed under "Needed from others" in all task-N-report.md files. An unsubscribe link must do nothing once the account is deleted. Blank the live service keys in `apps/api/vitest.config.ts` (Resend, Upstash, Paystack, Clerk, Blob, Cloudinary, Sentry): `lib/load-env` gives every local test the real ones. The payments export gains the invoice number (exact change in task-3-report.md). Feature inventory, Bruno requests, DATA-LAYER.md, environment variable docs.
**Owns:** lib/privacy/**, data-export.ts, contracts/privacy.ts, bruno/**, docs/** not claimed earlier.

## Task 17: Ops picture library, and pictures on greetings and announcements

Spec addendum 2. Added 2027-01-01 at the owner's request. Runs after Task 14's fix round 1, which adds the switches and Repeat every year. Table `ops_media_assets` and `holiday_greetings.image_url`, `image_alt` come from the controller's migration. Ops routes to upload, list, search, rename and remove; a picker on ops web and the ops phone, used by the announcement composer (apps and organizations) and by holiday greetings; the picture in the inbox, phone alert and email. Reuse the crop, upload and image checks the composer has now.
**Owns:** v1/ops/media/**, lib/ops-media/**, the composer and holiday screens (web and phone), HolidayGreeting and OutreachMessage templates (picture only), the picture part of the announcement senders, docs/ops and docs/api sections for it.
**Must test:** no `announcements` permission gets 403; a file that isn't really a picture is refused; an organization's file can't be picked; a removed picture still shows in sent messages; a greeting with a picture carries it to next year; a send still goes out when the picture can't be loaded.

## Order

1, then 2, each reviewed before the next. Then at most three at once: {3, 4, 5}; {6, 7, 8}; {9, 10, 11}; {12, 14, 15}; 13; 16. The controller runs database tests and the full checks after each group.

## Task 18: Media Manager for ops

Added 2027-01-02 at the owner's request. Ops gets the advertisers' Media Manager as its own page: folders, stars, search, grid and list, upload, rename, move and delete. It replaces the Pictures tab of Announcements. The screens are shared through `packages/ui`. Files are private, like advertisers' files. Choosing one for an announcement or greeting makes a public 1200 × 600 copy, and choosing one for a booking makes a copy in the customer's own library. Open to staff with `campaigns` or `announcements`. Runs after Task 17, beside the last leftovers.
**Owns:** v1/ops/media/**, lib/ops-media/**, packages/ui media components, customer-web components/media, ops web /media and the pictures files, the artwork part of the booking panel, the phone's pictures screens, one migration.
**Must test:** neither permission gets 403; the two libraries never mix; one public copy per file, also when two people choose at once; a failed copy to a booking leaves nothing behind; pictures from before keep working.
