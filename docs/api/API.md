# Business API (`apps/api`)

Dedicated REST API at **`api.admobihq.com`** for marketing form submissions, ops admin CRUD, and the first customer/driver self-service routes. Full handler inventory: [FEATURE-INVENTORY.md §1.2](../shared/FEATURE-INVENTORY.md#12-appsapi--business-api-route-handlers-only-no-ui). Auth: [AUTH.md](../shared/AUTH.md).

**Deployment:** [DEPLOYMENT.md](../shared/DEPLOYMENT.md) · **Local dev:** [DEV-SETUP.md](../shared/DEV-SETUP.md) · **Data model:** [DATA-LAYER.md](../shared/DATA-LAYER.md)

## URLs

| Environment | Base URL | Health check |
|-------------|----------|--------------|
| Production | `https://api.admobihq.com` | `GET /v1/health` |
| Staging | `https://api.staging.admobihq.com` | same |
| Local dev | `http://localhost:3003` | same |

There is **no admin dashboard** on this host — only an info page at `/` and JSON endpoints under `/v1`.

### Landing page route list

The page at `/` (`apps/api/app/page.tsx`) lists every route, grouped by who may call it: Public, Ops console, Advertiser app, Driver app, System. It is prerendered at build time from `apps/api/lib/route-catalog.ts`, which reads the route files under `app/v1` for paths and methods, so the list cannot fall behind the code. Production (`VERCEL_ENV=production`) answers 404 instead; the catalogue shows on local, preview and staging. Only the one-line note per route is hand-written, in the `NOTES` map in that file.

**When you add a route**, add its note to `NOTES`. `lib/route-catalog.test.ts` fails until you do. A route under a new first path segment also wants a title in `RESOURCE_LABELS`; without one it falls back to the title-cased segment.

## Route map

Every handler under `/v1` is on the landing page at `/`, which is generated. Grouped by auth, not every `[id]`/`bulk` variant:

| Path | Auth | Purpose |
|------|------|---------|
| `GET /v1/health` | None | Smoke test |
| `GET /v1/public/config` | None (CDN + in-memory cache; rate-limited on cache miss) | Platform flags (`deliveries`, …) |
| `POST /v1/public/leads` | None (CORS) | Campaign + fleet partner forms |
| `POST /v1/public/drivers` | None | Driver enrollment |
| `POST /v1/public/waitlist` | None | Waitlist signup. Always answers `{ success: true }`, whether or not the email was already on the list |
| `POST /v1/public/media-kit` | None (Turnstile) | Media kit request; emails the creative spec PDF |
| `GET /v1/public/announcements` | None | Public announcement poll |
| `GET /v1/public/payment-return` | None | Page Paystack sends phone payers to. Opens `admobihq-app://payment-return?reference=…` and says nothing about the payment |
| `POST /v1/public/push-tokens`, `/v1/public/driver-push-tokens` | None | Expo push-token registration. Both apps: `signedOut: true` unlinks the phone from its last account; without it, a request that lost its token keeps the link |
| `POST /v1/public/support`, `/v1/public/support/[id]/messages` | Per-case token or account token (see below) | Customer/driver support cases |
| `/v1/leads`, `/v1/fleet`, `/v1/drivers`, `/v1/waitlist`, `/v1/media-kit` | Ops Clerk JWT | Ops admin CRUD (+ `[id]`, `bulk`). A `PATCH` changes only the fields it is sent; `null` empties an optional one. Adding a waitlist email that is already there is a `409`; adding a deleted one brings it back |
| `/v1/driver-applications` (+ `bulk-review`) | Ops Clerk JWT | Onboarding review (documents via driver instance). List takes `status` and `search` (name, phone, city). `POST …/bulk-review` works like the campaigns one: `{ ids (1–100), decision: "approved" \| "rejected", reason? }`, only `submitted` rows change, returns `{ updated, skipped }` |
| `GET /v1/stats`, `GET /v1/audit`, `GET /v1/me` | Ops Clerk JWT | Dashboard stats, activity trail, current user. An unknown filter value on `/v1/audit` is a `400` |
| `GET/POST /v1/saved-views`, `PATCH/DELETE /v1/saved-views/[id]` | Ops Clerk JWT + that list's permission | Your own saved filters for one ops list (`?page=campaigns`). `POST { page, name, query, isDefault }`: only filters that list has (`400`), at most 30 per list. SOS can't have a default view |
| `POST /v1/ops/exports` | Ops Clerk JWT + that list's permission (`users`: admin) | Every row that matches, as a file: `{ list, filters, format: "csv" \| "xlsx" \| "pdf" }`. Up to 10,000 rows, or 500 for PDF; more is a `413`. 20 per 10 minutes, 5 for users. Writes an audit event |
| `GET/PATCH /v1/flags` | Ops Clerk JWT | Platform flags (write); public read is `/v1/public/config` |
| `GET/PATCH /v1/ops/alerts`, `POST /v1/ops/alerts/test` | Ops Clerk JWT | Your own alert settings: `PATCH { type, channel: "push" \| "email", enabled }`. Only types your role covers (`403` otherwise); SOS on phones can't be turned off (`400`). The test goes to the caller only |
| `GET/PATCH /v1/ops/company`, `POST /v1/ops/company/sample` | Ops Clerk JWT, **admin role** | Admobi's own details on invoices, quotes and other PDFs. `PATCH { details, confirmPayment? }` changes only the fields sent; new bank or paybill details without `confirmPayment: true` are a `409`, and once saved every admin and `ADMIN_EMAIL` are emailed. The sample is a PDF from unsaved details |
| `GET /v1/ops/health` | Ops Clerk JWT, **admin role** | Scheduled jobs with their status and last 14 runs (`job_runs`), and whether email and live updates are set up. The four job routes go through `jobRoute` (`apps/api/lib/jobs.ts`): it checks the caller, records the run, and emails the team when it fails. Starting one by hand while it is running is a `409` |
| `GET/PATCH /v1/pauses` | Ops Clerk JWT (`flags`) | Pause switches: `payments`, `payouts`, `bookings`, `driver_signups`. `PATCH` takes `{ key, paused: true, reason, message, remindInHours? }` or `{ key, paused: false }`. Resuming payouts also needs `payouts`; resuming payments also needs `finances` (`403`). Stored in `platform_flags` under `pause_*` keys, never listed by `/v1/flags` or `/v1/public/config`. A paused action answers `409` with the message in `error`; it is read from the database each time, so it applies straight away |
| `/v1/users` | Ops Clerk JWT, **admin role** | Platform user search (ops Users page) |
| `/v1/users/[type]/[id]` (+ `restrictions`, `sign-out`, `notes`) | Ops Clerk JWT, **admin role**; a payout hold needs `payouts` instead | One advertiser or driver: see [Account controls](#account-controls) |
| `/v1/team`, `/v1/roles` | Ops Clerk JWT (admin) | Staff invites + custom RBAC |
| `GET/POST/PATCH /v1/support` | Ops Clerk JWT | Ops support console |
| `GET /v1/notifications` | Ops Clerk JWT + `announcements` | Sent-broadcast history for the ops Announcements page (deleted rows included). Takes `page`, `pageSize`, `sortDir`, and `search` (title or body, case-insensitive) |
| `POST /v1/notifications/broadcast` | Ops Clerk JWT **or** `RELEASE_BROADCAST_SECRET` | Push announcement (optional `image_url`: a library picture or one of our earlier uploads, `400` for any other address); personalizes `{{first_name}}` and `{{org_name}}` per recipient |
| `POST /v1/notifications/broadcast-image` | Ops Clerk JWT (`announcements`) | `{ url }`. Kept for phone apps from before the ops Media Manager: 5 MB, JPEG, PNG or WebP. Makes no entry there |
| `GET /v1/ops/media` | Ops Clerk JWT (`campaigns` or `announcements`) | The ops Media Manager's files. Same parameters as `/v1/customer/media` (`search` also looks in descriptions). Each has `used_in`, a list of `{ kind, label }`: show the label of a kind you don't know |
| `POST /v1/ops/media/uploads`, then `POST /v1/ops/media` | Ops Clerk JWT (`campaigns` or `announcements`) | A ticket to upload straight to Cloudinary, then `{ uploadId, resourceType, filename?, folderId? }` to save it. Checked by what Cloudinary stored: PNG, JPG, GIF or MP4 up to 50 MB |
| `PATCH/DELETE /v1/ops/media/[id]` | Ops Clerk JWT (`campaigns` or `announcements`) | Change `name`, `alt` or `folderId`, or delete for everyone. Messages and bookings keep their copies |
| `GET /v1/ops/media/[id]/file`, `PUT/DELETE …/star` | Ops Clerk JWT (`campaigns` or `announcements`) | The file itself; your own star |
| `POST /v1/ops/media/[id]/message-picture` | Ops Clerk JWT (`campaigns` or `announcements`) | `{ alt? }` → `{ url, alt, name }`, the public 1200×600 copy a message shows. Made once. `alt` is needed when the file has none; videos and GIFs are refused |
| `GET/POST /v1/ops/media/folders`, `PATCH/DELETE …/folders/[id]` | Ops Clerk JWT (`campaigns` or `announcements`) | Folders. Names are unique; deleting one keeps its files |
| `POST /v1/notifications/broadcast-orgs` | Ops Clerk JWT (`announcements`) | Message chosen advertiser organizations by `in_app`, `push` and `email`; `member_scope` is `owners_admins` or `everyone`; up to 500 orgs; stored with `audience = "orgs"` so it never reaches the public feed |
| `POST /v1/notifications/broadcast-orgs/preview` | Ops Clerk JWT (`announcements`) | `{ people, organizations }` an org message would reach; sends nothing. Optional `channels` leaves out people who turned those channels off |
| `GET /v1/notifications/broadcast-orgs/orgs` | Ops Clerk JWT (`announcements`) | Organizations for the picker: `?q=` name search or `?ids=1,2` |
| `GET/POST /v1/ops/announcement-templates` | Ops Clerk JWT (`announcements`) | List (`?includeArchived=1`) or create reusable outreach templates |
| `PATCH/DELETE /v1/ops/announcement-templates/[id]` | Ops Clerk JWT (`announcements`) | Edit, or archive (DELETE never removes the row) |
| `GET/POST /v1/ops/holidays` | Ops Clerk JWT (`announcements`) | `{ items, greetings_on, to_add }`: the holiday greetings of the coming 12 months (and the last three days), or add one that isn't on the list (`repeats_yearly` for every year). `to_add` names Muslim holidays that fall a second time in a year. `409` when nearly the same name is there within three days, or for a yearly one when another yearly one is that close on the calendar, even if skipped this year |
| `PATCH /v1/ops/holidays/[id]` | Ops Clerk JWT (`announcements`) | Change on/off, channels, audiences, wording and picture (`image_url`, same rule as a broadcast, `null` removes it); name, date and `repeats_yearly` only for a holiday the team added. `409` once it is sending, sent, failed, skipped or past, when it changed meanwhile, or when the new name, date or repeat matches another. `{ repeats_yearly }` alone is allowed at any time, unless `true` would repeat next to another yearly one of nearly that name (`409`); `false` also deletes later greetings nobody has changed |
| `POST /v1/ops/holidays/[id]/confirm` · `/skip` | Ops Clerk JWT (`announcements`) | Confirm `{ date }` (at most 3 days from the expected date; today starts sending at once, after the answer, or with the 08:00 run when it is earlier), or skip this year |
| `GET /v1/ops/holidays/[id]/preview` | Ops Clerk JWT (`announcements`) | `{ people, email_html, emails_held }` for the saved greeting; sends nothing. `emails_held` means `UNSUBSCRIBE_SECRET` is missing |
| `/v1/customer/announcements`, `/v1/customer/mobile-announcements` | Customer Clerk JWT | Advertiser announcement inboxes. `PATCH …/read` marks all read; `PATCH …/[id]` `{ read }` flips one. `GET /v1/customer/mobile-announcements` answers a plain array of up to 30, newest first; `?cursor=<id of the last one>` answers the next older ones (see below) |
| `GET/PATCH /v1/customer/notification-preferences`, `/v1/driver/notification-preferences` | Customer / driver Clerk JWT | Your own optional messages. `PATCH { type, channel: "push" \| "email", enabled }`; always-on messages have no switch (`400`). The inbox keeps every message |
| `GET /v1/public/unsubscribe/[token]` | The signed link; rate limited per link | `{ type, label, subscribed, inSettings }`. `inSettings` is false while the feature behind it is off, because settings has no switch for it then. Changes nothing, because email scanners open links. Browsers are sent to the page on the advertiser site |
| `POST /v1/public/unsubscribe/[token]` | The signed link; rate limited per link | Turns that email off. Takes the mail app's one-click form. Saves nothing once the account is deleted |
| `GET/POST /v1/customer/saved-views`, `PATCH/DELETE /v1/customer/saved-views/[id]` | Customer Clerk JWT | Your own saved filters for the Reports page (`?page=reports`) |
| `/v1/customer/notifications`, `/v1/customer/notifications/read`, `/v1/customer/notifications/[id]` | Customer Clerk JWT | Campaign lifecycle inbox (merged client-side with announcements). A holiday greeting has `image_url` and `image_alt`; `/v1/driver/notifications` too |
| `/v1/customer/campaigns` (+ `[id]`, `submit`, `creatives`, creative `file`, `creative-changes`, `duplicate`) | Customer Clerk JWT | Advertiser campaign CRUD, submit-for-review, creative upload/proxy, new artwork for an approved campaign, copies |
| `/v1/customer/media` (+ `uploads`, `[id]`, `[id]/file`, `[id]/star`, `folders`, `folders/[id]`) | Customer Clerk JWT + `media:read` / `media:write` | Org Media Manager — list, upload, rename, move, delete, star, folders, file proxy |
| `/v1/customer/org` (+ `members`, `roles`, `invitations`, `activity`, …) | Customer Clerk JWT | Advertiser org, team, roles, invites, activity. `activity` takes `q`, `kind` (`campaigns`, `reviews`, `files`, `team`), `range` or `from` + `to` (all time without them), `sort` (`newest`, `oldest`), `cursor` and `limit`. `q` matches only what the row shows, never the internal audit summary |
| `/v1/campaigns` (+ `[id]`, `review`, creative `file`, `creative-changes`) | Ops Clerk JWT + `campaigns` permission | Ops campaign list, detail, review decisions, creative proxy, review of new artwork. The list also filters by `market`, `period` (`7d`, `30d`, `this_month`) and `artworkChange` (`pending`, `approved`) |
| `/v1/advertiser-orgs` (+ `[id]`) | Ops Clerk JWT + `campaigns` permission | Ops advertiser org directory + detail (members, campaigns, activity) |
| `/v1/ops/bookings` (+ `customers`, `[id]`, `link`, `cancel`, `submit`, `payments`, `uploads`, `creatives`) | Ops Clerk JWT + `campaigns` permission (`payments`: `finances`) | Campaigns ops book for people without an account |
| `/v1/public/bookings/[token]` (+ `checkout`, `payments/[reference]`, `uploads`, `creatives`, `submit`, `account`) | The link's token; rate limited | The customer's booking page: pay, add artwork, send for review, ask for an account |
| `/v1/driver/profile`, `/v1/driver/documents`, `/v1/driver/notifications`, `/v1/driver/announcements`, `/v1/driver/mobile-announcements` | Driver Clerk JWT | Driver self-service. Both announcement inboxes take `PATCH …/read` for all and `PATCH …/[id]` `{ read }` for one. `GET /v1/driver/mobile-announcements` answers a plain array of up to 30, newest first; `?cursor=<id of the last one>` answers the next older ones: fewer than 30 means the end, and a cursor that is not one of the caller's announcements is ignored (first page). `GET /v1/driver/notifications` pages with `?cursor=&limit=` and answers `next_cursor`. Profile edits, document uploads and deletes, and the submit all re-check the status with the profile row locked, and answer `409` once the application is with a reviewer |
| `GET /v1/customer/privacy/export`, `DELETE /v1/customer/privacy/account` | Customer Clerk JWT, re-verified within 10 min (Clerk reverification `403` otherwise; export: per-section advertiser permission) | Personal data export PDF and self-serve account deletion; both email the account holder and write an audit event — see [DATA-PROTECTION.md](../shared/DATA-PROTECTION.md) |
| `GET /v1/driver/privacy/export`, `DELETE /v1/driver/privacy/account` | Driver Clerk JWT, re-verified within 10 min | Personal data export PDF and self-serve account deletion; both email the account holder and write an audit event |
| `GET /v1/customer/privacy/exports`, `GET /v1/driver/privacy/exports` | Customer / driver Clerk JWT (no re-verification: it lists, it doesn't hand over data) | The caller's own past data downloads, newest first, at most 50: `{ id, at, by, sections }` (`DataExportHistoryItem`), read from the `export` audit rows where both subject and actor are the caller |
| `/v1/driver/sos` (+ `[id]`, `messages`, `photos`, `location`) | Driver Clerk JWT | Driver SOS: file, track, reply, add photos, re-ping location |
| `/v1/safety-incidents` (+ `[id]`, `messages`, photo `file`) | Ops Clerk JWT + `safety` permission | Ops SOS queue, review decisions, photo proxy |
| `GET/POST /v1/push-receipts/check` | Ops JWT with the **admin role**, **or** `CRON_SECRET` | Expo receipt reconciliation |
| `GET/POST /v1/cron/finance-daily` | Ops JWT with the **admin role**, **or** `CRON_SECRET` | Nightly at 00:30 Nairobi (`30 21 * * *` UTC): verify payments still `initiated` after 1 h, write straight-line `screen_time` spend (`spend-c<id>-<day>`, idempotent), send "finished under budget" notices, verify transfers `processing` after 24 h, sync every payment with a Paystack refund, then every one with a dispute, in the last 30 days (`syncPaymentMoney`, the same as the webhooks, so a missed webhook or a refund made in the Paystack dashboard still lands), email ops a digest if anything needs attention, try again any failed payout email whose payout is under 24 h old (Resend forgets an idempotency key after that, so a later try could send it twice), then ask again about up to 100 payments closed as `failed` or `abandoned` in the last 3 days (the payer can go back and pay). That last step stops 240 s into the run |
| `GET/POST /v1/cron/privacy-retention` | Ops JWT with the **admin role**, **or** `CRON_SECRET` | Weekly (Sunday 01:00 UTC): delete documents on driver applications abandoned or rejected 12+ months ago, and photos/GPS/phone on safety incidents closed 36+ months ago, and clear unpaid ops bookings nobody claimed after 90 days. Report-only until `PRIVACY_RETENTION_ENFORCE=true` — see [DATA-PROTECTION.md](../shared/DATA-PROTECTION.md#retention-cron) |
| `GET/POST /v1/cron/booking-reminders` | Ops JWT with the **admin role**, **or** `CRON_SECRET` | Daily at 09:00 Nairobi (`0 6 * * *` UTC): one reminder before a hold ends, one notice when it has ended, and one when artwork is still missing close to the start. Also closes artwork changes whose campaign has ended |
| `GET/POST /v1/cron/lifecycle-daily` | Ops JWT with the **admin role**, **or** `CRON_SECRET` | Daily at 08:30 Nairobi (`30 5 * * *` UTC): campaign live, ending soon and finished messages, feedback requests, weekly summaries and win-back. Answers `{ off: true }` while the `lifecycle_messages` flag is off. Who gets what: [EMAIL.md](../shared/EMAIL.md#campaign-life-messages-and-reports) |
| `GET/POST /v1/cron/holiday-greetings` | Ops JWT with the **admin role**, **or** `CRON_SECRET` | At 08:00, 11:00, 14:00 and 17:00 Nairobi (`0 5`, `0 8`, `0 11` and `0 14 * * *` UTC, one entry each): today's holiday greetings, and reminders to confirm a date. Later runs send only what is left. Answers `{ off: true }` while the `holiday_greetings` flag is off, after closing what an earlier day left open. Safe to run again the same day; a missed day is never sent late |
| `GET/POST /v1/cron/reports-daily` | Ops JWT with the **admin role**, **or** `CRON_SECRET` | Daily at 09:30 Nairobi (`30 6 * * *` UTC): a report after each campaign and the monthly report, with PDFs. Answers `{ off: true }` while the `campaign_reports` flag is off |
| `POST /v1/payments/paystack/webhook` | `x-paystack-signature` (HMAC-SHA512 of the raw body, `PAYSTACK_SECRET_KEY`) | `charge.success` → `settlePayment` (payer receipt, plus an ops push and admin email "Payment received: KES … from {org}"); `refund.*` and `charge.dispute.*` → `syncPaymentMoney` (see [Refunds and chargebacks on one payment](#refunds-and-chargebacks-on-one-payment)). For refunds (the webhook payload has no refund id or merchant note, only `transaction_reference`): a known refund is matched by Paystack id or by the `adm-refund-<id>` in its merchant note and gets its status (a failure writes a reversing adjustment); an unknown one was made in the Paystack dashboard and is imported as a `Refund` plus a `cash_refund` debit, both referenced `ps-refund-<paystack id>`, so the advertiser can't spend credit that went back to them (a dashboard refund that already failed is skipped; a refund that changes after it finished only alerts ops). For disputes (chargebacks): when one opens, it writes an `adjustment` debit of the disputed amount (`ps-dispute-<payment ref>-<dispute id>`, never more than the payment minus its live refunds and other disputes, worked out again on every event and every night) so the advertiser can't spend or get refunded money the bank may claw back, and emails ops; a dispute `resolved` as `declined` (we won) writes the matching `-reversal` credit back, one accepted for less credits the difference, one opened again debits again (`-<n>`), and any other outcome keeps the debit; a payment that was never credited is skipped, and money the bank took back is never refunded a second time; a payment for an invoice ops sent (`billing_document_id`) never touches the wallet: settling, refunds and disputes write `billing_document_payments` rows on that invoice instead (see [Paying an invoice online](#paying-an-invoice-online)); `transfer.*` → payout status. Bad signature `401`; handler error `500` so Paystack retries. Every handler re-reads our rows and re-verifies; nothing in the payload is trusted beyond the reference |

### Driver SOS (safety incidents)

Drivers file under `/v1/driver/sos/*`; ops reviews under `/v1/safety-incidents/*` (requires the grantable `safety` permission). Every driver route resolves ownership through `loadOwnedIncident()`, which returns 404 for both "missing" and "not yours" so an id cannot be probed.

| Route | Method | Notes |
|---|---|---|
| `/v1/driver/sos` | `POST` | Files an incident. Signs in first, then rate limited **3 / 5 min per driver** (not per IP). Snapshots driver name + phone from `DriverProfile`. Severity is derived from `type`, never sent by the client. Fires ops push + admin email, both fire-and-forget. |
| `/v1/driver/sos` | `GET` | The caller's own incidents, newest first, capped at 50. |
| `/v1/driver/sos/[id]` | `GET` | Detail. Internal ops notes are stripped in `toDriverIncident()`, not in the route. |
| `/v1/driver/sos/[id]` | `PATCH` | **Cancel only** — the schema is a literal `"cancelled"`, so any other transition is a 400. 409 if already closed, or if ops changed it at the same moment. |
| `/v1/driver/sos/[id]/messages` | `POST` | Driver reply. `internal_note` is hardcoded `false` regardless of the body. |
| `/v1/driver/sos/[id]/photos` | `POST` | Multipart, one file per call. Max 4 per incident, 8MB, JPEG/PNG/WebP. Vercel itself refuses a body over 4.5 MB, so the web app shrinks bigger photos first (`shrinkImage` in `packages/ui`); any new upload through the API must do the same. |
| `/v1/driver/sos/[id]/location` | `POST` | Re-ping. **204 with no write** if the incident is terminal or older than 6h — checked before body parsing. Writes no audit event. |
| `/v1/safety-incidents` | `POST` | Logs an SOS for a driver who phoned: `{ client_request_id, type, driver_profile_id? \| driver_name? \| driver_phone?, reported_place?, description?, confirmed? }`. `201`, or `200` with the same report when a request is repeated. `404` unknown driver. `409 { open_incident_id }` when they already have an open report; send `confirmed: true` to log another. 20 per 5 minutes per person |
| `/v1/safety-incidents/drivers` | `GET` | `?q=` name or number, at least 2 characters → up to 10 `{ driver_profile_id, name, phone, open_incident_id }` |
| `/v1/safety-incidents` | `GET` | Paginated queue; filters `status`, `type`, `severity`. Drops `driver_clerk_user_id` from the response. |
| `/v1/safety-incidents/[id]` | `GET` | Detail **including** internal notes. |
| `/v1/safety-incidents/[id]` | `PATCH` | Status / severity / resolution. Stamps `acknowledged_at` on the first non-`new` status only. Resolving without a note is a 400; so are ops cancelling and going back to `new`. Changing the status of a cancelled or resolved report is a 409: it stays closed. |
| `/v1/safety-incidents/[id]/messages` | `POST` | Ops reply; the only side that may set `internal_note`. A reply to the driver also acknowledges the report. `400` when the caller has no account: only a team note can be saved. |
| `/v1/safety-incidents/[id]/photos/[photoId]/file` | `GET` | Streams bytes. Matched on both ids so a photo from another incident is a 404. |

Photo bytes are private Cloudinary assets (`type: "authenticated"`) served only through the `…/file` proxy — the `cloudinary_public_id` never leaves the API. Full design: `docs/shared/SAFETY-SOS.md`.

### Campaigns (advertiser + ops)

Advertisers own campaigns under `/v1/customer/campaigns/*`. Ops reviews under `/v1/campaigns/*` (requires the grantable `campaigns` permission). Creative bytes are private Cloudinary assets (`type: "authenticated"`) streamed only through the authenticated `…/file` proxy routes — never point an `<img>`/`<video>` at Cloudinary directly.

**`market` and `objective` can hold several values.** A campaign may run in more than one market and serve more than one purpose, stored in the same two text columns as `", "`-joined lists (`"CBD, Karen"`, `"awareness, promo"`) — the first entry is the primary one. No migration, so every reader of those columns keeps working. `objective` is validated entry by entry against `CAMPAIGN_OBJECTIVES`; `market` is free text up to 120 chars. Encode/decode only through `joinCampaignList` / `splitCampaignList` in `@workspace/ops-contracts`. Consequences: a per-market SQL filter (`market = 'CBD'`) won't match a multi-market campaign (the search box's `contains` does); plays bill at each market's own rate, while bikes bill at the **highest** zone tier (`zoneForMarket`); and `GET /v1/customer/reports/spend` counts a campaign's spend once, under its **primary** objective. If per-market querying is ever needed, move to `text[]` columns — those two helpers are the only code that knows the encoding.

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| `GET` / `POST` | `/v1/customer/campaigns` | Customer | List own campaigns / create draft |
| `GET` / `PATCH` / `DELETE` | `/v1/customer/campaigns/[id]` | Customer | Detail / edit while editable / delete draft. In a `PATCH`, a missing field is left alone and `null` clears it (`market`, `objective`, `budget_kes`, `starts_on`, `ends_on`) |
| `POST` | `/v1/customer/campaigns/[id]/submit` | Customer | Submit for review (fires email + inbox + push + ops alert). An unfunded campaign is funded from the available balance in the same transaction; if the balance is short it answers `402 { error: "Payment required", dueKes }` and the client calls `checkout`. A funded campaign (resubmit after changes) skips the balance check. What the campaign needs (fields and artwork) is checked again under the lock, for a submit and for a payment landing: a submit answers `409`, and a payment stays in the balance. `400` when the flight has already ended |
| `POST` | `/v1/customer/campaigns/[id]/checkout` | Customer (`campaigns:submit`) | Opens a Paystack hosted checkout for `max(0, budget not yet spent − available)` (min KES 3) and returns `{ authorizationUrl, reference, amountKes }`. `404` other org; `409` not editable or already funded; `400` incomplete (`missingFields`, `missingCreatives`) or the flight has already ended; `409 { dueKes: 0 }` when the balance covers it (call `submit`). An `initiated` payment for the same org, campaign and amount under 30 min old is reused. On a verified payment the server credits the balance, funds and submits the campaign |
| `GET` | `/v1/customer/slots` `?market=&from=&to=&campaignId=` | Customer (`campaigns:read`) | Free space: `{ cells: [{ market, day, daypart, freeUnits }], spent: { kes, days } }`. `spent` is what the campaign in `campaignId` has already been charged and for which days, so the wizard only books what is left. A unit is one 15-second slot played once; `null` means not limited. Counts only, never who holds the rest. `campaignId` leaves out that campaign's own hold. At most 366 days. Submit and checkout check again and answer `409` with `issues.slots: { reason, maxBudgetKes }` when the space has gone (`400` when the budget doesn't buy one play or the flight is too long) |
| `POST` | `/v1/customer/payments/top-up` | Customer (`billing:write`) | Body `{ amountKes }`, an integer 3–1,000,000 (3 is Paystack's KES minimum). Same response as `checkout`, with no campaign |
| `GET` | `/v1/customer/payments/[reference]` | Customer (`billing:read` or `campaigns:submit`) | `{ status, amountKes, campaignId, invoiceId, reference, channel, paidAt, invoiceNumber, campaignSubmitted }` (`campaignSubmitted` is `false` when the money arrived but the campaign still has to be submitted, because its space went or more is due, and `null` for a top-up; the four before it feed the printed receipt; `channel`, `paidAt` and `invoiceNumber` are `null` until settled); `status` is `pending` while `initiated`, else `success`, `failed`, `abandoned` or `amount_mismatch`. After 20 s pending it verifies with Paystack itself. Another org's reference is `404` |
| `POST` | `/v1/customer/payments/refund-request` | Customer (`billing:write`) | Body `{ amountKes, note? }`, at most the available balance. Opens a `billing` support case "Refund request: KES …" and alerts ops (live event, push and email); no money moves until ops refunds |
| `POST` | `/v1/ops/payments/refunds` | Ops (`finances`) | Body `{ orgId, amountKes, reason }`. Refunds unused credit to the org's newest successful Paystack payments first, never past any one payment's unrefunded amount. Writes a `Refund` row and a `cash_refund` ledger row per payment **before** calling Paystack, under the org lock. `409` when the amount exceeds available or the payments. Paystack `refund.failed` (or a definite 4xx at creation) writes a reversing `adjustment` (`adm-refund-<id>-reversal`); a network error marks the row `needs_attention`. Returns `{ refundIds, rejected, unconfirmed }`: how many parts Paystack refused or already failed, and how many it has not confirmed (check the ledger before sending those again) |
| `GET` | `/v1/ops/payments/balance` | Ops (`finances`) | `{ balanceKes }`, the live Paystack KES balance. `502` if Paystack is unreachable |
| `GET` `POST` | `/v1/ops/billing-documents` | Ops (`finances`) | List hand-written quotes and invoices (`?kind=&status=&orgId=`), or create a draft. The number (`QT/YYYY/NNNN`, `INV/YYYY/NNNN`) is assigned on create from a per-year counter and never changes. Totals are recomputed server-side. A campaign from another org is `400` |
| `GET` | `/v1/ops/billing-documents/options` | Ops (`finances`) | Orgs (billing email, KRA PIN, campaigns) and Admobi's default note, payment instructions and terms for the editor |
| `GET` `PATCH` | `/v1/ops/billing-documents/[id]` | Ops (`finances`) | One document with payments. `PATCH` edits a draft; anything sent is `409` |
| `POST` | `/v1/ops/billing-documents/[id]/status` | Ops (`finances`) | `{ action: send \| accept \| decline \| void }`. Send (draft only) freezes the customer details from the org, shows it to the advertiser, and emails the PDF to the customer address; the response adds `emailedTo` or `emailError` (a mail failure never undoes the send). Accept/decline are for sent quotes. Void works from any status except void (a saved draft can be retired). Invalid transitions are `409` |
| `POST` | `/v1/ops/billing-documents/[id]/convert` | Ops (`finances`) | Sent or accepted quote → new draft invoice (own `INV/` number, due in 14 days). Once per quote, then `409` |
| `POST` | `/v1/ops/billing-documents/[id]/payments` | Ops (`finances`) | `{ amountKes, method, reference, paidOn, note }`. Append-only; the row is locked for the check so two payments can't both overpay. Quotes, drafts, void invoices and overpayment are `409`. Never writes the wallet ledger |
| `POST` | `/v1/ops/billing-documents/preview` | Ops (`finances`) | `{ id?, document }` → inline PDF of unsaved editor state; writes nothing. With the `id` of a draft, its saved number shows; a sent or void document always renders its saved copy and the body is ignored |
| `GET` | `/v1/ops/billing-documents/[id]/pdf` | Ops (`finances`) | PDF download in any status |
| `GET` | `/v1/ops/paystack/[resource]` | Ops (`finances`) | Live Paystack data for the Finances → Paystack tab, never cached. `summary` → `{ balanceKes, waitingToSettleKes, volumeKes, transactionCount }` (waiting-to-settle is Paystack's all-time `pending_transfers`; volume and count follow `from`/`to`). `transactions`, `settlements`, `transfers`, `refunds`, `disputes` → `{ rows, page, pageCount, total }` using Paystack's own paging (`page`, `perPage` ≤ 100, `from`, `to`, `status`). Transactions also take an exact `reference` (via verify) or a payer `email` (via the Paystack customer); there is no free-text search. Rows are short DTOs (`@workspace/ops-contracts`): card authorization codes, signatures, IPs and customer records never leave the api. Each transaction carries `match`: `credited`, `not_credited` (Paystack took it, our `Payment` isn't `success`) or `not_ours`; refunds carry `recorded`; transfers carry our `payoutId`. Unknown resource `404`; Paystack unreachable `502` |
| `POST` | `/v1/ops/paystack/sync` | Ops (`finances`) | `{ reference: "adm-pay-…" }` runs `settlePayment` (verifies with Paystack, credits once, `unknown_reference` for a payment we don't have; never creates one) → `{ result }`. `{ refunds: true }` runs the nightly refund import for the last 30 days → `{ imported }`. Audited when it changes something |
| `POST` | `/v1/ops/paystack/export` | Ops (`finances`) | Optional `{ from, to, status }`. Returns `{ url }`, Paystack's hosted CSV of KES transactions |
| `GET` | `/v1/ops/payouts?month=YYYY-MM` | Ops (`finances`) | Approved drivers with payout details (method, masked destination) and the month's saved payout per driver, with an estimated transfer fee, and any payout hold |
| `POST` | `/v1/ops/payouts` | Ops (`finances`) | Body `{ periodMonth, items: [{ driverProfileId, amountKes }] }`. Saves `pending` payouts; a row already sent is skipped |
| `POST` | `/v1/ops/payouts/disburse` | Ops (`payouts`) | Body `{ payoutIds }`. A driver on hold is skipped ("On hold") and the payout stays as it was. Checks the Paystack balance covers amounts plus estimated fees (else `402 { error, balanceKes, requiredKes }`), creates missing transfer recipients, moves rows to `processing`, then sends `POST /transfer/bulk` in chunks of ≤100, ≥5 s apart, reference `adm-payout-<id>-<yyyymm>` |
| `POST` | `/v1/ops/payouts/[id]/retry` | Ops (`payouts`) | Resends a `failed` payout with the same reference, or a `reversed` one with a new one (`…-r<time>`), because Paystack never reuses the reference of a transfer that went out |
| `GET` | `/v1/ops/finance/overview`, `/ledger`, `/payouts` `?range=` | Ops (`finances`) | The Finances tabs, the same functions the ops web reads (`@workspace/ops-queries`). `range` is `7d`, `30d`, `90d` or `all`; absent means `30d`, anything else `400`. Payouts here is the by-status summary for the range; the month's run is `GET /v1/ops/payouts?month=` |
| `GET` | `/v1/ops/finance/wallets`, `/attention`, `/record-options`, `/tool-costs` | Ops (`finances`) | Per-org balances (`availableKes` is the same figure the advertiser can spend: unspent budgets and finished flight days not charged yet are taken off); payments and payouts needing a person; orgs and campaigns for the Record and Refund forms; monthly KES tool run-rate |
| `GET` / `POST` | `/v1/ops/payments/unseen` | Ops (`finances`) | `GET` → `{ count }` of settled payments nobody has looked at yet (the Finances badge); `POST` stamps them all seen and returns `{ marked }` |
| `GET` | `/v1/ops/dashboards/campaigns` (`?tab=pipeline\|delivery\|inventory`), `/fleet`, `/advertisers`, `/support` `?range=` | Ops (`campaigns`, `drivers`, `campaigns`, `support`) | The four ops dashboards, from the same functions the ops web reads (`@workspace/ops-queries`). `range` is `7d`, `30d`, `90d` or `all` (absent means `30d`, else `400`); an unknown `tab` is `400`. **Money is absent without `finances`** (admins count as holding it): campaigns `bookedKes` and `budgetByFormat` are `null`, fleet drops `money`, advertisers drops the spend figures. Support's `safety` is `null` without the `safety` permission |
| `GET` | `/v1/ops/action-queue` `?range=` | Ops (any) | The attention queue behind the header bell: `{ items: [{ title, meta, action, tone, count, href }] }`, the same rows the ops Overview shows (`queryActionQueue` in `@workspace/ops-queries`). Each row appears only when the caller holds the permission for the dashboard it links to (campaigns, drivers, support, support + safety, finances) and its count is above zero. `href` is an ops-console path. A dashboard query that fails drops its row, not the list. `range` as above |
| `GET` / `POST` | `/v1/ops/integrations` | Ops admin | The integrations ledger (every tool and subscription the company pays for). `GET` → `{ items, totals }` where `totals` is the ops console's own `totals()` (`monthlyUsd`, `monthlyKes`, `annualUsd`, `byCategory`, …) over the same rows. `POST` creates one from `{ name, category, currency, billing_cycle, status, cost?, purpose?, url?, plan?, owner?, notes? }` (`integrationInputSchema` in `@workspace/ops-contracts/integration-costs`, the same rules the console's form uses) → `201` with the row. Writes an audit event (`integration`) |
| `POST` | `/v1/ops/integrations/seed` | Ops admin | Loads the starter list (`SEED_INTEGRATIONS`) into an empty ledger → `201 { count }`; `409` when anything is there. Writes an audit event |
| `PATCH` / `DELETE` | `/v1/ops/integrations/[id]` | Ops admin | `PATCH` replaces the record (send every field) → the row; `DELETE` removes it → `{ ok: true }`. `404` for an unknown id, `400` for a bad id or body. Both write an audit event |
| `POST` | `/v1/payments/paystack/transfer-approval` | Paystack | Answers `200` only for a `processing` payout with that reference and exact amount, else `400` and an emailed ops alert. Accepts a single transfer object, an array, or `{ transfers: [...] }` (bulk batch); a batch is approved only if every item matches. The alert is sent at most 5 times an hour. Indexed lookups, no Paystack call |
| `PATCH` | `/v1/driver/payout-details` | Driver (approved, identity confirmed in the last 10 minutes) | Changes where payouts go. Body is a whole destination: `{ payout_method: "mpesa", payout_mpesa_msisdn }` or `{ payout_method: "bank", payout_bank_code, payout_bank_account }`; other fields are `400`. The bank's name comes from its code. Clears the Paystack recipient, notifies and emails the driver, and writes a `payout_change` audit event, which `GET /v1/ops/payouts` and `/v1/ops/finance/payouts` return as `detailsChangedAt` for 30 days. Not approved: `409`. Bank list unavailable: `502`. 5 tries per 10 minutes |
| `GET` | `/v1/driver/payout-banks` | Driver | Kenyan banks from Paystack `{ name, code }`, cached 24 h, for the payout-details picker |
| `POST` | `/v1/customer/campaigns/[id]/creatives` | Customer | Add creative. **JSON** `{ uploadId, resourceType, filename?, slot? }` adds a new file uploaded with a ticket from `POST /v1/customer/media/uploads` (checked the same way as a library registration; a file that doesn't fit the panel is deleted from storage) and also files it in the Media Library; **JSON** `{ mediaAssetId, slot? }` attaches a file already in the library; **multipart** `file` (**PNG/JPG/GIF/MP4 only**, ≤4.5 MB in practice because of Vercel's body limit) is kept for older app builds. Either way the file must fit the campaign's panel — `400` with `issues.specs` otherwise; `400` if a video is longer than the campaign's ad length (bike artwork may be any length; submit and checkout check it again); `409` if that file is already attached |
| `DELETE` | `/v1/customer/campaigns/[id]/creatives/[creativeId]` | Customer | Detach the creative while editable. The file stays in the Media Library |
| `GET` | `/v1/customer/campaigns/[id]/creatives/[creativeId]/file` | Customer | Stream creative bytes (owner only) |
| `POST` | `/v1/customer/campaigns/[id]/creative-changes` | Customer `creatives:write` | New artwork for an `approved` campaign that hasn't ended: `{ creativeId, mediaAssetId }` or `{ creativeId, uploadId, resourceType, filename? }`. Returns `201` and the change, `pending`. The current artwork stays on the campaign until ops marks the change as loaded. `400` if it doesn't fit the old file's panel or is too long; `403` while the organization is suspended; `409` if the `artwork_changes` feature switch is off, a change is already open, the file is already on the campaign, or a panel would be left without artwork |
| `DELETE` | `/v1/customer/campaigns/[id]/creative-changes/[changeId]` | Customer `creatives:write` | Cancel a `pending` or `approved` change. `409` once it is loaded or closed. Works with the switch off |
| `POST` | `/v1/customer/campaigns/[id]/duplicate` | Customer `campaigns:write` | `{ mode: "duplicate" \| "extend" \| "add_budget" }` copies the brief and artwork into a new draft: `{ campaign, existing, warnings }`. `201` for a new draft, `200` for the linked draft of the same kind that is already open. Extend and add budget need an approved campaign that hasn't ended (`409`). `409` too if the `campaign_copies` switch is off |
| `GET` | `/v1/customer/campaigns/statement` | Customer | Budget statement PDF — every own campaign, its budget, an active subtotal and an all-campaigns total |
| `GET` | `/v1/customer/campaigns/[id]/proof-of-play` | Customer | Proof-of-play PDF — day-by-day delivery schedule; `409` unless the campaign is `approved` **and** dated. When the campaign has delivery stats it adds a Plays column and plays by market (logged, modelled or calibrated rows) and an Est. impressions column (modelled or calibrated rows only, as a likely figure with a low to high range). With no stats the output is the schedule only, and the footnote says no play volume is claimed |

Both PDFs render through Takumi (`lib/pdf/render-pdf.tsx`) into the shared
`CampaignStatementPdf` template, and return `application/pdf` with a
`Content-Disposition: attachment`. Unlike `/v1/ops/documents/export`, which
takes its rows in the request body, these query the caller's own campaigns
server-side — an advertiser must not be able to put arbitrary rows on Admobi
letterhead. Row building lives in `lib/campaigns/campaign-statement.ts`.

`POST /v1/ops/documents/export` (ops) renders the list-page **Export as PDF**
from `{ entity, title, headers, rows }` (max 20 headers, 500 rows), or a styled
workbook with `format: "xlsx"`, which the ops phone app uses. It
authorises on `entity`, which is the page's ops permission (e.g. `drivers`,
`campaigns`), or `"admin"` for the admin-only pages (Users, Admins, Team,
Roles, Integrations), which requires an ops admin.

### Finance (advertiser)

Read-only money views for the caller's org, behind `billing:read`. They read the wallet ledger (`wallet_transactions`, append-only; the balance is derived, never stored) and `invoices`. Every query filters on the caller's org. A ledger row that points at another org's campaign still counts for this org, but the campaign name is never returned. Days are Africa/Nairobi calendar days.

Range parameters, shared with the report routes: `range` (`7d` | `30d` | `90d` | `all`, default `30d`) or `from` + `to` (`YYYY-MM-DD`, at most 366 days). A bad range answers `400`. Deltas compare with the same-length period before; `all` has no comparison, so its delta is `null`.

| Method | Path | Notes |
|--------|------|-------|
| `GET` | `/v1/customer/finance/summary` | Balance (all-time), committed, available, spend and top-ups with deltas, spend by category and campaign, daily `spendTrend` ("all" starts at the first spend), money in/out by month, funding status, upcoming charges |
| `GET` | `/v1/customer/finance/transactions` | Ledger, 25 per page. Filters `kind`, `q`, range; `sort` = `date_desc` (default), `date_asc`, `amount_desc`, `amount_asc`; `page`. `format=csv` returns every filtered row, not one page |
| `GET` | `/v1/customer/finance/invoices` | Invoices, newest first |
| `GET` | `/v1/customer/finance/invoices/[id]/pdf` | One invoice as a PDF; another org's id is `404` |
| `GET` | `/v1/customer/finance/documents` | Quotes and invoices ops has sent to the org (never drafts), with `paymentState` (`unpaid`, `part_paid`, `paid`, `overdue`; null for quotes), `balanceKes`, and `converted` (ops already made an invoice from the quote, so it can't be answered) |
| `POST` | `/v1/customer/finance/documents/[id]/checkout` | `billing:write`. Opens Paystack for all that is still owed on an invoice; no body. Returns `{ authorizationUrl, reference, amountKes }`. `400` no email on the account; `404` another org's document, a draft, or one with no org; `409` a quote, void, already paid, under KES 3, an earlier payment still going through or being checked, a page already opening, payments paused, or the `invoice_payments` flag is off; `502`/`503` Paystack |
| `POST` | `/v1/customer/finance/documents/[id]/decision` | `billing:write`. `{ decision: "accepted" }` or `{ decision: "declined", reason? }` on a sent quote, until its expiry date in Nairobi. Returns the document. `404` as above; `409` expired, already answered, already made into an invoice, or not a quote. Audited, and ops is alerted; ops still converts the quote |
| `GET` | `/v1/customer/finance/documents/[id]/pdf` | One of those as a PDF. Another org's document, a draft, or one with no org is `404` |
| `GET` | `/v1/customer/finance/statements` | One row per month with ledger rows, oldest first. Each closing equals the next opening; the last closing equals the balance |
| `GET` | `/v1/customer/finance/statements/[month]/pdf` | One month (`YYYY-MM`) as a PDF; a month with no rows is `404` |

#### Refunds and chargebacks on one payment

Paystack pays a lost chargeback out as a refund, so the same money shows up twice. `syncPaymentMoney` (`lib/payments/refunds.ts`) therefore always reads both lists for that payment, outside any transaction: `GET /refund?transaction=<id>`, then `GET /dispute?transaction=<id>`, plus by id any dispute the list leaves out. It applies the refunds that failed, then the disputes, then the other refunds, and then reads Paystack again, until a fresh answer changes nothing. So a run that started with an older answer can't leave it behind. After 8 passes without settling it stops, logs an error and alerts ops ("keeps changing"). Both webhooks, the nightly run, **Match refunds** and a refund of ours that fails go through it, so the order events arrive in doesn't matter. What belongs to what is decided under the organization's lock (`matchPayouts`). If Paystack can't be read it throws, and the webhook answers `500` so Paystack sends it again.

- **Which refund is a payout:** every one whose `dispute` names it, added up. Otherwise, one of exactly the lost amount that wasn't made before the dispute (`created_at`; without dates, one we first saw together with that dispute). A payout is off once, and sends no alert.
- **Can't tell yet:** a refund that could be the payout of a dispute that is open, lost without an amount, or archived without a result **is taken off at once**, up to what the payment has left. Money left free could be spent or refunded, and that can't be undone. Ops gets one "Check this refund" alert and the customer hears nothing. If it proves to be the payout, the same amount goes back by itself. We can't see what ops gave back by hand, so whenever such an amount goes back by itself, also because the refund failed, ops hears it once, with the request to undo a correction by hand. If it was a refund of its own, the customer is told then. The same goes when a refund of the same amount failed, as either could have been the payout.
- **A refund larger than an undecided dispute** may still be its payout, as the result can name more than the dispute opened with. It is recorded like any other, but the customer isn't told until the dispute is decided.
- **A payout that fails** is still owed. Its amount goes to the dispute in the same transaction that fails the refund, so it is never free in between. Ops gets one "its payout failed" alert per dispute. When we had seen that refund pay the dispute out, or it names the dispute, the next refund of that amount is the new payout: it isn't taken off again and the customer isn't told. Nothing tells it apart from a refund of the customer's own, and the alert says so. When it was only a part of the payout, this counts only for a refund that names the dispute. One of that amount that names nothing and was made after the part that failed is taken off as "can't tell yet", until the refunds that name the dispute come to the amount lost. The same goes while the dispute is still open or open again, and for one refund of all that is missing when several parts failed. Another dispute's payout is never a new part. It goes back by itself only if it fails, Paystack links it to a dispute, or it proves to be another dispute's payout. The alert says what to do otherwise, and when not to give money back by hand yet. Other combinations, such as a failed whole sent again in parts, count as the customer's own, and the customer is told. Without dates such a refund counts as the customer's own. If all parts fail, one refund of the whole amount is the payout, unless a part may have gone out again too: then both are "can't tell yet", until that part fails or proves to be another dispute's payout. The whole is then the payout, and what it took goes back by itself. If Paystack named no amount for the dispute, the next refund may come off as well, even if it is the new payout, or may be taken as the payout and not come off although it was for another reason. The alert says that instead, and what to put right by hand.
- **Any other refund** is recorded up to what the payment has left. The part left out is alerted, and recorded once there is room.
- **No amount named:** a dispute keeps the most it ever took, or the whole payment if it opened without an amount. A refund of what it took is its payout, unless another refund could be it too: then all of them stay off as "can't tell yet". If it is lost with less than what is left of the payment, ops gets one "Check this chargeback" alert.
- **Archived without a result:** Paystack no longer says how it ended, so the last result we heard counts. If a refund names the dispute and we never heard we lost it, we did lose it, for what those refunds come to. Otherwise what the dispute holds stays as it is, and a refund of that amount is its payout. Ops gets one "Check this chargeback" alert while an archived dispute holds money, because a win we missed would otherwise keep it held for good. If it holds less than a refund that failed and may have been its payout, ops gets one alert too: we can't know if that money is owed.
- `audit_events` (`entity_type` `refund`) remembers what was alerted, which disputes an undated refund was first seen with, which refund paid a dispute out, which refunds the customer hasn't been told about, and what Paystack last said about each dispute (`<dispute reference>-result`). A run whose answer from Paystack was asked for before another run wrote a newer result does nothing for that dispute and reads again.
- **Refunds of ours that never got a Paystack id** go back to the balance the next night if every refund Paystack has on that payment is accounted for. A chargeback's payout counts as accounted for. Until then ops gets one "was never confirmed" alert.

Before going live, check in the Paystack sandbox that every lost chargeback's payout is listed as a refund. The code relies on it.

#### Paying an invoice online

- The amount is always everything still owed, never rounded up, and never more than the invoice. Before opening a page the API asks Paystack about the invoice's last 10 unpaid pages, closed ones too, so a payment we haven't heard about yet isn't charged twice. A charge still going through, or one in another currency, answers `409`.
- The payment row is saved under the invoice's lock and Paystack is called after it commits. While a page is opening, a second click gets `409`; a row whose page never opened stops blocking after two minutes. Opening a page gives up after 30 seconds, so a late one is never handed out.
- If Paystack received another amount in KES, that amount is recorded on the invoice and the payment, and ops is alerted. Top-ups and campaign payments still become `amount_mismatch`.
- A payment that Paystack reports as `reversed` before we recorded it (any kind) is closed as `failed`, changes no balance, and ops is alerted.
- `Payment.billing_document_id` sends settling (webhook, status poll and nightly check), refunds and disputes to the invoice. The money never becomes balance, never funds a campaign (the invoice may name one) and gets no `INV-` receipt number.
- Money that arrived is always recorded in full, even if the invoice was voided or paid meanwhile. Documents carry `overpaidKes`, and ops gets a "Check this payment" alert.
- The wallet refund route skips these payments. Ops refunds them in the Paystack dashboard, and the import takes the refund off the invoice.
- `GET /v1/customer/payments/[reference]` returns `billingDocumentId` and `documentNumber` for them; `invoiceId` and `invoiceNumber` stay null. It needs `billing:read`: with only `campaigns:submit` an invoice payment is `404`.
- The `invoice_payments` flag stops new checkouts only.

Funding is `untracked` until the org's first ledger row, so an org with real budgets and no wallet history never sees a "short of funds" alert. `committed` is the unspent part of each campaign that holds funds (`holdsFunds` in `lib/payments/funding.ts`: `funded_at` set, status `submitted`, `approved` or `changes_requested`, and the flight's last Nairobi day not yet past), floored at 0 per campaign. Unfunded campaigns commit nothing. Both PDFs go through the shared `CampaignStatementPdf` template and carry a "not a tax invoice" footnote; text is passed through `lib/pdf/latin1.ts` because the PDF font covers Latin-1 only.

### Reports (advertiser)

Delivery reports for the caller's org, behind `reports:read`. They read the delivery aggregates in `campaign_daily_stats` (one row per campaign, day, market, daypart and format), `campaign_creative_daily_stats` and `campaign_reach_stats`. Range parameters are the same as Finance.

| Method | Path | Notes |
|--------|------|-------|
| `GET` | `/v1/customer/reports/overview` | Impressions (with range and trend), plays, delivery rate, pacing, what's working, campaign health ledger |
| `GET` | `/v1/customer/reports/delivery` | Scheduled / delivered / missed / over-delivered, vehicle hours, distance, active vehicles, creative rotation, daily log. `export=csv` downloads the daily log |
| `GET` | `/v1/customer/reports/audience` | Market × daypart and weekday × daypart heatmaps, market ranking with change, daypart share, reach and frequency for one campaign |
| `GET` | `/v1/customer/reports/spend` | Needs `billing:read` as well, otherwise `403`. Spend, cost per 1,000, budget used and unspent, spend by campaign / objective / format, budget burn against flight elapsed |
| `GET` | `/v1/customer/reports/campaigns` | One row per campaign with health. `export=csv` downloads the table |
| `GET` | `/v1/customer/reports/campaigns/[id]` | The full report for one campaign; another org's id is `404`. `linked` lists the campaigns it is linked to (extensions and added budget), and `linkedTotals` adds up plays booked and spend over the group. Reach is never added up |
| `GET` | `/v1/customer/reports/campaigns/[id]/pdf` | The same report as a PDF. Money lines are left out without `billing:read` |
| `GET`, `POST` | `/v1/customer/reports/campaigns/[id]/share-links` | List (`reports:read`) or make (`campaigns:write`) a read-only link to the report. It works for 30 days. The address is in the `POST` answer only; we store its hash. `409` if the campaign isn't approved, has no dates, or the `campaign_reports` flag is off |
| `DELETE` | `/v1/customer/reports/campaigns/[id]/share-links/[linkId]` | Cancel a link (`campaigns:write`) |
| `GET`, `PUT` | `/v1/customer/org/report-settings` | Who gets the monthly and campaign reports (`org:manage`). `{ monthly, campaign }` are Clerk user ids of active members, otherwise `400`. Empty means nobody; until the first save, the owner and admins get both. Send back the `savedAt` you read: `409` if someone has saved since |
| `GET` | `/v1/public/campaign-reports/[token]`, `/v1/public/campaign-reports/[token]/pdf` | Public. What a share link shows: that one campaign, without money, people or linked campaigns. Unknown, expired, cancelled, no longer approved, a deleted or suspended organization and the flag off are all `404`. 60 requests a minute per address, and 10 PDFs a minute per link |
| `GET`, `POST` | `/v1/public/campaign-feedback/[token]` | Public. Read or answer a feedback request with `{ score: 1–5, comment? }`. `GET` records nothing. `404` unknown or expired, `409` already answered, `429`. A score of 1 or 2 alerts ops |

Filters: `campaign` (an id), `market`, `format` (`taxi_top` / `delivery_bike`), `daypart`. An unknown value is `400`; another org's campaign is `404`. CSV uses `export=csv` rather than `format=csv`, because `format` is a filter here.

How the numbers are built:

- **Measurement level** is the lowest `source` among the rows in view (`schedule` < `logged` < `modelled` < `calibrated`; shown as booked / logged / modelled / calibrated). With no rows it is `booked`. Read it as the honest ceiling on every figure on the page.
- **Impressions** are `low / likely / high`. A row with no estimate is `null`, and a total of rows that are all `null` is `null`, never 0.
- **Reach** is campaign-to-date and not additive. It is the latest row up to the end of the range, and only returned when one campaign is selected (otherwise `null`). Frequency is impressions ÷ reach for that campaign.
- **Delivery rate** is (delivered − over-delivered) ÷ scheduled, so extra plays can't hide missed ones.
- **Active vehicles** takes the busiest daypart per campaign per day, then sums across campaigns. It can overcount a vehicle that runs two campaigns, until telemetry gives vehicle-level data.
- **Spend and cost per 1,000** come from the wallet ledger, never the stats tables. Cost per 1,000 leaves `tax` rows out. With a `market`, `daypart` or `format` filter they are `null`, because spend is held per campaign and can't be split that finely.
- **Money gating:** without `billing:read`, every money field is `null` (budgets, spend, cost per 1,000, unspent budget), including inside campaign rows and CSV.
- The `all` range starts at the first day with data. Creative rotation ignores market / daypart / format filters, since creative rows don't carry them.

### Media Manager (advertiser)

The Media Library's product name. Files are owned by the advertiser org, not by a campaign: one file can be attached to many campaigns. Every route checks the file's org and answers `404` (never `403`) for another org's file. Bytes are private Cloudinary assets streamed only through the `…/file` proxy.

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| `GET` | `/v1/customer/media` | Customer `media:read` | Paginated (`page`, `pageSize` default 24). `search` matches the name; `type=image\|video`; `usage=used\|unused`; `sort=name\|size` (default newest first); `folder=<id>`; `starred=true` (the caller's own stars). Each item lists the `campaigns` using it, `created_by_name`, `folder_id` and `starred` |
| `POST` | `/v1/customer/media/uploads` | Customer `media:write` or `creatives:write` | Signs a direct upload to Cloudinary — `{ contentType, sizeBytes? }`, `400` for anything but PNG/JPG/GIF/MP4, an empty file or one over 50 MB. Returns `201 { uploadId, resourceType, uploadUrl, fields }`: the client POSTs `fields` plus `file` straight to `uploadUrl`, then registers `uploadId` below. Files never pass through the API because Vercel refuses a function request body over **4.5 MB** with a `413` that carries no CORS headers, which the browser shows as a CORS error. The signature fixes the public id (`media/{orgId}/{uploadId}`), the `authenticated` type and the formats, and forbids overwriting; it lasts an hour. Nothing is saved until registration |
| `POST` | `/v1/customer/media` | Customer `media:write` | **JSON** `{ uploadId, resourceType, filename?, folderId? }` registers a direct upload. The size, type, dimensions and duration saved are what Cloudinary reports, not what the client sent; a stored file that breaks the rules is deleted (`400`), an upload that never arrived or belongs to another org is `400`, and registering the same one twice is `409`. **Multipart** `file` (≤4.5 MB in practice) still works for older app builds. Either way: optional `folderId` (`404` before anything is saved if it isn't this org's), no panel-shape check (fit is judged when the file is attached), `502` if storage fails |
| `PATCH` | `/v1/customer/media/[id]` | Customer `media:write` | Rename and/or move — `{ name?, folderId? }`. `name` is 1–120 characters; `folderId: null` takes the file out of its folder |
| `DELETE` | `/v1/customer/media/[id]` | Customer `media:write` | `409` naming the campaigns (`issues.campaigns`) while any campaign, or an open artwork change, uses the file |
| `GET` | `/v1/customer/media/[id]/file` | Customer `media:read` | Stream the file's bytes |
| `PUT` / `DELETE` | `/v1/customer/media/[id]/star` | Customer `media:read` | Star or unstar for the caller only. Repeating either is harmless |
| `GET` / `POST` | `/v1/customer/media/folders` | Customer `media:read` / `media:write` | List folders with `file_count`, `size_bytes`, `updated_at` / create one — `{ name }`, 1–60 characters, `409` if taken |
| `PATCH` / `DELETE` | `/v1/customer/media/folders/[id]` | Customer `media:write` | Rename (`409` if taken) / delete. Deleting keeps the files, out of any folder |

### Live updates (SSE)

`GET /v1/customer/live`, `GET /v1/driver/live` and `GET /v1/ops/live` hold a Server-Sent Events stream (`text/event-stream`). The client reads it with `fetch` plus a bearer token (EventSource can't send headers), via `useLiveEvents` in `@workspace/ui/lib/live-events`.

- **Channels** (Upstash Redis pub/sub, `lib/realtime.ts`): advertisers subscribe to `user:<clerkUserId>` and `org:<orgId>`; drivers to `user:<clerkUserId>`; ops subscribe to `ops`.
- **Event shape** (`LiveEvent` in `@workspace/ops-contracts`): `{ topic, id?, type?, actor? }`. Topic and ids only: never names, amounts or text. Clients re-fetch through the normal permission-checked endpoints.
- **Publishers** (`publishLive`, fire-and-forget, never throws):
  - Every customer notification insert (the three helpers in `lib/advertiser/advertiser-notify.ts` and `lib/payments/money-notify.ts`) publishes `notification` to each recipient's user channel.
  - `notifyPaymentReceived` publishes `payment` to the org and to ops, without an `id`. A payment on an invoice (`notifyDocumentPaid`) publishes `payment` with the invoice's `id`, and `billing-document`; the ops toast then opens that invoice.
  - Sending a billing document, or recording a payment on one, writes a `billing_document_sent` / `billing_document_payment` inbox row for billing readers and publishes `billing-document` to the org.
  - Campaign submit publishes `review-queue`; public support create publishes `support` (`type: "reply"` for a customer's reply); driver SOS publishes `sos` (alongside the emails, after the response), with no `type` for a new report (the emergency toast) and `reply`, `photo`, `cancelled` or `updated` for news on one already open; driver profile submit publishes `application`. All of these go to `ops`.
  - A campaign review decision (single or bulk) publishes `campaign` to ops, so other ops screens follow it. No toast.
  - An advertiser withdrawal publishes `campaign` with `type: "withdrawn"` to ops (toasts). Edits publish nothing: a campaign under review is frozen, and resubmitting publishes `review-queue`.
  - A driver application review publishes `application` with `type: "reviewed"` to ops (no toast).
  - Every driver notification write (application submit and review, SOS acknowledged or resolved, payouts) publishes `notification` to the driver (`publishDriverNotice`).
  - Public forms (campaign lead, fleet partner, driver signup, waitlist, media kit) publish `submission` to ops, with `type` naming the form.
- **Stream lifecycle:** `: connected` first, `: ping` every 25 s, closed by the server at 280 s (`maxDuration = 300`). The client policy is `nextLiveStep` in `@workspace/ops-contracts`:
  - After the planned close, it reconnects at once with a fresh token and **no refetch**.
  - After an early end or an error, it backs off (1, 2, 5, 10, then 30 s) and refetches on the next good connect.
  - It stops on 204 or 403, or after three 401s.
- **Auth without Postgres on reconnect:**
  - Ops: `getOpsLiveAccess` checks Clerk identity, email and ops-org role only, with no permission rows.
  - Advertisers: the token is verified every time, and the org id is cached in Upstash (`live:org:<userId>`, 15 min) after the first full access check. A removed member can keep an ids-only stream for up to 15 minutes; every data read still goes through the permission-checked endpoints.
- **Bursts:** at most 3 toasts per 10 s; the rest fold into one "N more updates" toast. Every event carries a publisher `nonce`, so only one open tab plays the sound.
- **Ops server cache:** ops dashboards and sidebar counts are cached for five minutes. On an event, `OpsLiveUpdates` first expires the `ops-live` tag (a server action) and then re-renders. A new cached ops query that an event can change needs that tag.
- Without `UPSTASH_REDIS_REST_URL` / `_TOKEN` both routes return **204** and the client stays idle.
- **No Postgres on this path:** a held DB connection or a short poll would keep the Neon compute awake.

### Command palette search

`GET /v1/ops/search?q=`, `GET /v1/customer/search?q=`, `GET /v1/driver/search?q=` each return `SearchResponseDto` (`@workspace/ops-contracts`):

```ts
{ query: string; groups: { key: string; label: string; hits: { id; title; subtitle?; href; badge? }[] }[] }
```

- One parser (`parseSearchQuery`) reads ids (`#42`), billing document numbers (canonicalised to `INV/2026/0001`), payout references (`adm-payout-…`) and single-token references, so all three endpoints read a query the same way.
- Groups are gated: ops by the section permission of each list screen (admins see all); customer by org permission and always pinned to the caller's org; driver by the caller's Clerk user id. Hidden groups are left out, not returned empty, and never 403.
- At most 5 hits per group, exact-id hits first, query capped at 100 characters. A query shorter than 2 characters that isn't an id returns `groups: []`.
- `contains` input is escaped (`escapeLike`): Prisma passes `%` and `_` straight into `ILIKE`.
- Rate-limited at 60 requests a minute per user (`search` bucket; fails open without Upstash).

### Download filenames

Every generated download — these two PDFs plus the ops CSV/PDF/XLSX exports —
is named with `exportFileName()` from `@workspace/ops-contracts`:

```
exportFileName("proof of play", campaign.name, "pdf")
  -> proof-of-play-nairobi-launch-2026-09-06.pdf
exportFileName("Drivers", null, "csv")
  -> drivers-2026-09-06.csv
```

Two things it buys. The **date is always appended**, so re-exporting the same
campaign stops collapsing into "(1)", "(2)" in the Downloads folder — which
matters most for proof-of-play, where the files are evidence of delivery. And
the slug is restricted to `[a-z0-9-]`, which is what makes it safe to
interpolate a **user-supplied campaign name** into a `Content-Disposition`
header: quotes, semicolons, newlines and path separators cannot survive, so a
name cannot break out of the quoted filename.

The filename is set in two places per download and they must agree: the route's
`Content-Disposition`, and the client's `a.download` / `File` name (which wins
where present). See `apps/customer-web/lib/use-campaigns.ts` and
`apps/ops/components/entity/entity-page.tsx`.

Proof of play reports the **booked schedule**, not measured plays: no play
telemetry reaches the platform yet, so the document claims no play volume and
says so in its footnote. Every string written into a PDF stays inside Latin-1
— the bundled font has no glyph for `→` and Takumi throws on an uncovered
codepoint rather than substituting one.
| `GET` | `/v1/campaigns` | Ops `campaigns` | Paginated review queue, newest first. `?sort=oldest` puts the longest wait (`submitted_at`) first. Rows carry `funded_at` and `org_suspended` |
| `GET` | `/v1/campaigns/[id]` | Ops `campaigns` | Detail, creatives, artwork changes and linked campaigns. Only ops routes fill in `same_artwork_as` (an approved campaign of the same organization with exactly this artwork, while this one waits for review), `org_suspended` and `feedback` |
| `PATCH` | `/v1/campaigns/[id]/review` | Ops `campaigns` | `{ decision: "approved" | "rejected" | "changes_requested", reason? }`. Reason required except approved; reason is **advertiser-visible**. Approving is `409` while the organization is suspended, or once the last day has passed (reject it to release the money) |
| `POST` | `/v1/campaigns/[id]/slots` | Ops `campaigns` | Books space for an approved campaign that has none, for the days it has left, even over a full area. Free space is used first. Returns `{ plays }`; `409` unless approved, or if it already has its plays booked |
| `GET` | `/v1/ops/campaign-calendar` `?from=&to=` | Ops `campaigns` | At most 42 days. Non-draft campaigns touching the range in `campaigns`; in `unbooked`, every approved taxi-top campaign still to finish with no space booked, whatever the range, and slots sold and for sale per area, day and time of day with who holds them |
| `GET` / `PUT` | `/v1/ops/area-capacity` | Ops `campaigns` | Screen hours per area and time of day. `PUT { cells: [{ market, daypart, screen_hours }] }` changes only the cells sent; `null` removes the limit, `0` puts nothing on sale. Audited |
| `POST` | `/v1/campaigns/bulk-review` | Ops `campaigns` | `{ ids (1–100), decision: "approved" \| "rejected", reason? }` — reason required to reject, one reason for every row. Each id runs the same review as the single route (audit, inbox, email, credit release). Only `submitted` campaigns change; the rest are skipped, never walked back. Returns `{ updated: number[], skipped: { id, error, code? }[] }`; `code` is `org_suspended` when the organization is suspended |
| `GET` / `POST` | `/v1/ops/bookings` | Ops `campaigns` | List bookings not yet in review, or book one (`bookingCreateSchema`). `409` with `issues.matches` when the customer may already be in Admobi; send `confirmed: true` to go ahead. Creates the organization, campaign, space hold and link together. Returns `{ id, url, emailed }`; the link is shown once, only its SHA-256 is stored |
| `GET` / `PATCH` | `/v1/ops/bookings/[id]` | Ops `campaigns` | The booking card; change the brief, contact or hold |
| `POST` | `/v1/ops/bookings/[id]/link`, `/cancel`, `/submit`, `/uploads`, `/creatives` | Ops `campaigns` | New link (older ones keep working), cancel an unpaid booking, send for review, add artwork the customer sent. `/creatives` also takes `{ opsMediaId }`, which copies a file of the ops Media Manager to the customer (`409` if it is already on the booking). `DELETE …/creatives/[creativeId]` removes a file |
| `POST` | `/v1/ops/bookings/[id]/payments` | Ops `finances` | `{ amountKes, method, reference }` for bank or paybill money. Funds the campaign once enough is in |
| `GET` | `/v1/campaigns/[id]/creatives/[creativeId]/file` | Ops `campaigns` | Stream creative for review |
| `PATCH` | `/v1/campaigns/[id]/creative-changes/[changeId]` | Ops `campaigns` | `{ action: "approve" \| "loaded" }` or `{ action: "reject", reason }` (the advertiser sees the reason). Approve and reject need a `pending` change, `loaded` an `approved` one; anything else is `409`. `loaded` swaps the artwork on the campaign. Returns the campaign |
| `GET` | `/v1/campaigns/[id]/creative-changes/[changeId]/file` | Ops `campaigns` | Stream the new artwork. `404` once the change is closed |
| `GET` | `/v1/advertiser-orgs` | Ops `campaigns` | Paginated org directory (search by name): counts, live campaigns (approved, not past end date), net wallet balance, last activity, billing email / KRA PIN on file, and the owner's name and Clerk profile photo (null unless uploaded) |
| `GET` | `/v1/advertiser-orgs/[id]` | Ops `campaigns` | Members, pending invites, campaigns, projected activity, and `account` (optional: wallet balance, billing email, KRA PIN on file, live campaigns, last activity, as in the list). Admins also get `history` (restrictions, notes, timeline), `roles` and `removedMembers` |

**Ownership mismatch returns 404, not 403** — otherwise campaign ids are enumerable. Flight phase (`scheduled` / `live` / `completed`) is derived from `starts_on` / `ends_on` at read time; there is no stored `live` column.

**Payload CMS REST** stays on the web app: `admobihq.com/api/*` (catch-all under `app/(payload)/api/`).

### Account controls

`[type]` is `customers` or `drivers`, and `[id]` the Clerk user id. What a restriction blocks is in [SECURITY.md §3](../shared/SECURITY.md#bans-suspensions-and-payout-holds). `confirm` is the person's name or email, or the organization's name (`Organization #12` when it has none); capitals don't matter.

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/v1/users/[type]/[id]` | Ops admin | `AccountPersonDto`: details, restrictions, notes, timeline, organization (`soleOwner` when nobody else could run it), the same email's other account, and `repeatSignup` when a banned person had the same email or phone (`account` is the banned one). `404` unknown or deleted, `502` Clerk can't be reached |
| `GET` | `/v1/users/[type]/[id]/restrictions` | Ops admin | `AccountRestrictionDto[]`: only what is in force, newest first. Doesn't ask Clerk, so it also answers for someone who deleted their account |
| `POST` | `/v1/users/[type]/[id]/restrictions` | Ops admin; `payouts` for a payout hold | `{ kind: "ban", reason, publicMessage, confirm }`, `{ kind: "suspend", …, endsOn }` or `{ kind: "payout_hold", reason }` (drivers). `201 { restriction, signedOut }`. `signedOut: false` means blocked but still signed in: use `sign-out` to try again. `400` wrong name or yourself, `409` already in place. `502` with `code: "sign_in_service_down"` if Clerk can't be reached; a ban then goes through with the user id as `confirm` |
| `POST` | `/v1/users/[type]/[id]/restrictions/[restrictionId]/lift` | As for placing it | `{ confirm }`, not needed for a payout hold, and the user id for someone who deleted their account. Lifting a ban also clears the email and phone hashes kept with it. `409` if it has already ended |
| `POST` | `/v1/users/[type]/[id]/sign-out` | Ops admin | Ends every session. `{ signedOut }`. `409` while a driver has an open SOS |
| `POST` | `/v1/users/[type]/[id]/notes` | Ops admin | `{ kind: "note" \| "warning", body }`. A warning is also sent to the person by inbox, push and email. The same words again within two minutes return the first note and send nothing |
| `POST` | `/v1/advertiser-orgs/[id]/restrictions`, `/restrictions/[restrictionId]/lift`, `/notes` | Ops admin | The same for an organization, which can only be suspended; `endsOn` is optional. A warning goes to everyone who manages it |
| `POST` | `/v1/advertiser-orgs/[id]/members/[memberId]/restore` | Ops admin | `{ roleId }`. Puts a removed member back, never as an owner. `409` if they have joined another organization or deleted their account |
| `POST` | `/v1/advertiser-orgs/[id]/invitations/[invitationId]/resend` | Ops admin | A new link; the old one stops working. `502` if the email failed, and then the old link still works |
| `POST` | `/v1/advertiser-orgs/[id]/transfer-ownership` | Ops admin | `{ memberId, reason, confirm }`. They become the only owner; former owners stay as members. Everyone involved is told |
| `GET` | `/v1/customer/account-status`, `/v1/driver/account-status` | Customer or driver, restricted or not | `{ restriction: { scope, kind, message, endsAt } \| null }`. `503` if it can't be read |

Any other customer or driver route answers a restricted person with `403 { error, code: "account_restricted", restriction }`.

## Who calls this API

| Client | Base URL env | Auth |
|--------|--------------|------|
| Web marketing forms | `NEXT_PUBLIC_API_URL` | None (public routes) |
| Ops console UI | `NEXT_PUBLIC_API_URL` | Ops Clerk session JWT (Bearer) |
| Ops mobile | `EXPO_PUBLIC_API_URL` | Ops Clerk session JWT |
| Customer web | `NEXT_PUBLIC_API_URL` | Customer Clerk JWT |
| Customer mobile | `EXPO_PUBLIC_API_URL` | Customer Clerk JWT |
| Driver web | `NEXT_PUBLIC_API_URL` | Driver Clerk JWT |
| Driver mobile | `EXPO_PUBLIC_API_URL` | Driver Clerk JWT |

Shared typed client: [`packages/ops-api-client`](../../packages/ops-api-client/src/index.ts) (`createOpsClient`, `publicApiUrl`).

## Auth helpers

Every protected route uses a two-line helper instead of repeating a try/catch around the verifier:

```ts
const auth = await requireOpsAccess()       // ops instance
const auth = await requireCustomerAccess()  // customer instance
const auth = await requireDriverAccess()     // driver instance
if (auth.error) return auth.error
const { access } = auth // access.userId, access.email
```

### Booking links

While the organization is suspended a link can still be read, but every write answers `409` without saying why.

A booking link (`/booking/<token>` in customer-web) is the credential, so it only reaches what that one booking needs. `GET /v1/public/bookings/[token]` returns `PublicBookingDto`: never the contact's email or phone, and never another campaign. A wrong, revoked or long-finished token always gets the same `404`. Payments use the same checkout, webhook and settlement as signed-in advertisers. Payment may come before artwork: the campaign is then funded with status `changes_requested` until the artwork is in and it is sent for review.

Defined in [`apps/api/lib/api-utils.ts`](../../apps/api/lib/api-utils.ts). Use the matching helper for the actor; do not verify a customer/driver token with `CLERK_SECRET_KEY`. Full instance layout: [AUTH.md](../shared/AUTH.md).

## Service-to-service auth

Some routes accept `Authorization: Bearer $CRON_SECRET` as an alternative to a live Clerk session, for callers with no human attached — Vercel Cron and release scripts:

| Route | Caller |
|-------|--------|
| `GET/POST /v1/push-receipts/check` | Vercel Cron (nightly, `apps/api/vercel.json`) |
| `GET/POST /v1/cron/finance-daily` | Vercel Cron (nightly, `apps/api/vercel.json`) |
| `GET/POST /v1/cron/privacy-retention` | Vercel Cron (weekly, `apps/api/vercel.json`) |
| `GET/POST /v1/cron/booking-reminders` | Vercel Cron (daily, `apps/api/vercel.json`) |
| `GET/POST /v1/cron/lifecycle-daily` | Vercel Cron (daily, `apps/api/vercel.json`) |
| `GET/POST /v1/cron/holiday-greetings` | Vercel Cron (four times a day, `apps/api/vercel.json`) |
| `GET/POST /v1/cron/reports-daily` | Vercel Cron (daily, `apps/api/vercel.json`) |

Comparison is constant-time (`timingSafeEqual` in `lib/api-utils.ts`) — do not swap back to `===` on a new route using this pattern. System-triggered broadcasts are attributed to `release-bot@admobihq.com` in the audit log (`actor_type: "system"`), distinguishing them from staff-sent announcements.

`POST /v1/notifications/broadcast` does **not** accept `CRON_SECRET`. The release notifier (`scripts/notify-app-update.mjs`, run after `eas update`, see [MOBILE-BUILDS.md](../shared/MOBILE-BUILDS.md#ota-auto-notify)) sends `Authorization: Bearer $RELEASE_BROADCAST_SECRET` instead, and that secret can only send a `system` notice to `customer-mobile` with no image; anything else answers 403. So holding the cron secret no longer lets anyone push to every user.

## Rate limiting

All `/v1/public/*` routes (plus the support reply/list routes and `POST /v1/driver/sos`, which is limited to **3 per 5 minutes per driver** because it pages every ops device) call `checkRateLimit(req, bucket, { limit, windowSeconds })` from `apps/api/lib/rate-limit.ts` as their first line — a sliding-window limiter backed by Upstash Redis, keyed by client IP. The support and push-token routes, which take signed-in and anonymous callers, key by the verified Clerk user when there is one (`verifiedCallerId`).

**Back-office lists never fail on a bad `page`, `pageSize`, `sortDir` or `range`.** `paginationSchema` and `statsRangeSchema` fall back to the default (page 1, 20 rows, newest first, 30 days).

**Authenticated routes key by user, not IP.** Pass `identifier: access.userId`: Kenyan mobile carriers NAT many subscribers behind one address, so IP keying would throttle unrelated advertisers together. These routes use it today — `POST /v1/customer/org/members` (**10 per 10 minutes**, because it sends mail from the Admobi domain on every call and an unbounded loop there is an outbound-spam vector, not just compute), `POST /v1/customer/org/invitations/accept/[token]` and `POST /v1/customer/org/invitations/decline/[token]` (**20 per 10 minutes** each), and `POST /v1/customer/org/admin-requests` (**5 per hour**, since each one notifies every owner). The privacy routes key by user too: the data exports (**5 per 10 minutes**, each renders a multi-page PDF) and the account deletions (**3 per 10 minutes**), and so do SOS replies (**20 a minute**), photos (**10**) and location pings (**30**).

**Exception:** `GET /v1/public/config` serves an in-memory cache (5 minutes per isolate) before rate-limiting. Cache hits skip Redis and Neon, and responses set `Cache-Control: public, s-maxage=300, stale-while-revalidate=600`. Ops `PATCH /v1/flags` calls `invalidatePublicConfigCache()` so the next miss sees the new value. Customer/driver Next.js apps poll with `revalidate: 300`.

**Fails open** when `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` are unset — requests pass through unthrottled rather than erroring, so local dev and any environment missing those vars keeps working. Confirm they're set before relying on this in production.

**Per-recipient email cap:** the confirmation emails from `leads` (campaign brief and fleet partner), `drivers`, `support` and `media-kit` go out at most **5 times a day per recipient address** (`underRecipientEmailCap` in `lib/rate-limit.ts`, keyed on the lowercased email). Past the cap the submission is still saved and ops is still alerted; only the confirmation to the submitter is skipped. `waitlist` sends no email to the submitter. The web forms' hidden "website" field is only checked in the browser: a bot posting straight to the API never sees it, so the API doesn't check it.

**Media kit delivery:** `POST /v1/public/media-kit` checks Turnstile like `leads`, saves the request, then emails `MediaKitDelivery` with `admobi-creative-specs.pdf` attached (`lib/pdf/templates/media-kit-spec-pdf.tsx`). The PDF's panel table and "what our upload checks enforce" list are read from `packages/ops-contracts/src/creative-specs.ts`, so they track the upload validator; the "what we recommend" section (RGB colour, H.264 video, legibility) is hand-written guidance the app does not check. A failed render or send is logged and the request still returns success.

## Bot check (Cloudflare Turnstile)

The public routes that email a submitted address verify a Cloudflare Turnstile token, sent in the `X-Turnstile-Token` header (allowed by CORS), via `verifyTurnstile(req)` in `apps/api/lib/turnstile.ts`, right after the rate limit:

- `POST /v1/public/leads`, `POST /v1/public/drivers` and `POST /v1/public/media-kit` — **403** without a valid token. Only the marketing site calls these.
- `POST /v1/public/support` — the mobile apps can't run Turnstile, so an unverified case is still created (and still alerts ops), but **no confirmation email** goes to the submitted address.

The marketing site's shared `useLeadForm` hook gets the token from an invisible widget (`apps/web/components/forms/turnstile.ts`) that only shows a checkbox when Cloudflare wants an interaction. Vercel BotID was ruled out: its client only attaches its header to same-origin requests, and the forms post cross-origin to `api.admobihq.com`.

**Fails open** when `TURNSTILE_SECRET_KEY` is unset (local dev, PR previews) or Cloudflare's siteverify is unreachable. Set `TURNSTILE_SECRET_KEY` (api) and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (web) together, on Production and the `staging` branch only — a site key without a secret is harmless, a secret without a site key 403s every lead.

## Tagging a support case

`GET /v1/customer/support-links?category=campaign|billing` (customer Clerk JWT) returns `{ items: [{ type, id, label, hint }] }`: what the caller can tag, scoped to their org and permissions. `POST /v1/public/support` takes an optional `related: { type, id }` and accepts it only if it appears in that list for the case's category; otherwise `400`. Anonymous and driver callers can't tag.

## Replying to a support case

`POST /v1/support/[id]/messages` (ops, `support`) emails the reply to the case's contact. When the case belongs to a signed-in advertiser or driver it also adds a `support_reply` notification, with a push and a live event, linking to `/settings/support/[id]`. It carries the subject, not the reply. Internal notes send nothing. A failed email or notification never fails the reply.

A reply from the customer or driver (`POST /v1/public/support/[id]/messages`) reopens a `pending` case and tells ops with a `support` live event.

## Support case listing (identity token retired)

`GET /v1/public/support` lists the caller's own cases by account: `Authorization: Bearer <Clerk JWT>` from the customer or driver instance, no query params. Every app puts support behind sign-in and sends the account token when it creates a case, so the case carries `customer_id` (and `org_id`) or `driver_clerk_user_id` and shows up on any device. Someone with `support:read_all` sees every case of their org.

The email-level identity token is retired (#169). It used to be minted for the **first** caller to open a case under an email and returned as `identityToken` in the create response, so it proved nothing about owning the address. `POST /v1/public/support` no longer returns it, and `GET /v1/public/support?email=…` answers `200 { items: [] }` whatever token is sent — an empty list rather than an error, so older app builds that still call it keep a working support screen. The `support_identities` table is no longer read or written; its rows were all issued without verification and grant nothing now.

Opening and replying to one case is unchanged: the per-case `accessToken` returned on create, or the account token for a case the account path would list (`loadCaseForCaller`). On the mobile apps, case tokens are kept in `expo-secure-store` (moved from AsyncStorage on first read), because AsyncStorage is included in Android backups.

## Soft delete

`leads`, `fleet_partners`, `drivers`, `waitlist_entries`, and `media_kit_requests` all have `deleted_at`/`deleted_by_email` columns now, matching the pattern `announcement_broadcasts` already used. `DELETE` (single and bulk) sets `deleted_at` instead of removing the row; list queries filter `deleted_at: null`; a direct `GET /v1/<entity>/[id]` still resolves a deleted record (so audit-log deep links keep working). Unlike announcements, deleted rows are **hidden** from these list views by default — there's no "Deleted" badge UI for these five entities.

## Secrets (Infisical)

| Variable | Required | Notes |
|----------|----------|--------|
| `DATABASE_URL` | Yes | Same Postgres as web (Prisma tables) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes | Ops Clerk app |
| `CLERK_SECRET_KEY` | Yes | Validates ops admin routes |
| `CLERK_ORG_ID` | Yes | Ops organization membership gate |
| `CUSTOMER_CLERK_SECRET_KEY` | Yes | Validates `/v1/customer/*` (must not equal the ops or driver secrets) |
| `DRIVER_CLERK_SECRET_KEY` | Yes | Validates `/v1/driver/*` (must not equal the ops or customer secrets) |
| `NEXT_PUBLIC_API_URL` | Yes | Canonical API origin (no trailing slash) |
| `API_CORS_ORIGINS` | Yes | Comma-separated allowed browser/Expo origins (include driver-web `:3004` and driver-mobile `:8083` in local lists) |
| `resend_api_key` | For emails | Moved from web |
| `SENDER_EMAIL`, `ADMIN_EMAIL` | For emails | Form confirmation + alerts. `ADMIN_EMAIL` is the shared inbox: it always gets every alert, whatever staff choose in My alerts |
| `REDIS_URL` | Optional | Bull **email queue** (not rate limiting) |
| `CRON_SECRET` | For scheduled/system callers | See [Service-to-service auth](#service-to-service-auth) |
| `RELEASE_BROADCAST_SECRET` | For the OTA release notifier | Only authorizes the customer-mobile "new update" push. See [Service-to-service auth](#service-to-service-auth) |
| `PAYSTACK_SECRET_KEY` | For payments | Paystack secret key (`sk_test_…` in dev/preview, `sk_live_…` in prod). Signs webhooks and authorises every Paystack call; never sent to a client. Anything not starting `sk_test_`/`sk_live_` (e.g. the `REPLACE_ME` placeholder in Infisical) counts as unset: payments answer 503 and webhooks 401 |
| `PAYSTACK_PUBLIC_KEY` | Not used yet | Kept for a future in-app Paystack SDK |
| `PAYSTACK_CALLBACK_URL` | For payments | Customer-web return page, e.g. `https://app.admobihq.com/billing/payment-return`. The three customer checkouts use `/v1/public/payment-return` on `NEXT_PUBLIC_API_URL` instead when called with `?from=app` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | For rate limiting | Sliding-window limiter on `/v1/public/*` — see [Rate limiting](#rate-limiting) |
| `CLOUDINARY_URL` | For private media | Driver documents **and** campaign creatives (`apps/api/lib/storage/private-media.ts`) |

### Pull locally

```bash
npm run env:pull -w api
npm run env:check -w api
npm run dev -w api          # http://localhost:3003
```

Or start everything (pull + web + api + ops + customer-web + driver-web):

```bash
npm run dev
```

## Vercel

Fourth monorepo project — root directory **`apps/api`**.

Domains: `api.admobihq.com` (prod), `api.staging.admobihq.com` (staging).

**Deploy api before** redeploying web/ops/customer-web/driver-web when `NEXT_PUBLIC_API_URL` changes (build-time var).

## Clerk

Add API origins in Clerk Dashboard → Domains:

- `https://api.admobihq.com`
- `https://api.staging.admobihq.com`
- `http://localhost:3003`

Cross-origin Bearer tokens from ops, customer, and driver apps validate against these origins. Add the matching customer/driver Clerk apps' allowed origins as well (see [DEPLOYMENT.md](../shared/DEPLOYMENT.md#clerk)).

## Smoke tests

```bash
# Health (no auth)
curl http://localhost:3003/v1/health

# Admin route without token → 401
curl http://localhost:3003/v1/leads

# Public waitlist (needs valid JSON body)
curl -X POST http://localhost:3003/v1/public/waitlist \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com"}'
```
