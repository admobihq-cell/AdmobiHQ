# Advertiser outreach via Announcements: Design

Date: 2026-12-06
Status: Draft, awaiting approval

## Why

The ops Advertisers dashboard (`apps/ops/components/dashboards/advertisers-dashboard.tsx`) lists "Accounts at risk": dormant, short of funds, rejected repeatedly, spend down. Ops can see them but can't reach them from there. We want ops to nudge those accounts (a reminder, "is something blocking you?", "we're here if you need help"), one account or many at once, by in-app notice, mobile push or email, with wording suited to each situation.

## Goals

- Send a message to **chosen advertiser organizations**, not only to a whole app.
- By default it reaches each org's **Owner and Admin-role members**. An **Everyone** option reaches all active members.
- Three channels, any combination: **In-app** (web + mobile inbox), **Push** (customer-mobile), **Email**.
- **Premade templates**, one per intent, that ops can **create, edit and archive in ops** without a deploy. A **Custom** option starts blank.
- Every template and message can be edited before sending. Placeholders `{{first_name}}` and `{{org_name}}` (the syntax `renderAnnouncementTemplate` already uses) are filled in per recipient.
- From the dashboard's at-risk table: a **Message** action on one row, and **multi-select → Message N accounts**. Either opens the composer with those orgs picked and the template that matches their blocker loaded.
- Replies to an email reach ops.

## Non-goals

- Scheduled sends, drip sequences, automatic triggers (e.g. auto-nudge at 60 days dormant).
- SMS / WhatsApp.
- Two-way chat in the app. Replies go by email. The in-app notice links to the existing support flow.
- Targeting drivers by org. This is advertiser-only; driver announcements are unchanged.
- Per-template analytics beyond the delivery counts Announcements already keeps.

## Anti-goals

- A second, parallel notification system. All of this goes through `AnnouncementBroadcast` / `AnnouncementDelivery` / `PushTicket`, so history, delivery counts and the audit log stay in one place.
- Reaching someone who has left the org (`removed_at` set) or another org's members.
- Sending a template whose placeholders don't render (a raw `{{first_name}}` reaching a client).

## Current state (what we build on)

- **Announcements** (`apps/ops/app/(dashboard)/announcements/*`, `POST /v1/notifications/broadcast`, `apps/api/lib/push/broadcast-announcement.ts`): targets whole apps (`target_apps`: customer-mobile/web, driver-mobile/web). Mobile apps get push, web apps an in-app feed row (`AnnouncementDelivery`, keyed by `clerk_user_id` + `app`). Gated by the `announcements` ops permission and audited.
- **Org membership**: `AdvertiserMember` (`org_id`, `clerk_user_id`, `is_owner`, `role_id → AdvertiserRole.name`, `removed_at`). "Admin" is a starter role (`org_id = null`) or an org's own customised "Admin" (see `advertiser-org.ts:43`).
- **Push tokens**: `CustomerPushToken.clerk_user_id`.
- **Email**: `sendEmail(to, subject, html)` in `apps/api/lib/email/send-email.ts` (Resend). React templates live in `apps/api/lib/email/templates/`. There's no reply-to support and no opt-out field anywhere yet.
- **First names**: `resolveFirstNames("customer", ids)` already does the batched Clerk lookup.

## Approaches considered

| | Approach | Trade-off |
|-|-|-|
| A | Templates as code constants, composer reused from the dashboard | Least work. Changing the wording needs a deploy. |
| **B (chosen)** | **Same as A, but templates live in the DB and are managed in ops** | A new table and screens, but ops rewords without a developer. |
| C | Separate outreach tool | Ruled out: duplicates push, in-app and delivery tracking, and the user asked to extend Announcements. |

**Picked: B.** The user wants ops to own template wording.

## Design

### Data

New model `AnnouncementTemplate`:

```
id              Int       @id
key             String    @unique   // stable slug, e.g. "dormant_checkin"; seeded ones are referenced by blocker
name            String              // shown in the picker
intent          String              // dormant | short_of_funds | rejected_repeatedly | spend_down | general
title           String              // push + in-app title
body            String              // push + in-app body (push-length limits apply)
email_subject   String
email_body      String              // plain text with paragraphs; rendered into the shared email layout
default_channels String[]           // subset of in_app | push | email
archived_at     DateTime?
created_by_email / updated_by_email String
created_at / updated_at
```

Changes to `AnnouncementBroadcast` (all nullable/defaulted, additive migration):

- `audience String @default("apps")`, either `"apps"` (today's behaviour) or `"orgs"`. **Org sends store `target_apps = []`** (not the column default of `["customer-mobile"]`), and the public feed (`apps/api/app/v1/public/announcements/route.ts`) additionally filters `audience = "apps"`, so an org message can never appear in an anonymous user's feed. The ops history lists (`apps/api/lib/queries/entities.ts`, `apps/ops/lib/queries/entities.ts`) are ops-only and keep showing both.
- `org_ids Int[] @default([])`
- `member_scope String?`, either `"owners_admins"` or `"everyone"` (only for `orgs`)
- `channels String[] @default([])`, set for `orgs` sends: `in_app`/`push`/`email`
- `template_id Int?` → `AnnouncementTemplate` (SetNull), recording which template it started from
- `email_subject String?`, `email_body String?`
- `email_sent_count Int @default(0)`, `email_failed_count Int @default(0)`

`AnnouncementDelivery` is **unchanged**. (An `org_id` column would be dead weight: no inbox filters on it.)

Seed five templates (Dormant check-in, Short of funds, Rejected repeatedly, Spend down, General "need a hand?"), plus Custom, which is the empty starting state in the composer, not a row. The copy is drafted in the PR for the user to edit.

### Contracts (`packages/ops-contracts`)

- **`broadcastCreateSchema` is left untouched.** ops-mobile's composer (`apps/ops-mobile/app/(ops)/announcements/new.tsx`) and the OTA release caller post the old body with no `audience`. Add a separate `orgBroadcastCreateSchema`: `org_ids` (1..500 ints), `member_scope` (`owners_admins`|`everyone`), `channels` (≥1 of `in_app`|`push`|`email`), `title`, `body`, `category` (an **existing** `ANNOUNCEMENT_CATEGORIES` value only, so shipped mobile builds can render it), optional `template_id`, and `email_subject` + `email_body` required when `email` is in `channels`. A test pins that the old body still parses.
- `announcementTemplateSchema` for create/update.
- **Reuse `renderAnnouncementTemplate`** (`packages/ops-contracts/src/announcement-template.ts`) for preview and send, unchanged, so existing app broadcasts render exactly as before. Add a separate `findUnknownPlaceholders(text): string[]` used only by the template schema and the org schema to reject anything other than `{{first_name}}` / `{{org_name}}` at save and send time. A missing first name already degrades cleanly ("Hi, welcome").

### API (`apps/api`)

- `GET/POST /v1/ops/announcement-templates`, `PATCH/DELETE /v1/ops/announcement-templates/[id]` (DELETE = archive). Gated by the `announcements` permission and audited. Register them in the route catalog.
- **New route `POST /v1/notifications/broadcast-orgs`** (own `maxDuration = 300`; the existing broadcast route stays at 60 and is not modified). It is gated by the `announcements` permission and audited, and registered in the route catalog. The new function `broadcastToOrgs` lives in a new `apps/api/lib/push/broadcast-orgs.ts` (it reuses `sendExpoPushMessages`, `recordPushTickets`, `renderAnnouncementTemplate`, `getOrgNamesForClerkUsers`):
  1. Resolve recipients: active `AdvertiserMember` rows in `org_ids`. With `owners_admins` that means `is_owner OR role.name = 'Admin'`; with `everyone`, all of them.
  2. One batched Clerk call per 100 ids returns **first name and primary email together** (new `resolveCustomerContacts` beside `resolveFirstNames`). Org names come from `AdvertiserOrg` by `org_id`.
  3. **In-app**: one `AnnouncementDelivery` per recipient for **both** `customer-web` (web bell) and `customer-mobile` (mobile inbox), since the two inboxes read different `app` values. **Push** also writes the `customer-mobile` row (as the existing path does), so a push-only send still shows in the mobile inbox; no duplicate row when both are ticked.
  4. **Push**: the recipients' `CustomerPushToken`s through the existing Expo send and `PushTicket` path. **Anonymous tokens are never targeted** by an org send.
  5. **Email**: one personalised email per recipient, rendered with a new `OutreachMessage` React template on the shared email theme, sent through **`send-email.ts`** (the fetch-based sender the billing and campaign mails use) via a new `sendEmailBatch` over Resend's batch endpoint (100 messages per call), so 500 orgs doesn't mean hundreds of sequential calls. `replyTo` support is added to both senders, from `SUPPORT_EMAIL` (default `support@admobihq.com`). `resolveRecipients` is applied per message, so the dev `TEST_RECIPIENT_EMAIL` redirect still works. Footer: "You're receiving this as an owner/admin of {{org_name}} on Admobi." Success and failure counts are stored on the broadcast.
  6. Audit summary: `Messaged N people in M organizations via in-app, push, email`.
- Limit: 500 orgs per send. Email goes out in batches of 100 inside the 300s route budget. If real sends approach that, a queue is a follow-up.

### Ops UI (`apps/ops`)

- **Announcements page**: a **Templates** tab with a list (name, intent, last edited) and a create/edit dialog with title, body, email subject, email body, default channels and a live preview with sample values. Archive, don't hard-delete.
- **Composer** (`announcement-form-dialog.tsx`): a new **Audience** switch, *Apps* (unchanged) or *Organizations*. Organizations mode shows an org multi-select (searchable), Recipients *Owners & admins* / *Everyone*, Channels *In-app / Push / Email*, a **Template** picker (Custom + active templates) that fills the fields, and an email subject/body section when Email is ticked. The send button shows the resolved count ("Send to 7 people in 3 organizations"). The count comes from `POST /v1/notifications/broadcast-orgs/preview` (same body, returns `{ people, organizations }` and sends nothing).
- **History** shows org sends with their audience ("3 organizations · owners & admins") and channel and email counts.
- **Advertisers dashboard**: the at-risk `LedgerCard` gets a local checkbox column and a `toolbar` slot with "Message N accounts", plus a per-row **Message** button. (`useRowSelection` is tied to DataTable and `LedgerCard` is a shared UI component, so neither is changed.) Both link to `/announcements?orgs=1,2,3&intent=dormant`, which opens the composer in Organizations mode with those orgs and the matching template (mixed blockers: General). The buttons render only for ops users who hold the `announcements` permission. No Message button on `/advertiser-orgs/[id]` in this version.

### Docs

- Update `docs/ops/OPS-ADMIN.md` (Announcements section): org audience, channels, templates, the reply path.
- The route catalog (`apps/api/lib/route-catalog.ts`) needs a note for each new route; `route-catalog.test.ts` fails otherwise.
- Note the new API routes wherever the notifications API is documented under `docs/api`.

## Constraints

- Prisma schema is `apps/web/prisma/schema.prisma`. The migration is additive only. Prod migration runs before the merge (as with earlier rollouts).
- Push body limits already enforced by the broadcast schema apply to templates too.
- Every send needs the `announcements` ops permission and is audited.

## Calls I made (check these)

1. **"Admin" means the role named Admin** (the starter or the org's customised one), plus the Owner. Members with other custom roles aren't included unless "Everyone" is picked.
2. **No unsubscribe link in v1.** These are account-service messages to a client's own admins. The footer says why they got it. If you want an opt-out, it's a per-member flag plus a filter in step 1 above.
3. **Email replies go to a support inbox** (`SUPPORT_EMAIL`). Name the address you want.
4. **In-app notices are stored as announcement deliveries,** not `CustomerNotification` rows, so all outreach history sits in Announcements. They have no deep link in v1; the email carries the reply path.
5. **Mixed blockers in a bulk selection load the General template.**
6. **500-org cap per send.**
7. **A separate `broadcast-orgs` route** instead of widening the existing broadcast schema, so ops-mobile and the OTA release notice keep working untouched.
8. **Outreach uses the existing `announcement` category** (billing/system are also valid) rather than a new one, so shipped mobile builds still render it.

## Left to the builder

Exact component layout, the template copy draft, email layout details within the shared theme, how the preview count is fetched, test shape (one API test covering recipient resolution for owners_admins vs everyone and removed members; one test for placeholder rendering and rejecting unknown placeholders).
