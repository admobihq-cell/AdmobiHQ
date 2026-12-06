# Advertiser Outreach via Announcements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let ops message chosen advertiser organizations (owners/admins by default, or everyone) by in-app notice, push and email, from the Announcements page or the Advertisers dashboard, using DB-managed templates.

**Architecture:** A new `broadcast-orgs` API route and `broadcastToOrgs` function sit beside the existing app-wide broadcast (which is not modified) and reuse its push, receipt and template-rendering pieces. Templates are a new table managed from a Templates tab in ops. The composer gains an "Organizations" audience; the at-risk table links into it with orgs and a template preselected.

**Tech Stack:** Next.js (apps/ops, apps/api), Prisma (`apps/web/prisma/schema.prisma`), Zod (`packages/ops-contracts`), Vitest, React Email, Resend, Expo push, Clerk.

**Spec:** `docs/superpowers/specs/2026-12-06-advertiser-outreach-announcements-design.md`

## Global Constraints

- **Do not modify `broadcastCreateSchema`, `POST /v1/notifications/broadcast`, or `broadcastAnnouncement`.** ops-mobile and the OTA release notice post the old body.
- Placeholders are `{{first_name}}` and `{{org_name}}`, rendered by the existing `renderAnnouncementTemplate` (do not change it).
- Push limits apply to templates and org sends: title ≤ 65 chars, body ≤ 178 chars.
- Org sends use an **existing** category (`announcement`, `billing`, `campaign`, `promo`, `system`), never a new one.
- Org sends store `target_apps = []` and never touch anonymous push tokens.
- Replies go to `support@admobihq.com` (`SUPPORT_EMAIL` env, that default).
- "Owners & admins" = `is_owner = true` OR role named `"Admin"`, with `removed_at = null`. "Everyone" = all members with `removed_at = null`.
- Cap: 500 organizations per send. Email batches of 100. Org route `maxDuration = 300`.
- Migration is additive only. Running it on prod is a **human** step (Task 1).
- Windows: start every test command with `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/<pkg>"` (uppercase `C:`), or vitest fails with "reading 'config'".
- Commits: **no `Co-Authored-By` trailer, no "Generated with" line** (CLAUDE.md). Stage by explicit path, never `git add -A`; another agent may share the worktree. Work on branch `feat/advertiser-outreach`, never on master.
- Docs: update `docs/ops/OPS-ADMIN.md` and the route catalog in the same change (Task 10).

## Review Focus

1. A member who was removed (`removed_at` set) must never be messaged. (Task 4 test.)
2. An org message must never appear in the public announcements feed, even though `target_apps` could match. (Task 5 test.)
3. The old broadcast body (no `audience`) must still parse and send. (Task 2 test.)
4. A template or message containing an unknown placeholder (`{{name}}`, `{first_name}`) must be rejected, not sent raw. (Task 2 test.)
5. An org with no eligible recipient (all removed, or no admin under "owners & admins") must not fail the send. It counts as zero people. (Task 4 and 5 tests.)
6. A user with no first name or no email still gets the other channels. (Task 5 test.)

---

### Task 1: Branch, schema and migration

**Files:**
- Modify: `apps/web/prisma/schema.prisma` (`AnnouncementBroadcast` at ~line 178; add `AnnouncementTemplate`)
- Create: `apps/web/prisma/migrations/20261206000000_announcement_outreach/migration.sql`

**Interfaces:**
- Produces: Prisma models/fields used by Tasks 4–8: `prisma.announcementTemplate`; on `AnnouncementBroadcast`: `audience`, `org_ids`, `member_scope`, `channels`, `template_id`, `email_subject`, `email_body`, `email_sent_count`, `email_failed_count`.

- [ ] **Step 1: Create the branch and commit the spec and this plan**

```bash
cd "C:/Users/victo/Documents/GitHub/AdmobiHQ"
git checkout -b feat/advertiser-outreach
git add docs/superpowers/specs/2026-12-06-advertiser-outreach-announcements-design.md docs/superpowers/plans/2026-12-06-advertiser-outreach-announcements.md
git commit -m "docs: advertiser outreach via announcements spec and plan"
```

- [ ] **Step 2: Add the model and fields to `schema.prisma`**

`AnnouncementTemplate` (`@@map("announcement_templates")`): `id Int @id @default(autoincrement())`, `key String @unique`, `name String`, `intent String`, `title String`, `body String`, `email_subject String`, `email_body String`, `default_channels String[] @default([])`, `archived_at DateTime?`, `created_by_email String`, `updated_by_email String`, `created_at DateTime @default(now())`, `updated_at DateTime @updatedAt`, `broadcasts AnnouncementBroadcast[]`.

On `AnnouncementBroadcast`, add: `audience String @default("apps")`, `org_ids Int[] @default([])`, `member_scope String?`, `channels String[] @default([])`, `template_id Int?` + relation `template AnnouncementTemplate? @relation(fields: [template_id], references: [id], onDelete: SetNull)`, `email_subject String?`, `email_body String?`, `email_sent_count Int @default(0)`, `email_failed_count Int @default(0)`. Add `@@index([audience])`.

- [ ] **Step 3: Write `migration.sql`** (additive: `CREATE TABLE "announcement_templates"`, the `ALTER TABLE "announcement_broadcasts" ADD COLUMN …` statements, FK with `ON DELETE SET NULL`, index) and seed these five rows with `INSERT … ON CONFLICT ("key") DO NOTHING` (`created_by_email`/`updated_by_email` = `'system'`, `default_channels` = `{in_app,push,email}`). Copy exactly (apostrophes doubled in SQL):

| key / name / intent | title | body | email_subject |
|-|-|-|-|
| `dormant_checkin` / Dormant check-in / `dormant` | We miss you, {{first_name}} | It's been a while since {{org_name}} ran a campaign. Anything in the way? Reply and we'll help. | Is something getting in the way, {{first_name}}? |
| `short_of_funds` / Short of funds / `short_of_funds` | Top up to keep {{org_name}} running | Your campaign budgets are higher than your wallet balance, so they may pause. Top up, or reply if you need a hand. | Your Admobi balance is short |
| `rejected_repeatedly` / Rejected repeatedly / `rejected_repeatedly` | Let's get your campaign approved | A few of {{org_name}}'s campaigns have been sent back. Reply and we'll walk you through what to change. | Help getting your campaign approved |
| `spend_down` / Spend down / `spend_down` | Is everything OK, {{first_name}}? | {{org_name}}'s spend has dropped recently. If something isn't working, tell us and we'll help. | Checking in on {{org_name}}'s campaigns |
| `general_help` / Need a hand? / `general` | Need a hand, {{first_name}}? | We're here if you have questions about your campaigns or account. Reply to this message anytime. | We're here to help |

Each `email_body` is: `Hi {{first_name}},` blank line, one or two sentences expanding the body for that intent (same facts as the push body, plus "just reply to this email and we'll help you sort it out"), blank line, `The Admobi team`. Paragraphs are separated by a blank line.

- [ ] **Step 4: Apply to the dev DB and regenerate the client**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/web" && npm run db:migrate:deploy && npx prisma generate`
Expected: migration `20261206000000_announcement_outreach` applied; client generated with `announcementTemplate`.

- [ ] **Step 5: Verify the seed**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/web" && npx dotenv -e .env.local -- prisma db execute --stdin <<< "select count(*) from announcement_templates;"`
Expected: succeeds. (If `db execute` prints nothing, confirm the five rows in the Task 6 test instead.)

- [ ] **Step 6: Commit**

```bash
git add apps/web/prisma/schema.prisma apps/web/prisma/migrations/20261206000000_announcement_outreach
git commit -m "feat(db): announcement templates and org-targeted broadcast fields"
```

- [ ] **Step 7 (human, before merge): run `npm run db:migrate:deploy` against prod** (`.env.production.local`, per the prod-env note). Do not run this from the agent.

---

### Task 2: Contracts

**Files:**
- Create: `packages/ops-contracts/src/outreach.ts`, `packages/ops-contracts/src/outreach.test.ts`
- Modify: `packages/ops-contracts/src/index.ts` (export `./outreach`), `packages/ops-contracts/src/types.ts` (`AnnouncementDto`, ~line 364)

**Interfaces:**
- Produces (all exported from `@workspace/ops-contracts`):
  - `OUTREACH_CHANNELS = ["in_app","push","email"] as const`, `OutreachChannel`
  - `OUTREACH_MEMBER_SCOPES = ["owners_admins","everyone"] as const`, `OutreachMemberScope`
  - `OUTREACH_INTENTS = ["dormant","short_of_funds","rejected_repeatedly","spend_down","general"] as const`, `OutreachIntent`
  - `MAX_OUTREACH_ORGS = 500`
  - `findUnknownPlaceholders(text: string): string[]`
  - `orgBroadcastCreateSchema`, `OrgBroadcastCreateInput`
  - `announcementTemplateCreateSchema`, `announcementTemplateUpdateSchema` (all fields optional), `AnnouncementTemplateCreateInput`, `AnnouncementTemplateUpdateInput`
  - `AnnouncementTemplateDto` (all model fields, dates as ISO strings)
  - `OrgBroadcastPreview = { people: number; organizations: number }`
  - `intentForBlockers(blockers: AccountBlocker[]): OutreachIntent`: all equal → that intent (blocker `dormant`→`dormant`, `short_of_funds`→`short_of_funds`, `rejected_repeatedly`→`rejected_repeatedly`, `spend_down`→`spend_down`), empty or mixed → `general`
  - `outreachHref(orgIds: number[], intent: OutreachIntent): string` → `/announcements?orgs=1,2&intent=dormant`; `parseOutreachParams(params: { orgs?: string; intent?: string }): { orgIds: number[]; intent: OutreachIntent | null }` (drops non-integers and unknown intents)
- `AccountBlocker` already exists in `advertiser-dashboard.ts`.

- [ ] **Step 1: Write failing tests in `outreach.test.ts`**
  - `findUnknownPlaceholders("Hi {{first_name}} at {{ org_name }}")` → `[]`
  - `findUnknownPlaceholders("Hi {{name}} {first_name}")` → `["{{name}}", "{first_name}"]`
  - `orgBroadcastCreateSchema` accepts `{ org_ids:[1], member_scope:"owners_admins", channels:["in_app"], title:"t", body:"b", category:"announcement" }`
  - rejects: empty `org_ids`; 501 ids; empty `channels`; `channels:["email"]` without `email_subject`/`email_body`; a `title` of 66 chars; a `body` of 179 chars; a title containing `{{name}}`; `category:"brand_new"`
  - **old body still parses**: `broadcastCreateSchema.parse({ title:"t", body:"b", category:"announcement" })` succeeds with `target_apps` `["customer-mobile"]`
  - `intentForBlockers(["dormant","dormant"])` → `"dormant"`; `(["dormant","spend_down"])` → `"general"`; `([])` → `"general"`
  - `parseOutreachParams({ orgs:"3,x,5", intent:"bogus" })` → `{ orgIds:[3,5], intent:null }`; `outreachHref([1,2],"dormant")` → `/announcements?orgs=1,2&intent=dormant`

- [ ] **Step 2: Run to verify failure**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/packages/ops-contracts" && npx vitest run src/outreach.test.ts`
Expected: FAIL (module `./outreach` not found).

- [ ] **Step 3: Implement `outreach.ts`** per the Interfaces block. `findUnknownPlaceholders` matches both `{{ … }}` tags and single-brace `{word}` tokens, and allows only `first_name` and `org_name` (whitespace inside the braces allowed), returning offenders in order of appearance. Wire it into the schemas with `.refine` on `title`, `body`, `email_subject`, `email_body` (error message names the offending token). Use `ANNOUNCEMENT_CATEGORIES` from `./enums` for `category`. Template schemas cap `title` 65, `body` 178, `email_subject` 150, `email_body` 5000, `name` 80, `key` as a lowercase slug `/^[a-z0-9_]+$/` on create only.

- [ ] **Step 4: Extend `AnnouncementDto`** with optional `audience?: string`, `org_ids?: number[]`, `member_scope?: string | null`, `channels?: string[]`, `email_sent_count?: number`, `email_failed_count?: number`. Export `./outreach` from `index.ts`.

- [ ] **Step 5: Run to verify pass**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/packages/ops-contracts" && npx vitest run`
Expected: all PASS (existing tests included).

- [ ] **Step 6: Commit**

```bash
git add packages/ops-contracts/src/outreach.ts packages/ops-contracts/src/outreach.test.ts packages/ops-contracts/src/index.ts packages/ops-contracts/src/types.ts
git commit -m "feat(contracts): org outreach and announcement template schemas"
```

---

### Task 3: Email sending, reply-to and the outreach template

**Files:**
- Modify: `apps/api/lib/email/config.ts` (add `getSupportEmail()`), `apps/api/lib/email/send-email.ts`
- Create: `apps/api/lib/email/templates/OutreachMessage.tsx`, `apps/api/lib/email/outreach-email.test.tsx`

**Interfaces:**
- Produces:
  - `getSupportEmail(): string` → `SUPPORT_EMAIL` env trimmed, else `"support@admobihq.com"`
  - `sendEmail(to, subject, html, options)`: `options` gains `replyTo?: string`; sent to Resend as `reply_to`. Existing callers unchanged.
  - `sendEmailBatch(messages: { to: string; subject: string; html: string }[], options?: { replyTo?: string }): Promise<{ sent: number; failed: number }>`: POSTs chunks of 100 to `https://api.resend.com/emails/batch` (each item `{ from, to: [resolved address], subject, html, reply_to }`), applies `resolveRecipients` to each `to` (so the dev redirect works), counts a failed chunk as all-failed, never throws.
  - `OutreachMessage` props `{ orgName: string; body: string }` (body = paragraphs separated by blank lines). Renders each paragraph as an `emailStyles.paragraph` `Text`, then a divider and the footer line "You're receiving this as an owner or admin of {orgName} on Admobi. Reply to this email and our team will get back to you."

- [ ] **Step 1: Write failing tests** in `outreach-email.test.tsx` (mirror `campaign-emails.test.tsx` for render style): rendering `OutreachMessage` with `body:"Hi Ann,\n\nWe can help.\n\nThe Admobi team"` yields html containing three paragraphs and the footer with the org name. With `fetch` mocked: `sendEmailBatch` of 250 messages makes exactly 3 requests (100/100/50) to the batch URL with `reply_to: "support@admobihq.com"` and returns `{ sent: 250, failed: 0 }`; when the second response is `ok:false`, returns `{ sent: 200, failed: 50 }` and does not throw. `sendEmail(..., { replyTo })` includes `reply_to` in the body.

- [ ] **Step 2: Run to verify failure**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run lib/email/outreach-email.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** the interfaces above, following the style of `AdvertiserOrgInvite.tsx` and the existing `fetch` call in `send-email.ts`.

- [ ] **Step 4: Run to verify pass**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run lib/email`
Expected: PASS, including the existing `campaign-emails.test.tsx`.

- [ ] **Step 5: Commit**

```bash
git add apps/api/lib/email/config.ts apps/api/lib/email/send-email.ts apps/api/lib/email/templates/OutreachMessage.tsx apps/api/lib/email/outreach-email.test.tsx
git commit -m "feat(email): reply-to, batch sending and outreach template"
```

---

### Task 4: Recipient and contact resolution

**Files:**
- Create: `apps/api/lib/push/org-recipients.ts`, `apps/api/lib/push/org-recipients.test.ts`, `apps/api/lib/push/customer-contacts.ts`

**Interfaces:**
- Produces:
  - `type OrgRecipient = { clerkUserId: string; orgId: number }`
  - `resolveOrgRecipients(orgIds: number[], scope: OutreachMemberScope): Promise<OrgRecipient[]>`: active members of those orgs; `owners_admins` → `is_owner` or `role.name === "Admin"`.
  - `resolveCustomerContacts(clerkUserIds: string[]): Promise<Map<string, { firstName?: string; email?: string }>>`: batches of 100 via `customerClerkClient.users.getUserList`, `email` = primary email address, never throws (a failed batch leaves those ids absent), same pattern as `resolveFirstNames` in `recipient-names.ts`.

- [ ] **Step 1: Write the failing DB test** (`describe.skipIf(!databaseUrl)`, same Prisma setup and tag-cleanup pattern as `apps/api/app/v1/notifications/route.test.ts`). Create two orgs and members: org A has an owner, an "Admin"-role member, a plain "Member"-role member, and a removed Admin; org B has only a plain member. Assert: `owners_admins` on `[A,B]` returns exactly the owner and the Admin (no removed, no plain member, nothing for B); `everyone` returns owner, Admin and the plain member of A plus B's member (not the removed one); `[]` returns `[]`. Use the seeded starter role rows (`org_id` null, name "Admin"/"Member"), creating them in the test only if absent.

- [ ] **Step 2: Run to verify failure**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run lib/push/org-recipients.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement both files.**

- [ ] **Step 4: Run to verify pass**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run lib/push/org-recipients.test.ts`
Expected: PASS (or skipped with no DB; run against the dev DB before moving on).

- [ ] **Step 5: Commit**

```bash
git add apps/api/lib/push/org-recipients.ts apps/api/lib/push/org-recipients.test.ts apps/api/lib/push/customer-contacts.ts
git commit -m "feat(push): resolve org owner/admin recipients and Clerk contacts"
```

---

### Task 5: `broadcastToOrgs`, routes, and the public-feed guard

**Files:**
- Create: `apps/api/lib/push/broadcast-orgs.ts`, `apps/api/lib/push/broadcast-orgs.test.ts`, `apps/api/app/v1/notifications/broadcast-orgs/route.ts`, `apps/api/app/v1/notifications/broadcast-orgs/preview/route.ts`, `apps/api/app/v1/notifications/broadcast-orgs/orgs/route.ts`
- Modify: `apps/api/app/v1/public/announcements/route.ts` (add `audience: "apps"` to the `where`), `apps/api/lib/route-catalog.ts` (a note for each new route)

**Interfaces:**
- Consumes: `orgBroadcastCreateSchema`/`OrgBroadcastCreateInput` (Task 2); `resolveOrgRecipients`, `resolveCustomerContacts` (Task 4); `sendEmailBatch`, `OutreachMessage`, `renderTemplate` (Task 3); existing `sendExpoPushMessages`, `recordPushTickets`, `renderAnnouncementTemplate`, `BroadcastSender`.
- Produces:
  - `previewOrgBroadcast(orgIds: number[], scope: OutreachMemberScope): Promise<OrgBroadcastPreview>`
  - `broadcastToOrgs(input: OrgBroadcastCreateInput, sender: BroadcastSender): Promise<AnnouncementBroadcast>`
  - `POST /v1/notifications/broadcast-orgs` (`maxDuration = 300`), `POST …/broadcast-orgs/preview` → `OrgBroadcastPreview`, `GET …/broadcast-orgs/orgs?q=&ids=` → `{ items: { id: number; name: string }[] }` (≤20; `ids` is a comma list that wins over `q`). All gated by `requireOpsPermission("announcements")` / `requireOpsPermissionAccess`, in the style of `notifications/broadcast/route.ts` (no cron-secret path).

`broadcastToOrgs` behaviour, in order:
1. Resolve recipients; load org names by `org_id`; resolve contacts for all recipient ids.
2. Create the `AnnouncementBroadcast` with `audience:"orgs"`, `target_apps:[]`, `org_ids`, `member_scope`, `channels`, `template_id`, `email_subject`, `email_body`, `title`, `body`, `category`, `target_count = recipients.length`, sender fields.
3. For each recipient, render title/body (and email subject/body) with `renderAnnouncementTemplate` using that person's first name and their org's name.
4. If `in_app` or `push` is selected, write `AnnouncementDelivery` rows for `customer-mobile`; if `in_app`, also for `customer-web`.
5. If `push` is selected, send to each recipient's `CustomerPushToken`s through `sendExpoPushMessages` (`data: { type: "announcement", category }`), record tickets via `recordPushTickets({ audience: "customer", … })`, delete invalid tokens as the existing path does.
6. If `email` is selected, render `OutreachMessage` per recipient with a known email and send via `sendEmailBatch(..., { replyTo: getSupportEmail() })`; store `email_sent_count`/`email_failed_count`.
7. Status mirrors the existing logic (`sending` when push was queued, `failed` when every attempted channel produced nothing, else `sent`). Zero recipients → status `sent`, no sends.

- [ ] **Step 1: Write failing tests in `broadcast-orgs.test.ts`.** Mock `sendExpoPushMessages`, `sendEmailBatch`, `resolveCustomerContacts` and `recordPushTickets`; use the real dev DB as in Task 4 (`skipIf`), creating orgs, members, and `CustomerPushToken` rows tagged for cleanup.
  - owners_admins + `["in_app","push","email"]` for one org with an owner and a plain member: one `customer-web` and one `customer-mobile` delivery for the owner only; Expo called with the owner's tokens only; `sendEmailBatch` called once with one message whose subject/html contain the owner's first name and the org name; the broadcast row has `audience:"orgs"`, `target_apps:[]`, `target_count:1`, `email_sent_count:1`.
  - `["in_app"]` only: no Expo call, no email call, both delivery rows written.
  - `["push"]` only: a `customer-mobile` delivery row exists, no `customer-web` row.
  - Recipient with no email still gets in-app/push; the email batch excludes them.
  - Recipient with no first name: rendered title is `"We miss you"`-style clean text, with no `{{` anywhere.
  - Org with no eligible recipient: `target_count 0`, status `sent`, nothing sent, no throw.
  - Anonymous tokens (`clerk_user_id: null`) in the table are never passed to Expo.
  - **Public feed**: insert a broadcast with `audience:"orgs"` and `target_apps:["customer-mobile"]`; `GET /v1/public/announcements?app=customer-mobile` does not return it, and still returns a normal `apps` row. (Put this one in `apps/api/app/v1/public/announcements/route.test.ts`.)
  - Route test for `broadcast-orgs` POST: 400 on an unknown placeholder; 200 and a body with `id` on a valid request (permission mocked like `notifications/route.test.ts`).

- [ ] **Step 2: Run to verify failure**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run lib/push/broadcast-orgs.test.ts app/v1/public/announcements`
Expected: FAIL.

- [ ] **Step 3: Implement `broadcast-orgs.ts`, the three routes, the public-feed filter and the route-catalog notes.** Audit each send in the route with `auditFromOpsUser` (`action: "broadcast"`, `entity_type: "announcement"`, summary `Messaged N people in M organizations via in-app, push, email` listing the channels used). Notes to add in `route-catalog.ts`: `/v1/notifications/broadcast-orgs` "Message chosen advertiser organizations by in-app, push and email", `…/preview` "Count the people an org message would reach", `…/orgs` "Search organizations for an org message".

- [ ] **Step 4: Run to verify pass**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run lib/push app/v1/public/announcements app/v1/notifications lib/route-catalog.test.ts`
Expected: PASS (existing notification and catalog tests included).

- [ ] **Step 5: Commit**

```bash
git add apps/api/lib/push/broadcast-orgs.ts apps/api/lib/push/broadcast-orgs.test.ts apps/api/app/v1/notifications/broadcast-orgs apps/api/app/v1/public/announcements apps/api/lib/route-catalog.ts
git commit -m "feat(api): message advertiser organizations from announcements"
```

---

### Task 6: Template API and client

**Files:**
- Create: `apps/api/app/v1/ops/announcement-templates/route.ts`, `apps/api/app/v1/ops/announcement-templates/[id]/route.ts`, `apps/api/app/v1/ops/announcement-templates/route.test.ts`
- Modify: `apps/api/lib/route-catalog.ts`, `packages/ops-api-client/src/index.ts` (type block ~line 189, implementation ~line 569)

**Interfaces:**
- Consumes: `announcementTemplateCreateSchema`/`UpdateSchema`, `AnnouncementTemplateDto` (Task 2).
- Produces:
  - `GET /v1/ops/announcement-templates?includeArchived=1` → `{ items: AnnouncementTemplateDto[] }` (active only by default, ordered by name); `POST` → `AnnouncementTemplateDto` (409 with a clear message on a duplicate `key`); `PATCH /[id]` → updated DTO; `DELETE /[id]` → `{ success: true }`, sets `archived_at` (idempotent). All need the `announcements` permission, stamp `created_by_email`/`updated_by_email` from the session, and are audited (`entity_type: "announcement_template"`).
  - `OpsClient.notifications.broadcastOrgs(body: OrgBroadcastCreateInput): Promise<AnnouncementDto>`, `.previewOrgBroadcast(body: Pick<OrgBroadcastCreateInput,"org_ids"|"member_scope">): Promise<OrgBroadcastPreview>`, `.searchOrgs(params: { q?: string; ids?: number[] }): Promise<{ items: { id: number; name: string }[] }>`
  - `OpsClient.announcementTemplates.list(params?: { includeArchived?: boolean })`, `.create(body)`, `.update(id: number, body)`, `.archive(id: number)`

- [ ] **Step 1: Write failing route tests** (DB, `skipIf`, permission mocked as in `notifications/route.test.ts`): the five seeded templates are listed; create then list shows it; creating a duplicate `key` → 409; PATCH changes `title`; PATCH with `{{nope}}` in `body` → 400; DELETE hides it from the default list and shows it with `includeArchived=1`.

- [ ] **Step 2: Run to verify failure**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run app/v1/ops/announcement-templates`
Expected: FAIL.

- [ ] **Step 3: Implement the routes and client methods;** add catalog notes (`"List or create announcement templates"`, `"Edit or archive an announcement template"`).

- [ ] **Step 4: Run to verify pass**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run app/v1/ops lib/route-catalog.test.ts && cd ../../packages/ops-api-client && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/app/v1/ops/announcement-templates apps/api/lib/route-catalog.ts packages/ops-api-client/src/index.ts
git commit -m "feat(api): announcement template CRUD and client methods"
```

---

### Task 7: Ops Templates tab

**Files:**
- Create: `apps/ops/app/(dashboard)/announcements/announcement-templates-panel.tsx`, `apps/ops/app/(dashboard)/announcements/announcement-template-dialog.tsx`
- Modify: `apps/ops/lib/queries/entities.ts` (add `listAnnouncementTemplates(): Promise<AnnouncementTemplateDto[]>` using prisma directly, like `listAnnouncementBroadcasts` there), `apps/ops/app/(dashboard)/announcements/page.tsx` (fetch templates, pass down), `apps/ops/app/(dashboard)/announcements/announcements-view.tsx` (History | Templates switch, reusing `DashboardTabs`)

**Interfaces:**
- Consumes: `useOpsClient()` (`apps/ops/lib/ops-client.ts`), `client.announcementTemplates.*` (Task 6), `renderAnnouncementTemplate`, `findUnknownPlaceholders`.
- Produces: `AnnouncementTemplatesPanel({ initial }: { initial: AnnouncementTemplateDto[] })`; `AnnouncementsView` gains a `templates: AnnouncementTemplateDto[]` prop. The panel is a table (name, intent, channels, last edited) with New / Edit / Archive. The dialog edits name, key (create only), intent, title, body, email subject, email body, default channels, and shows a live preview rendered with sample values (first name "Amina", org "Sunrise Foods"), the character counters against 65/178, and an inline error when `findUnknownPlaceholders` finds anything. Archive asks for confirmation. Mutations via `useMutation` plus `useQueryClient` invalidation, with `toast` and `formatApiError`, matching `announcements-view.tsx`.

- [ ] **Step 1: Implement** the query, panel, dialog and the tab switch. Only users who reached the page have the `announcements` permission, so no extra gate.

- [ ] **Step 2: Typecheck and lint**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/ops" && npx tsc --noEmit && npx eslint "app/(dashboard)/announcements" lib/queries/entities.ts`
Expected: no errors.

- [ ] **Step 3: Check it in the browser** (dev server, `/announcements`): Templates tab lists the five seeded templates; create, edit, archive each work; a body with `{{name}}` shows the inline error and Save is disabled; counters turn red past the limit. Report anything not checked.

- [ ] **Step 4: Commit**

```bash
git add "apps/ops/app/(dashboard)/announcements" apps/ops/lib/queries/entities.ts
git commit -m "feat(ops): announcement templates tab"
```

---

### Task 8: Composer, Organizations audience

**Files:**
- Create: `apps/ops/app/(dashboard)/announcements/org-audience-fields.tsx`
- Modify: `apps/ops/app/(dashboard)/announcements/announcement-form-dialog.tsx`, `announcements-view.tsx` (pass `templates`, `initialOrgIds`, `initialIntent`; open the dialog automatically when `initialOrgIds` is non-empty), `page.tsx` (read `searchParams` via `parseOutreachParams`, pass through), and the history table columns in `announcements-view.tsx`

**Interfaces:**
- Consumes: `parseOutreachParams`, `orgBroadcastCreateSchema`, `OUTREACH_CHANNELS` (Task 2); `client.notifications.broadcastOrgs/previewOrgBroadcast/searchOrgs` (Task 6); `templates` prop (Task 7).
- Produces: `OrgAudienceFields` taking `{ value: OrgAudienceState; onChange(next: OrgAudienceState): void; templates: AnnouncementTemplateDto[] }` where `OrgAudienceState = { orgs: { id: number; name: string }[]; scope: OutreachMemberScope; channels: OutreachChannel[]; templateId: number | null; emailSubject: string; emailBody: string }`. It renders: searchable multi-select of orgs (`searchOrgs`, debounced with `useDebouncedValue`), Recipients radio (Owners & admins / Everyone), Channels checkboxes, and the Template picker (Custom + active templates; choosing one fills title, body, email subject/body and default channels in the parent, all still editable). The email subject/body inputs show only when Email is ticked. The dialog gets an **Audience** switch (Apps | Organizations); Organizations hides the app checkboxes and the image upload.
- Behaviour: the send button reads "Send to {people} people in {organizations} organizations" from `previewOrgBroadcast` (debounced) and is disabled while the preview is loading, when no org is chosen, when no channel is chosen, or when any field has an unknown placeholder; Review & send opens the same confirm step as today. With `initialOrgIds`, names are hydrated via `searchOrgs({ ids })`, Organizations is preselected, and the template whose `intent` equals `initialIntent` is applied (Custom when null). History rows for org sends show "{n} organizations · owners & admins|everyone" in the audience column and the email sent/failed counts in the detail dialog.

- [ ] **Step 1: Implement** `org-audience-fields.tsx` and the dialog/view/page changes.

- [ ] **Step 2: Typecheck and lint**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/ops" && npx tsc --noEmit && npx eslint "app/(dashboard)/announcements"`
Expected: no errors.

- [ ] **Step 3: Check it in the browser** with a dev org that has an owner whose email you control: (a) open `/announcements?orgs=<id>&intent=dormant`: composer opens on Organizations with the org and the Dormant check-in template filled; (b) switching to Everyone changes the people count; (c) send with In-app + Email: the in-app notice appears in that owner's customer web bell, the email arrives with the first name and org name filled in, and replying goes to support@admobihq.com; (d) the history row shows the org audience and email counts; (e) the old **Apps** audience still sends as before (preview only if no safe test target). Report which of these were actually exercised.

- [ ] **Step 4: Commit**

```bash
git add "apps/ops/app/(dashboard)/announcements"
git commit -m "feat(ops): message organizations from the announcement composer"
```

---

### Task 9: Advertisers dashboard actions

**Files:**
- Modify: `apps/ops/components/dashboards/advertisers-dashboard.tsx`, `apps/ops/app/(dashboard)/dashboards/advertisers/page.tsx`

**Interfaces:**
- Consumes: `outreachHref`, `intentForBlockers` (Task 2); `has("announcements")` from `openDashboard` (`apps/ops/lib/dashboard-access.ts`).
- Produces: `AdvertisersDashboard` gains `canMessage: boolean`. When true: a leading checkbox column (local `useState<Set<number>>` of org ids; shared UI and `useRowSelection` are untouched), the card's `toolbar` shows "Message {n} accounts" (disabled at 0; links to `outreachHref(ids, intentForBlockers(blockers of the selected rows))`), and each row gets a **Message** link button to `outreachHref([row.orgId], intentForBlockers([row.blocker]))`. When false, neither appears. Selection resets when `data.atRisk` changes.

- [ ] **Step 1: Implement** and pass `canMessage={has("announcements")}` from the page.

- [ ] **Step 2: Typecheck and lint**

Run: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/ops" && npx tsc --noEmit && npx eslint components/dashboards/advertisers-dashboard.tsx "app/(dashboard)/dashboards/advertisers"`
Expected: no errors.

- [ ] **Step 3: Check it in the browser:** `/dashboards/advertisers` as an admin shows the checkboxes and Message buttons; a Dormant row's button opens the composer with Dormant check-in; selecting a dormant and a spend-down row opens it with General; as an ops user without `announcements` neither control renders. Report what was exercised.

- [ ] **Step 4: Commit**

```bash
git add apps/ops/components/dashboards/advertisers-dashboard.tsx "apps/ops/app/(dashboard)/dashboards/advertisers/page.tsx"
git commit -m "feat(ops): message at-risk accounts from the advertisers dashboard"
```

---

### Task 10: Docs, graph and final verification

**Files:**
- Modify: `docs/ops/OPS-ADMIN.md` (Announcements section), and wherever `docs/api` documents notifications (search `docs/api` for "broadcast"; add the three `broadcast-orgs` routes and the template routes there)

- [ ] **Step 1: Update the docs:** org audience, owners & admins vs Everyone, channels, templates and placeholders (`{{first_name}}`, `{{org_name}}`), the dashboard entry points, replies landing at support@admobihq.com, the 500-org cap, and that org messages never appear in the public feed.

- [ ] **Step 2: Full verification**

Run, each from an uppercase-`C:` path: `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ/apps/api" && npx vitest run && npx tsc --noEmit`, then the same in `packages/ops-contracts`, then `cd ../../apps/ops && npx tsc --noEmit && npx eslint .`
Expected: all green. Report any test that was skipped for lack of a DB.

- [ ] **Step 3: Refresh the graph:** `cd "C:/Users/victo/Documents/GitHub/AdmobiHQ" && graphify update .`

- [ ] **Step 4: Commit**

```bash
git add docs/ops/OPS-ADMIN.md docs/api
git commit -m "docs: advertiser outreach, templates and org broadcast routes"
```

- [ ] **Step 5 (human): before merging,** run the prod migration (Task 1 Step 7) and add `SUPPORT_EMAIL` to the API's Vercel env only if a different address than the default is wanted.
