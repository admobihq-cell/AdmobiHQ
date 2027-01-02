# Data protection (Kenya Data Protection Act, 2019)

How Admobi meets the Data Protection Act (DPA) 2019 in code, and the paperwork that sits around it. Engineering reference first; the breach runbook and DPIA draft are at the end.

## Source of truth

`packages/ops-contracts/src/privacy.ts` describes every category of personal data we hold: what it is, why, the lawful basis, how long we keep it, and which processors handle it. Three things read it:

| Reader | What it uses |
|---|---|
| Published policy — `packages/ops-contracts/src/legal.ts`, shown at the website's `/privacy` and in the advertiser app's `/legal/privacy` | `DATA_CATEGORIES`, `DATA_PROCESSORS`, `DATA_RIGHTS`, `ODPC`, `PRIVACY_POLICY_UPDATED` |
| Export PDF "How we process your data" section — `apps/api/lib/privacy/data-export.ts` `processingSection()` | the same constants, filtered to advertiser or driver |
| Retention cron — `apps/api/lib/privacy/purge.ts` | `RETENTION` |

**If you start collecting a new kind of personal data, add it to `DATA_CATEGORIES` in the same change.** Add new third-party services to `DATA_PROCESSORS`, then bump `PRIVACY_POLICY_UPDATED`.

## Right of access — personal data export

Settings → **Your data** (`/settings/data`) in customer-web, driver-web and the advertiser app. The user toggles sections and downloads one PDF, in the invoice letterhead (`BrandHeader`/`BrandPage`), with each section under a numbered black header bar.

| Route | Auth | Sections |
|---|---|---|
| `GET /v1/customer/privacy/export?sections=…` | Customer Clerk JWT | `account, organization, team, campaigns, billing, activity, support, notifications, processing` |
| `GET /v1/driver/privacy/export?sections=…` | Driver Clerk JWT | `account, application, documents, payouts, safety, support, notifications, processing` |

- `sections` is checked against the allowlists `CUSTOMER_EXPORT_SECTIONS` / `DRIVER_EXPORT_SECTIONS`. Unknown names are dropped; an empty list means everything.
- Org-level advertiser sections need the same permission as the screen that shows the same data: `campaigns` → `reports:read`, `billing` → `billing:read`, `activity` → `activity:read`. A section the caller lacks permission for is silently left out, and the UI disables its toggle.
- "Team" means **what the caller did**: invitations they sent, their own admin requests, report links they made, whether they are on a report list, and their saved views. Not the whole roster.
- **Bans, suspensions and warnings** are in "Account", with the message that was written for the person. An organization's suspension is in "Organization". Warnings to the organization are there too, for owners and people with `org:manage`, who were sent them.
- **Billing** lists each payment with the invoice it paid, and the reason a quote was declined. "Support" has the caller's campaign feedback, and "Notifications" has their choices and the emails and phone alerts on record.
- Limited to 5 per 10 minutes per user. The response is sent with `Cache-Control: private, no-store`.

**Leak rules** (enforced in `data-export.ts`; keep them when adding a section):
- Scope every query by the caller's own Clerk user id or org id.
- Support threads go through `toPublicCase`/`toPublicMessage` and filter `internal_note: false`. SOS threads filter `internal_note` too.
- Activity goes through `advertiserActivityWhere` + `toAdvertiserActivityItems`, never raw `audit_events`.
- Never include an ops staff email (`reviewed_by_email`, `assigned_to_email`, `author_email`, `initiated_by_email`, …).
- **What staff wrote privately stays out:** the private reason for a restriction, account notes and support or SOS team notes. What was sent to the person goes in, including warnings.
- **A payout hold is left out**, because telling someone about it could spoil a fraud check. If a driver asks for everything we hold, answer that part by hand.
- Never include a `cloudinary_public_id`. Documents are listed by type, filename and date.
- The template runs every string through `latin1()`. The PDF font throws on anything outside Latin-1.

## Security on export and deletion

Both export routes, both account-deletion routes and `POST /v1/customer/org/delete-organization` add these checks on top of the signed-in session (the org route has the identity check and typed `DELETE`):

1. **Identity check before acting (step-up).** `requireRecentVerification` (`apps/api/lib/privacy/recent-verification.ts`) reads Clerk's `fva` session claim and refuses with Clerk's reverification `403` unless the user confirmed their identity in the last 10 minutes (Clerk's "strict" level: the second factor if they have one, otherwise password or emailed code). In the web apps, `useVerifiedPrivacyRequest` (`lib/privacy-request.ts` in customer-web and driver-web) wraps the call in Clerk's `useReverification`. Clerk opens its own verify dialog, then the request retries. Closing the dialog cancels quietly. A driver changing where their payouts go (`PATCH /v1/driver/payout-details`) passes the same check.
2. **Type DELETE to confirm.** The delete-account dialogs keep the button disabled until the user types `DELETE`. The dialog closes before the request so Clerk's verify dialog can take focus; errors show as a toast.
3. **Email after the fact.** `notifyPrivacyActivity` (template `PrivacyActivity`) emails the account address after every download (listing the sections) and every account deletion, saying to reply straight away if it wasn't them. Deleting an organization instead emails every active member (`notifyOrgDeleted`, template `OrgDeleted`): who deleted it, when, and what they lose and keep. Pending invitees aren't emailed. A failed email never fails the action.
4. **Audit log.** Downloads write an `export` audit event (`advertiser_member` / `driver_profile`, with the account email as `actor_email` and the section titles in `metadata.sections`), and deletions write a `delete` event as before.
5. **Download history.** Settings → Your data lists the user's own last 5 downloads (date and time, who, which sections) from `GET /v1/{customer,driver}/privacy/exports` (`lib/privacy/export-history.ts`), so someone can spot a download they didn't make. It reads those audit rows scoped to the caller as both subject and actor. Rows from before 2026-12-19 carry their sections only in the summary, which is parsed; early driver rows have no email and show "you".

Rate limits still apply on top: 5 downloads and 3 deletion attempts per 10 minutes per user.

The advertiser and driver phone apps call these routes too. The phone SDK has no verify dialog, so `useIdentityCheck` (`components/settings/identity-check.tsx`, the same file in each app) asks for the same thing first: the second factor (authenticator app, text message or backup code) if they have one, otherwise the emailed code. It then sends the request with a fresh token. Passkeys aren't supported there.

## Right to erasure — account deletion

| Route | Who | What happens |
|---|---|---|
| `DELETE /v1/customer/privacy/account` | Advertiser (identity-only auth, so a removed member can still delete) | `409` if they are the only owner of an org that still has anything in it; an empty one is retired with the account. Otherwise soft-removes the membership and deletes their push tokens, notifications, announcement deliveries, media stars and admin requests. Unlinks the `customers` support row (clears name and phone). Writes an audit event, then deletes the Clerk user. Campaigns, billing and org support threads stay with the org. |
| `DELETE /v1/driver/privacy/account` | Driver | `409` while any payout is unpaid (`pending`, `processing`, `failed` or `reversed`). Destroys every document in Cloudinary. If Cloudinary doesn't confirm a file is gone, it returns `503` and nothing else changes, so the driver can retry. A profile **with** payout history is kept as a stub: `full_name` and `kra_pin` only, `status: "deleted"`, `clerk_user_id: "deleted:<id>"`, so the payouts stay valid tax records. A profile with no payouts is deleted outright. Also deletes their notifications, push tokens, announcement deliveries and support cases, and clears their email from the activity log, then the Clerk user. Push tickets, which hold a copy of the token, go after 30 days (`lib/push/receipts.ts`). Safety incidents stay until the retention cron scrubs them. |

Both routes are limited to 3 per 10 minutes per user. They delete the Clerk user **last**, so a failure part-way leaves the person able to retry. customer-web's "Delete account" button calls the API, not `user.delete()`.

**Deletion requests that aren't self-serve** arrive as support cases with category `privacy` (Help & contact → Request data deletion, which pre-fills `?category=privacy&subject=Data deletion request`). Ops handles them by hand: confirm identity from the account the case came from, delete or anonymize, and reply on the thread. Don't touch the financial records listed below.

**Deleting an organization** (`POST /v1/customer/org/delete-organization`, and the "leave and join" path of invite acceptance) **retires** the org rather than removing the row. `retireOrg` in `apps/api/lib/advertiser/advertiser-org.ts` removes every member, invitation, role, admin request, media folder and unused media file, clears `billing_email` and `tax_pin`, and sets `advertiser_orgs.deleted_at`. The org's name stays. A company name isn't personal data, and keeping the row means campaigns, payments, refunds, invoices and support threads keep pointing at a named account. Before this, payments' `ON DELETE RESTRICT` made any org that had ever paid impossible to delete. Retired orgs are left out of the announcement and new-billing-document pickers, and ops doesn't flag their missing billing details. An org can't be deleted while it has campaigns in review or running, wallet money, a refund in progress, or a checkout opened in the last hour that may still be paid (see AUTH.md). Money that lands on a deleted org anyway alerts ops to refund it. A driver can't delete their account while any payout is unpaid (`pending`, `processing`, `failed` or `reversed`): deletion would wipe the payout details ops needs to pay them.

### "Former" labels on history

History is never deleted with its owner, so every screen labels who it *was* instead of showing a blank. The wording lives in `FORMER_LABEL` / `formerName` / `orgDisplayName` in `packages/ops-contracts/src/former.ts`; ops raw SQL mirrors it with `orgLabelSql` / `driverLabelSql` in `apps/ops/lib/queries/finance-constants.ts`.

| Scenario | Label |
|---|---|
| Org retired (has `deleted_at`) | "Java House (former advertiser)" |
| Record whose org link was cleared before retiring existed | "Former advertiser" |
| Advertiser who deleted their account (Clerk has no such user) | "Former team member" |
| Advertiser who left or was removed from the org but still has an account | "Jane (former team member)" — in that org's activity feed, campaign authors and media uploaders |
| Driver who deleted their account | Payouts and the finance attention list: "Jane Doe (former driver)" (profile `status: "deleted"`); their SOS incidents get the same suffix written into `driver_name` at deletion |
| Ops user no longer on the team | "jane@admobihq.com (former staff)" — activity log, campaign board reviewer, support assignee (`useStaffLabel` in `apps/ops/lib/use-staff-label.ts`) |

A Clerk lookup that *fails* stays blank; only a successful lookup that comes back without the user counts as "former".

### What deletion leaves behind

Both deletion routes share `erasePersonRows` (`lib/privacy/person-rows.ts`), which runs in the same transaction as the rest.

| Data | On deletion | Why |
|---|---|---|
| Notification choices, saved views, place on a report list | Deleted | Only useful to that person |
| Messages sent (`notification_sends`) | Kept without the person: id and error text removed | The daily jobs read these rows to know what the rest of the team already got |
| Messages to a booking contact without an account | No account to delete. The SHA-256 of their address goes after 90 days, or after the campaign ends if that is later, by the weekly job | It stops the same message going twice |
| Campaign feedback | Unanswered requests deleted. Answers kept without the person | The answer is about the campaign |
| Account notes and warnings | Deleted | About that person only |
| A ban that still stands | **Kept whole**, with the private reason, the message and the SHA-256 of the email and phone | Evidence, and otherwise deleting the account would be a way round the ban. Phone numbers can be guessed from an unkeyed hash, so treat these columns as personal data |
| A suspension or payout hold that still applies | Kept until it is over, with the reason replaced by "They deleted their account." and the message cleared | Nobody is let back in if the sign-in account can't be deleted in the last step |
| Lifted bans and holds, and suspensions lifted or past their date | Deleted | Over |
| Activity lines that name the person ("Banned: driver Jane Doe") | Kept, the name becomes "(deleted account)". A suspension's end date stays | What staff did must stay on record |
| Report links, artwork changes, campaigns | Kept with an opaque Clerk id, shown as "Former team member" | They belong to the organization. Report links stop working when the organization is deleted |
| Which invoice a payment paid, who answered a quote | Kept | Tax record, 5 years |
| Notes and suspensions of an **organization** | Kept with the organization's record | Not about one person |

- **Unsubscribe links do nothing after deletion.** The link still opens, says the emails are off, and saves no row for the old id.
- **Staff records.** Who added a holiday greeting, uploaded a file to the ops Media Manager or deleted one, wrote a note, logged an SOS or lifted a ban is kept as a staff email or name. It is never in a customer's or driver's export. Their stars in the ops Media Manager, saved views and alert settings are deleted when they are removed from the team. Folders hold no name.
- **Activity the person caused** stays, without their email.
- **Still holds an email:** lines that name an invited person ("Invited jane@…", "New link for the invitation to …"), and the line for a support case, which keeps the address typed in its form.

**Never deleted on request:** payments, wallet transactions, invoices/quotes, refunds and payouts. The Tax Procedures Act 2015 s.23 requires keeping them for 5 years (`RETENTION.financialRecordYears`).

## Retention cron

`GET/POST /v1/cron/privacy-retention`, weekly (Sunday 01:00 UTC, `apps/api/vercel.json`), with `CRON_SECRET` or an ops admin JWT. It does six things:

1. **Abandoned driver applications.** Profiles in `draft`/`changes_requested`/`rejected` untouched for `RETENTION.abandonedDriverApplicationMonths` (12) → documents destroyed in Cloudinary and their rows deleted.
2. **Closed safety incidents.** `resolved`/`cancelled` incidents last updated more than `RETENTION.closedSafetyIncidentMonths` (36) months ago → photos destroyed, and GPS coordinates, `driver_phone` and the place given by phone cleared. The name goes too if the caller had no account. What was written in the report and its thread stays.
3. **Unpaid ops bookings.** An organization ops made for a caller who never paid or claimed it, untouched for `RETENTION.unpaidBookingDays` (90) days → files destroyed, booking links deleted, contact details cleared and the organization retired. The emptied rows stay, because old payment attempts point at them.
4. **Blocks that outlived a deleted account.** Once they are lifted or past their date, they are deleted. The row's activity line shows that the account is gone: it reads exactly "… driver (deleted account)" or "… advertiser (deleted account)". A name that only contains those words doesn't count.
5. **Lifted bans.** Lifting a ban clears its email and phone hashes at once. This step clears the ones on bans lifted before that was built.
6. **Messages to people without an account.** After `RETENTION.messageAddressDays` (90) days, and once the campaign has ended, the hash of the address is taken out of `notification_sends`. The row stays. Until then the jobs need it, so that a booking contact isn't written to twice, even if a long campaign is approved again halfway.

Erasure uses `destroyPrivateAssetConfirmed`, not the best-effort `destroyPrivateAsset`. A row is only deleted once Cloudinary reports its file `ok`/`not found`, and a file that fails is retried on the next run.

**It only reports counts until `PRIVACY_RETENTION_ENFORCE=true`** is set on the API project. Deletion is irreversible, so read the first runs' logged counts (`[cron/privacy-retention]`) before turning it on.

## Breach response runbook

DPA s.43: notify the ODPC **within 72 hours** of becoming aware of a breach that risks data subjects. Notify affected people in writing as soon as practicable, unless their identity can't be established.

1. **Contain (hour 0).** Rotate the exposed secret (Infisical → redeploy), revoke Clerk sessions, or take the route offline. Preserve logs: Vercel, Sentry, Neon, Clerk, Cloudinary.
2. **Assess (hours 0–12).**
   - What data was involved? Use the category ids in `privacy.ts`.
   - Whose data, and how many people?
   - Is it still exposed?
   - Was it encrypted, or private-by-URL? Cloudinary `authenticated` assets need a signed URL.
3. **Decide (by hour 24).** Notify unless the breach is unlikely to result in risk to anyone. Record the decision and the reasoning either way.
4. **Notify the ODPC (by hour 72).** Include:
   - the nature of the breach;
   - the categories and approximate numbers of people and records;
   - likely consequences;
   - what was done to contain it;
   - a contact person.
5. **Tell the people affected.** Email from the Admobi domain: what happened, what data, what we did, and what they should do. For drivers, also send an in-app notification.
6. **Write it up.** Record the incident in `docs/shared/` with a timeline, root cause and fixes. Keep a register of every breach, notified or not.

## DPIA (draft)

A data protection impact assessment is required (DPA s.31) because we process identity documents and location data of gig workers at scale. **This is a draft for the owner to complete and sign off.**

| Item | Assessment |
|---|---|
| Processing | Driver onboarding (National ID, KRA PIN, photo, payout account), SOS location and photos, advertiser accounts and billing |
| Necessity | ID and KRA PIN: identity verification and tax compliance on payouts. Location: only while an SOS is open, to send help |
| Risks | Identity theft from leaked ID images. Payout fraud from changed payout details. Tracking drivers' movements. Ops staff over-access |
| Mitigations in place | Private Cloudinary storage served only through an ownership-checked proxy. Changing payout details after approval needs a fresh identity check, tells the driver by email, is flagged to ops for 30 days and clears the payout recipient. No location history table, only the current pin while open. Per-permission ops roles with an audit log. Rate limits. Retention cron. Self-serve export and deletion |
| Residual risks / to do | Data stored outside Kenya (see processors) — confirm DPAs/SCCs with each provider. MFA for ops staff (SECURITY.md §14). |
| Sign-off | _Owner, date_ |

## Open items for the owner

- **Turn on the retention cron.** Until `PRIVACY_RETENTION_ENFORCE=true` is set on the API project, everything the weekly job deletes, which the policy promises, is only counted. Check the first runs' logs, then turn it on.
- **ODPC registration** as data controller (and processor, if applicable). When registered, add the registration number to the privacy page's "Who we are".
- **DPO / privacy contact.** The policy uses `PRIVACY_CONTACT_EMAIL` (`victor@admobihq.com`). Switch it to a role address such as privacy@ if you create one.
- **Legal entity name.** The policy says "Admobi Media", taken from `ADMOBI_COMPANY`. Use the registered company name.
- **Processor agreements.** Confirm each provider in `DATA_PROCESSORS` has data processing terms you've accepted. Confirm the Upstash and Cloudinary regions; the listed regions are assumed.
- **n8n** shares the Neon database and reads leads. If it sends data to any other service, add that service to `DATA_PROCESSORS`.
- **Website enquiries retention** says "until the enquiry is closed". No cron enforces it, so close or delete stale leads in ops periodically.
- **Apply the org-retirement migration** (`20261217000000_advertiser_org_tombstone`, one nullable column) to prod before deploying **any** app built from this schema (api, ops, web): ops raw SQL and every Prisma query without a `select` read `deleted_at`, so they fail without it. Dev already has it (applied 2026-12-17).
