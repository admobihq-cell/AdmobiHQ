# Database — full schema reference

One Postgres database (Neon), one Prisma schema file, shared by `apps/web`, `apps/api`, and `apps/ops`: [`apps/web/prisma/schema.prisma`](../../apps/web/prisma/schema.prisma). Payload CMS lives in the same database by default, in its own tables. This doc catalogs **every table** and what it's for. For the Prisma-vs-Payload split, migration rules, and env vars, see [DATA-LAYER.md](./DATA-LAYER.md) first — this doc assumes that context and doesn't repeat it.

Prisma clients: [`apps/web/lib/prisma.ts`](../../apps/web/lib/prisma.ts), [`apps/api/lib/prisma.ts`](../../apps/api/lib/prisma.ts), [`apps/ops/lib/prisma.ts`](../../apps/ops/lib/prisma.ts) — same schema, three thin wrappers.

## Conventions used across the schema

- **Soft delete, two flavors.** Public lead tables (`Lead`, `FleetPartner`, `Driver`, `WaitlistEntry`, `MediaKitRequest`) and `AnnouncementBroadcast` use `deleted_at` / `deleted_by_email`. Membership tables (`AdvertiserMember`) use `removed_at` instead, so activity history can still resolve a name for someone no longer in the org. Never hard-delete a row that's referenced from `audit_events` or a notification.
- **Status lifecycles are plain strings, not enums.** e.g. `Campaign.status` (`draft → submitted → approved/rejected/changes_requested → cancelled`), `DriverProfile.status` (same shape), `SafetyIncident.status` (`new → acknowledged → in_progress → resolved/cancelled`). Valid values are documented as inline comments in the schema, not a Postgres enum — keeps additive migrations to one column, no `ALTER TYPE`.
- **Derived state is never stored.** `Campaign` has no `live` column — scheduled/live/completed is computed from `starts_on`/`ends_on` at read time (`apps/api/lib/campaigns/campaign-dto.ts`). Don't add a stored phase/status field that a cron would have to keep in sync with a date.
- **Snapshot fields.** `SafetyIncident.driver_name` / `driver_phone` are copied from `DriverProfile` at creation time, not joined live — ops needs a callable number in the first 30 seconds regardless of whether the profile still exists or has since changed.
- **Private media never exposes its storage id.** `cloudinary_public_id` (on `SafetyIncidentPhoto`, `DriverDocument`, `MediaAsset`) uses Cloudinary's `authenticated` delivery type and is only ever served through an authenticated proxy route — never returned raw to a client.
- **Per-app push tokens + per-app notification inbox tables**, not one shared table: `OpsPushToken`/`CustomerPushToken`/`DriverPushToken`, and `CustomerNotification`/`DriverNotification`/`AnnouncementDelivery`. Each audience's inbox is filtered and merged client-side, not queried across apps.
- **`org_id` is nullable on purpose** wherever a table predates multi-tenant advertiser orgs (`Campaign`, `SupportCase`, `CustomerNotification`) — pre-org rows stay `null` rather than being backfilled into a solo org.
- **`@@map`** gives every model its snake_case table name — use the table name (right column below) when working in `psql` or Neon's SQL editor; use the model name in Prisma code.

## Public lead capture

Written by unauthenticated marketing forms (`apps/api` public routes), read by ops.

| Model | Table | Purpose |
|---|---|---|
| `Lead` | `leads` | Campaign brief inquiries (`POST /v1/public/leads`, audience `campaign`) |
| `FleetPartner` | `fleet_partners` | Fleet partnership inquiries (`POST /v1/public/leads`, audience `fleet`) |
| `Driver` | `drivers` | Driver interest/lead capture (`POST /v1/public/drivers`) — **not** the authenticated driver account; see `DriverProfile` below |
| `WaitlistEntry` | `waitlist_entries` | Homepage/landing waitlist signups |
| `MediaKitRequest` | `media_kit_requests` | Media kit download requests |

## Push notifications & broadcasts

| Model | Table | Purpose |
|---|---|---|
| `OpsPushToken` | `ops_push_tokens` | Expo push tokens for ops staff devices |
| `CustomerPushToken` | `customer_push_tokens` | Expo push tokens for customer-web/mobile, keyed by Clerk user or anonymous device id |
| `DriverPushToken` | `driver_push_tokens` | Same shape, driver apps |
| `AnnouncementBroadcast` | `announcement_broadcasts` | An ops-authored broadcast sent to one or more target apps, or (`audience = "orgs"`) outreach to chosen advertiser organizations by channel |
| `AnnouncementTemplate` | `announcement_templates` | Reusable outreach wording managed in ops (archived, never deleted) |
| `AnnouncementDelivery` | `announcement_deliveries` | One row per (broadcast, recipient) resolved **at send time** — this is what a signed-in user's inbox reads, so a new account never sees history from before they joined |
| `HolidayGreeting` | `holiday_greetings` | One holiday in one year: date, wording, picture, channels, audiences, and the broadcast it was sent as |
| `OpsMediaAsset` | `ops_media_assets` | A file in the ops Media Manager, private in Cloudinary. `url` and `alt` are the public 1200×600 copy messages use, and its description. A row with a public copy is archived when deleted, because messages are checked against it; any other is removed. No `cloudinary_public_id`: a picture from before the Media Manager |
| `OpsMediaFolder` | `ops_media_folders` | A folder there. Deleting one keeps its files |
| `OpsMediaStar` | `ops_media_stars` | One staff member's star on a file. Removed with the team member |
| `PushTicket` | `push_tickets` | One row per push message handed to Expo; a ticket only means Expo queued it — the delivery receipt (fetched later) proves FCM/APNs took it |
| `NotificationSend` | `notification_sends` | One row per message, person and channel, claimed before sending so nothing goes twice. `status`: `claimed`, `sent`, `skipped`, `failed` |
| `NotificationPreference` | `notification_preferences` | One optional message on one channel that a person turned off or back on. No row means on |

## Support

| Model | Table | Purpose |
|---|---|---|
| `Customer` | `customers` | Dormant scaffold for real customer auth — nullable everywhere it's referenced today; not the primary customer identity (Clerk is) |
| `SupportCase` | `support_cases` | A support ticket, opened by web/mobile/anonymous visitor, optionally tied to an `AdvertiserOrg` or a driver. `related_type`/`related_id`/`related_label` hold the campaign, payment, invoice or billing document the advertiser tagged |
| `SupportIdentity` | `support_identities` | Retired (#169): the email-level token it held is no longer issued or accepted. Kept only so no migration is needed |
| `SupportMessage` | `support_messages` | One message/reply in a case's thread; `internal_note` hides ops-only notes from the customer |

## Safety / SOS (driver)

| Model | Table | Purpose |
|---|---|---|
| `SafetyIncident` | `safety_incidents` | A driver-reported SOS — accident, harassment, theft, etc. Deliberately **not** a `SupportCase` category: measured by acknowledgement latency, always from an authenticated driver, never buried behind billing questions in the helpdesk inbox |
| `SafetyIncidentPhoto` | `safety_incident_photos` | Photo evidence attached to an incident |
| `SafetyIncidentUpdate` | `safety_incident_updates` | One entry in the incident thread; `author_type: "system"` records lifecycle events (acknowledged/resolved/cancelled) in the same feed as human messages |

See [SAFETY-SOS.md](./SAFETY-SOS.md) for the full flow.

## Platform-wide

| Model | Table | Purpose |
|---|---|---|
| `PlatformFlag` | `platform_flags` | Ops-controlled visibility toggles (e.g. the `deliveries` placeholder screens). Public and unauthenticated to **read** — flags are visibility switches, never secrets — Clerk ops JWT required to write. Rows keyed `pause_*` are the ops pause switches (`enabled` means paused, with a staff `reason`, the public `message` and an optional `remind_at`); they never appear in the flags list or the public config |
| `JobRun` | `job_runs` | One row per run of a scheduled API job (ops → Settings → Health): trigger, status, error and the counts it returned |
| `OpsAlertPreference` | `ops_alert_preferences` | What each member of staff changed in ops → Settings → My alerts. No row means the default |
| `CompanySettings` | `company_settings` | One row: Admobi's own details for PDFs. Copied into `seller` on `billing_documents` and `invoices` when one is sent or issued |
| `AuditEvent` | `audit_events` | Cross-app "who did what, when" trail — ops, public forms, customer apps. Write path is API route handlers only; client apps never insert directly |
| `Integration` | `integrations` | A third-party tool/service the business pays for, managed at ops → Settings → Integrations. See [ops-integrations.html](./ops-integrations.html) |

## Ops staff RBAC

| Model | Table | Purpose |
|---|---|---|
| `OpsRole` | `ops_roles` | A named permission set for ops staff |
| `OpsRoleAssignment` | `ops_role_assignments` | One custom role per Clerk org member — `org:admin` (Clerk org role) bypasses this entirely |

## Advertiser orgs & RBAC

A tenancy layer over advertiser accounts. Every advertiser gets an `AdvertiserOrg` automatically at sign-up (a solo advertiser is an org of one and never sees org UI).

| Model | Table | Purpose |
|---|---|---|
| `AdvertiserOrg` | `advertiser_orgs` | The tenant: name, billing email, KRA PIN |
| `AdvertiserMember` | `advertiser_members` | One row per advertiser user. `clerk_user_id` is globally unique — that's how "one org per user in v1" is enforced, as a DB constraint rather than app code |
| `AdvertiserRole` | `advertiser_roles` | A permission set. `org_id = null` rows are shared starter roles (**Admin**, **Member**); a non-null `org_id` is a custom role belonging to one org |
| `AdvertiserInvitation` | `advertiser_invitations` | A pending invite by email + role. `makes_owner` marks the one that hands an organization made by ops to its customer |
| `AdvertiserAdminRequest` | `advertiser_admin_requests` | A member asking to be made an Admin, with their reason, for the owner (or an existing Admin) to review |
| `OrgReportRecipient` | `org_report_recipients` | A member who gets the monthly or the campaign report |

## Account controls and saved views

| Model | Table | Purpose |
|---|---|---|
| `AccountRestriction` | `account_restrictions` | A ban, suspension or payout hold on an advertiser, driver or organization. A ban keeps hashes of the email and phone. Lifting one sets `lifted_at`; rows aren't removed while the account exists |
| `AccountNote` | `account_notes` | A private staff note, or a warning that was sent to the person |
| `SavedView` | `saved_views` | A person's named filters for one list (`audience` `ops` or `customer`) |

**Owner vs Admin** — see [APP.md § Org permissions in the UI](../customer/APP.md#org-permissions-in-the-ui) for the full explanation. Short version: `AdvertiserMember.is_owner` is exactly one member per org (bypasses every permission check; the only one who can delete the org, edit roles, or transfer ownership). "Admin" is an ordinary row in `AdvertiserRole` (`role_id`) — any number of members can hold it.

## Driver profile & onboarding

Distinct from the marketing `Driver` lead table above — this is the authenticated driver's actual account, keyed by the **driver** Clerk instance's user id.

| Model | Table | Purpose |
|---|---|---|
| `DriverProfile` | `driver_profiles` | Profile-completion application: personal/vehicle/payout details (`payout_bank_code`, and `paystack_recipient_code`, which is cleared whenever the payout details change), `draft → submitted → approved/rejected/changes_requested` |
| `DriverDocument` | `driver_documents` | An uploaded file for a profile step (national ID, profile photo, KRA PIN certificate, payout proof) |
| `DriverNotification` | `driver_notifications` | Per-driver inbox row (application submitted/reviewed) |

## Campaigns

The advertiser product surface — briefs, review, and creative assets.

| Model | Table | Purpose |
|---|---|---|
| `Campaign` | `campaigns` | One advertiser campaign brief. `funded_at` is set, in the same transaction as `status = submitted`, once its budget has been paid for and held. `status` holds **only** the review lifecycle (`draft → submitted → approved/rejected/changes_requested/cancelled`) — the flight phase (scheduled/live/completed) is derived from `starts_on`/`ends_on`, never stored `booked_by_ops_id` / `booked_by_ops_email` are set when ops booked it for a customer (then `clerk_user_id` is null), and `ops_hold_until` is how long that unpaid space is kept |
| `AreaCapacity` | `area_capacity` | Screen hours per market and daypart on a typical day, typed by ops: the space for sale. No row means not limited |
| `SlotBooking` | `slot_bookings` | Plays and 15-second units a campaign booked per market, day and daypart. Whether a row counts is **derived** from its campaign (approved, or funded and in review, or `slots_held_until` in the future), so nothing deletes old holds. Written only by `apps/api/lib/slots/slot-store.ts`, under a lock on `area_capacity` |
| `BookingLink` | `booking_links` | The no-login link to a campaign ops booked for a customer. Only the token's SHA-256 is kept. Older links keep working; cancelling or changing the contact's email revokes them all |
| `MediaAsset` | `media_assets` | A file in an advertiser org's Media Library. Org-owned (`org_id`, null once the org is deleted), reusable across campaigns. Only PNG/JPG/GIF/MP4 accepted — the supplier LED player can't decode anything else. `width`/`height`/`duration_seconds` are captured eagerly at upload, never backfilled |
| `MediaFolder` | `media_folders` | An org-shared folder in the Media Manager. One level, names unique per org. Deleting one sets its files' `folder_id` to null |
| `MediaAssetStar` | `media_asset_stars` | One person's star on a file, keyed by asset and Clerk user |
| `CampaignCreative` | `campaign_creatives` | Attaches a `MediaAsset` to a campaign in a `slot`. Deleting a campaign removes these rows and keeps the files; a file can't be deleted while a row here points at it |
| `CampaignCreativeChange` | `campaign_creative_changes` | New artwork for an approved campaign. The old file stays in `campaign_creatives` until ops marks the change `loaded`. At most one open change per campaign (a partial unique index written by hand in the migration) |
| `CampaignFeedback` | `campaign_feedback` | A feedback request after a campaign, and its answer |
| `ReportShareLink` | `report_share_links` | A 30-day read-only link to a campaign report. Only the token's SHA-256 is kept |
| `CustomerNotification` | `customer_notifications` | Per-advertiser inbox row (campaign submitted/reviewed), field-for-field the same shape as `DriverNotification` plus `href` for deep-linking |

Supplier/screen-API dispatch state is deliberately **not** in this schema yet — see the "Supplier / screen-API seam" note in [DATA-LAYER.md](./DATA-LAYER.md#supplier--screen-api-seam) before adding columns for it.

## Money, delivery and payouts

What the advertiser and ops dashboards read. Every table here has `is_demo` (default `false`) so demo seed rows can be found and removed without touching real ones. Money columns are `Decimal(12, 2)` in KES; `day`, `as_of`, `period_*` and `*_on` are Postgres `date` (Africa/Nairobi calendar days).

| Model | Table | Purpose |
|---|---|---|
| `WalletTransaction` | `wallet_transactions` | An org's money ledger. **Append-only**: corrections are new `adjustment` rows, never edits. Signed `amount_kes` (credit +, debit −); `kind` is `top_up`, `spend`, `refund`, `adjustment` or `cash_refund` (see Ledger kinds below); spend rows carry `spend_category` (`screen_time`, `production`, `service_fee`, `tax`, a proposed split). `provider` says who wrote it (`manual`, `paystack`, `seed`); `created_by` is the Clerk user id for manual rows. The balance is `SUM(amount_kes)` and is never stored. `org_id` / `campaign_id` are `SetNull` so history outlives a deleted org or campaign |
| `CampaignDailyStat` | `campaign_daily_stats` | Delivery aggregates, one row per campaign, day, market, daypart (`morning`, `midday`, `evening`, `night`) and format: plays scheduled/delivered/missed/over, vehicle hours, km, active vehicles, and low/likely/high impressions. Null impressions mean "not estimated", not zero. `source` and `model_version` record what produced the row — see [DATA-LAYER.md § Delivery stats](./DATA-LAYER.md#delivery-stats-and-the-ledger). Cascades with the campaign |
| `CampaignCreativeDailyStat` | `campaign_creative_daily_stats` | Plays and likely impressions per creative per day, with a `creative_name` snapshot; `media_asset_id` is `SetNull` |
| `CampaignReachStat` | `campaign_reach_stats` | Campaign-to-date reach (low/likely/high) as of a day, unique per campaign and day. **Reach is not additive** — never sum it across days or campaigns |
| `Payment` | `payments` | One Paystack checkout attempt by an org (optionally for a campaign). `reference` is `adm-pay-<12 hex>` (unique); `amount_kes` comes from our own rows; for an invoice it becomes what Paystack received. `status`: `initiated`, `success`, `failed`, `abandoned`, `amount_mismatch`. On success `wallet_transaction_id` (unique) links the `top_up` ledger row. With `billing_document_id` (`Restrict`) it pays an invoice ops sent instead: no ledger row and no `invoices` row, only a `billing_document_payments` row linked by its unique `payment_id`, and `campaign_id` stays null. `raw_event` keeps the provider payload. `org_id` is `Restrict` so payment history is never orphaned |
| `Refund` | `refunds` | Money returned to the payer through Paystack, against one `Payment`. `reference` is `adm-refund-<id>` (unique). `status`: `pending`, `processing`, `needs_attention`, `processed`, `failed`. When processed, `wallet_transaction_id` (unique) links the `cash_refund` ledger row. A refund or chargeback of an invoice payment is a negative `billing_document_payments` row instead, with a unique `provider_ref` (`ps-refund-…`, `ps-dispute-…`). If a chargeback held part of a dashboard refund, `amount_kes` is only the part recorded so far. The refund that pays out a chargeback has no row, as the chargeback's own row covers it, unless it was recorded before that was clear: then the chargeback's row is smaller by that amount |
| `Payout` | `payouts` | A payout to a driver for a `period_month`. `status`: `pending`, `processing`, `settled`, `failed`, `reversed`. `provider` is `manual` (ops records the M-Pesa ref) or `paystack` (a Transfer: `reference` `adm-payout-<id>-<yyyymm>`, `transfer_code`, `fee_kes`, `failure_reason`, `initiated_by_email`). A `reversed` payout can be sent again and gets a new reference ending `-r<time>`. Paystack payouts set `driver_profile_id` (the approved `DriverProfile`); old and demo rows keep `driver_id` (CRM `Driver`), so ops queries join `driver_profiles` first and fall back to `drivers` |
| `Invoice` | `invoices` | An issued invoice with a unique `number`, period, subtotal/tax/total, status (`issued`, `paid`, `overdue`, `void`) and an immutable `lines` JSON snapshot. Only the demo seed writes these for now. `tax_invoice_ref` is reserved for the eTIMS number |

Monthly statements are derived from `wallet_transactions`, not stored.

### Ledger kinds

| `kind` | Sign | Meaning | Counts as |
|---|---|---|---|
| `top_up` | + | Money received (Paystack, or a manual bank transfer) | money in |
| `spend` | − | Budget consumed by a flight day | revenue (unless `tax`) |
| `refund` | + | **Spend given back to the balance**, e.g. ops reverses a bad delivery day | negative revenue |
| `adjustment` | ± | Ops correction | neither |
| `cash_refund` | − | Money returned to the payer through Paystack, or by bank | money out, **not** revenue |

`cash_refund` is separate from `refund` on purpose: reusing `refund` for money sent back to the payer would cut revenue and inflate "spent". Queries that filter `kind IN ('spend','refund')` stay correct untouched.

## Payload CMS (separate schema surface)

Owned by Payload, not hand-edited via Prisma. Collections: [`apps/web/collections/`](../../apps/web/collections):

| Collection | Purpose |
|---|---|
| `HelpCategories`, `HelpArticles` | Help center (`/help`) — see [HELP-CMS.md](../web/HELP-CMS.md) |
| `BlogPosts` | Blog (`/blog`) — see [BLOG-CMS.md](../web/BLOG-CMS.md) |
| `Media` | Upload storage backing both |
| `Users` | Payload admin auth (`/admin`), unrelated to Clerk |

Full field-level schema for these lives in the collection config files themselves (they change independently of this doc) and in Payload's generated `payload-types.ts` — not duplicated here.

## Changing the schema

Don't `prisma db push` against the shared Neon database — see [DATA-LAYER.md § Migration rules](./DATA-LAYER.md#migration-rules-read-before-touching-the-db) and [DEV-SETUP.md](./DEV-SETUP.md) for the actual commands (additive SQL scripts under `apps/web/prisma/scripts/`, `prisma migrate deploy`, or a seed script, depending on the change). When you add a model, add its row to the matching table above in the same change.

## Related docs

- [DATA-LAYER.md](./DATA-LAYER.md) — Prisma vs Payload split, env vars, migration rules, request routing
- [ARCHITECTURE.md](./ARCHITECTURE.md) — repo layout
- [AUTH.md](./AUTH.md) — Clerk instances (ops / customer / driver) and how `clerk_user_id` maps across them
- [SAFETY-SOS.md](./SAFETY-SOS.md) — the SOS flow in detail
- [API.md](../api/API.md) — routes that read/write these tables
