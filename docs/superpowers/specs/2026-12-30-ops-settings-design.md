# Ops settings: control the business and see its health

Date: 2026-12-30 · Status: approved 2026-12-30

## Intent

Settings in the ops console holds one flag (for a feature that isn't built), the
integrations list and the tour replay. It should be where the team controls the
running business and sees whether it is healthy.

Four independent parts, built and shipped in this order:

1. Pause switches
2. System health
3. My alerts
4. Company and billing

## Goals

- Stop payments, payouts, bookings or driver sign-ups in seconds, without a release.
- Know that a scheduled job failed or never ran.
- Each person chooses which alerts reach them.
- Change what quotes and invoices say about Admobi without editing code.
- Each person sees only the settings their role can open.

## Non-goals

- Editing ad prices. They decide what customers are charged, and need price
  history: a separate project.
- Editing technical limits (upload sizes, timeouts, cache times).
- Editing thresholds such as low runway or the SOS target, until someone asks.
- Moving Team and Roles into Settings.
- Building these pages in ops-mobile. My alerts still controls phone alerts.

## Anti-goals

- A pause that hides a button while the API still accepts the action.
- A customer who has paid getting stuck because of a pause.
- An SOS or failed payout that reaches nobody.
- An invoice already sent changing when company details change.
- A secret, or part of one, shown on the health page.

## Approaches

| Decision | Options | Choice |
|---|---|---|
| Where pauses live | Environment variables: need a redeploy. New table: clean, but a second copy of flags. **Two nullable columns on `platform_flags`**: reuses storage, permission and audit. | Reuse flags |
| Where pauses apply | In the apps: older phone versions ignore it. **In the API**: covers every client. | API |
| Job history | External monitor only: another tool to check. **A `job_runs` table**: small, and also shows what each run did. | Table |
| Alert recipients | Shared lists by type: someone must maintain them. **Personal choices plus one shared inbox that always gets everything.** | Personal |
| Company details | Generic key/value settings: untyped. **One typed row**, with today's constants as the fallback. | Typed row |

## Settings frame

```
You        My alerts · Product tour
Business   Company & billing
Platform   Pause switches · Flags · Integrations
Health     Jobs & services
```

- `settingsNavItems` gains `group`, `permission` and `adminOnly`, filtered with the
  existing `canSeeNavItem`. Empty groups are hidden.
- `/settings` opens the first page the person can see. The sidebar link points to
  `/settings`, and is no longer limited to people with the `flags` permission,
  because everyone has My alerts and the tour.
- The Flags page drops its second page-sized title. Its text says changes take about
  15 minutes at most, because several five-minute caches sit one behind another.
- Pages that change shared settings show who last changed them and when.
- Below `lg` the menu stays a sideways-scrolling row, as today.
- Command palette, tour chapters and `docs/ops/OPS-ADMIN.md` are updated with each part.

| Page | Who can open it |
|---|---|
| My alerts, Product tour | Everyone |
| Pause switches, Flags | `flags` |
| Integrations, Company & billing, Health | Admins |

## 1. Pause switches

**Data.** `platform_flags` gains nullable `reason` (staff only) and `message`
(shown to the person refused). `PAUSE_KEYS` is separate from `PLATFORM_FLAG_KEYS`,
so pauses never appear in the Flags list or the public config. `enabled = true`
means paused.

**Enforcement.** One helper, `assertNotPaused(key)`, reads the database directly,
never the public config cache. It throws `PausedError`, which routes return as 409
with the pause message in `error`, the field `jsonError` uses. It must not be a 5xx:
`moneyOutcomeUnknown` reads those as "the money may have been sent". Three places would
otherwise turn it into a generic error and must handle it: `checkoutErrorResponse`,
and the catch blocks in `payouts/disburse` and `payouts/[id]/retry`.

| Switch | Refused | Still works |
|---|---|---|
| New payments | `startCheckout`, so campaign, booking-link and top-up checkouts, including reopening an unfinished one | Paystack webhooks, settling, refunds, recording bank payments. A Paystack page already open can still be paid, and is credited. |
| Driver payouts | `disburse`, so both Disburse and Retry | Preparing and saving a run. A run already started finishes all its batches, and Paystack's transfer approval call is unaffected. |
| New bookings | A customer submitting or paying for an unpaid campaign from their account, and ops creating a booking | Paying on a booking link ops already sent, drafts, top-ups, resubmitting a campaign that is already paid, and a payment that lands during the pause |
| Driver sign-ups | The public driver form and new driver applications | Saving a profile, SOS, and ops adding a driver by hand |

**Held ad space.** Both campaign checkout routes check the pause before `holdSlots`.
`startCheckout` checks again, above its reuse lookup, as a backstop. The order
matters: the routes call `releaseHold` when `startCheckout` throws, which would
drop the space behind a Paystack page the customer already has open and can still pay.

**Permissions.** `flags` can pause anything. Resuming payouts also needs `payouts`,
and resuming payments also needs `finances`. Stopping is easy; restarting money is not.

**Reminder.** Pausing can set an optional "remind me" time (`remind_at`). After it, the
strip turns into a warning. Nothing resumes by itself.

**Seen by staff.** While anything is paused, every console page shows a strip:
what is paused, by whom, since when, and why. Pausing and resuming are written to
Activity and sent as a finance alert (payments, payouts) or a system alert.

**Seen by customers and drivers.** The message appears when they try the action,
as the error text the API returns. The plan must confirm that every web and phone
screen involved shows that text and not wording of its own. Showing the message
before they try is a later step.

## 2. System health

**Data.** `job_runs`: `job`, `trigger` (schedule or manual), `started_at`,
`finished_at`, `status`, `error`, `summary` (the counts the job already returns).
About 1,150 rows a year, so no clean-up job.

**Recording.** The four cron routes repeat the same secret check and error
handling. One `jobRoute(job, run)` replaces the copies and records each run.
If recording fails, it is logged and the job still runs.

| Job | Runs (Nairobi) |
|---|---|
| Nightly finance | Daily 00:30 |
| Push receipts | Daily 06:00 |
| Booking reminders | Daily 09:00 |
| Privacy clean-up | Sunday 04:00 |

**Status, always in words:** OK, Failed (threw, or started over 10 minutes ago and
never finished), Late (no run since the last due time plus two hours), No runs
yet. Schedules live in one shared constant, with a test that it matches
`apps/api/vercel.json`.

**Services.** Paystack: a live balance check. Email, push and live updates: Set up
or Not set up, from whether their settings exist. The page never says "working"
for something it only knows is set up.

**Privacy clean-up** also shows whether it is deleting or only reporting
(`PRIVACY_RETENTION_ENFORCE`).

**Alerts.** A failed run emails the shared inbox straight away. Failed and late
jobs also appear in Notifications for admins.

**Run now.** Admins only, with a confirmation. Today any signed-in ops user can
start any of these jobs by calling its address, including nightly finance. That is
tightened to admins or the cron secret in the same change.

**Limit.** This page is served by the API, so it can't report the API being down.
That needs an outside uptime check on `/v1/health`.

## 3. My alerts

**Data.** `ops_alert_preferences`: `clerk_user_id`, `type`, `channel`
(`push` or `email`), `enabled`, unique together. A row exists only where someone
changed the default.

| Alert | Phone | Email |
|---|---|---|
| SOS | Always on | Yes |
| Payments, refunds and payouts | Yes | Yes |
| Campaign ready for review | Yes | Yes |
| Driver application | None | Yes |
| Campaign brief, fleet partner, driver lead | Yes | Yes |
| Support case | Yes | Yes |
| Waitlist, media kit | Yes | None |

"None" means that alert isn't sent that way today. It shows as a dash, not a
switch that does nothing. System alerts from parts 1 and 2 are not in this list;
they go to the shared inbox.

- **Defaults:** phone on, as today. Email on for admins, off for everyone else.
- **Permissions first:** people see and receive only the types their role allows,
  using the rules already in `ops-alerts.ts`.
- **Never nobody:** `ADMIN_EMAIL` becomes one shared inbox that always receives
  every alert email. This replaces the "at least one person" rule discussed
  earlier: it is simpler and can't be switched off by accident.
- **If roles or preferences can't be read,** the alert goes to everyone it would
  have reached before.
- `sendAdminEmail` takes the alert type, so every caller names one.
- Someone with no phone registered sees "Sign in to the ops app to get phone alerts".
- "Send me a test" sends one phone alert and one email to the person pressing it.
- Changes save as each switch is flipped, and undo themselves if saving fails.

**Before release:** set `ADMIN_EMAIL` to the shared inbox only. Anyone still listed
there receives everything, whatever they choose on this page.

## 4. Company and billing

**Data.** `company_settings`, one row: name, contact person, city, email, phone,
website, KRA PIN, bank name, account name, account number, branch, paybill,
paybill account, default note, payment instructions, quote terms, invoice terms.
A missing row falls back to `ADMOBI_COMPANY`.

**Sent documents don't change.** `billing_documents` and `invoices` store no
Admobi details today; the PDF reads the current constants. Both gain a nullable
`seller` JSON, filled when a document is sent or a receipt is issued. The
migration fills existing sent documents and receipts with today's constants.
Drafts use the current settings.

**One deliberate exception:** until `seller` exists, filling in the empty KRA PIN in
`company.ts` also adds it to reprints of documents already sent.

**How payment details print.** The bank and paybill fields print as a "Pay to" block
on unpaid invoices, above the free-text payment instructions, and `seller` keeps a
copy of them.

**PDFs.** `BrandHeader` takes the company as a prop instead of importing it, so
quotes, invoices, statements, the media kit sheet and data exports all follow.

**Safety.** Changed bank or paybill details redirect real money, so saving them
shows the old and new values to confirm, is written to Activity, and emails every
admin and the shared inbox. The email shows only the last four digits.

**Checks.** The KRA PIN must be a letter, nine digits and a letter. While it or the
payment details are empty, the page says so and names the documents affected.

**Can be done now:** the KRA PIN and bank details in `company.ts` are still empty.
Filling them in doesn't need to wait for this page.

## Screens

Built from the console's own kit (`packages/ui`, `DESIGN.md`): Geist, warm neutrals,
one terracotta accent. The references below are for layout only.

| Page | Reference | What to take |
|---|---|---|
| Menu | [Hyperline](https://www.saasframe.io/examples/hyperline-payment-settings), [Modal](https://www.saasframe.io/examples/modal-notification-settings) | Short labelled groups |
| Pause switches | [Uvodo](https://www.saasframe.io/examples/uvodo-general-settings), [LaunchDarkly](https://launchdarkly.com/docs/home/flags/toggle) | Pausing as an ordinary setting; the state written out in words |
| Health | [Healthchecks.io](https://healthchecks.io/), [ServerOS](https://www.saasframe.io/examples/serveros-monitors) | One row per job, status first; a strip of recent runs |
| My alerts | [Modal](https://www.saasframe.io/examples/modal-notification-settings), [Assembly](https://www.saasframe.io/examples/assembly-notification-settings) | Name and one-line description, a column per channel, a dash where there is no channel |
| Company & billing | [Mercury](https://www.saasframe.io/examples/mercury-invoice-editor), [Vercel, in this article](https://www.saasframe.io/blog/saas-settings-page-design-examples) | Form beside a live invoice; one card and one Save per group |

**Pause switches**

```
Pause switches
Stop part of Admobi for everyone. Takes effect straight away.

┌──────────────────────────────────────────────────────────────┐
│ New payments                                 Running  [Pause] │
│ Customers can't start a payment or top up.                    │
├──────────────────────────────────────────────────────────────┤
│ Driver payouts                              ● Paused [Resume] │
│ Nobody can send or retry payouts.                             │
│ "Checking a wrong amount" · Victor · today 14:05              │
├──────────────────────────────────────────────────────────────┤
│ New bookings                                 Running  [Pause] │
│ Driver sign-ups                              Running  [Pause] │
└──────────────────────────────────────────────────────────────┘
```

Buttons rather than switches: with a switch it is unclear whether "on" means
running or paused. Pause opens a dialog that says what stops and what carries on,
and asks for a reason (required) and the message people will see (pre-filled).

**Health**

```
● 1 job needs attention: Booking reminders failed today at 09:00

Scheduled jobs
Job                Last 14 runs     Status   Last run
Booking reminders  ■■■■■■■■■■■■■□   Failed   Today 09:00
  Couldn't reach the email service.           [Run now]
Nightly finance    ■■■■■■■■■■■■■■   OK       Today 00:30

Services
Paystack   Reachable · KES 84,200        Email   Set up
```

The first line answers "is everything all right?", and reads "Everything is
running" when it is. Failed and late jobs come first.

A row opens to show what the last run did. On a phone each row stacks.

**My alerts**

```
                                            Phone     Email
SOS                                        Always      [on]
A driver asks for help
Payments and payouts                        [on]       [on]
Failed payouts, refunds and disputes
Driver application                           –         [off]
```

**Company & billing**

```
Company details            [Save] │  INVOICE  INV/2026/0042
Name     [Admobi Media         ]  │  Admobi Media, Nairobi
KRA PIN  [                     ]  │  KRA PIN: not set
                                  │
How customers pay          [Save] │  Pay to
Bank     [                     ]  │  Bank, account, paybill
Paybill  [                     ]  │
```

The invoice updates as you type. It is a simple HTML preview, with "Open a sample
PDF" for the exact result. Below `lg` it moves under the form.

## Testing

- **Pauses:** each switch refuses every route in its table; a payment settling
  during a pause is credited and its campaign submitted; a refused checkout
  leaves an existing hold untouched; an issued booking link can be paid while
  bookings are paused; the pause message reaches the person, not a generic error; resuming payouts without `payouts` is refused.
- **Health:** OK, Failed, Late and No runs yet, around the due time; a job still
  runs when recording fails; a non-admin can't start a job.
- **Alerts:** a muted person gets nothing; SOS can't be muted; the shared inbox
  always receives; a failed lookup falls back to everyone.
- **Company:** a sent invoice renders the same after the details change; a missing
  row uses the constants.
- Signed-in browser check of each page, light and dark, at phone width.

## Release

Each part is its own pull request. Database changes only add tables or nullable
columns, so each migration goes out before its API. Work starts from `master` once
ops-assisted booking has merged, because the bookings pause covers its routes.

## Left to the builder

Component names, exact wording, the preview markup, and test file layout.

## Calls made here, open to correction

1. Only the four pauses above; no whole-site maintenance mode.
2. Alert emails default to on for admins and off for everyone else.
3. Company details and Health are admin-only.
4. Booking links already sent can still be paid while bookings are paused, because
   that space was promised. Pausing payments does stop them.
5. The pause message shows when someone tries the action, not before.

## Addendum, 2026-12-30: built

All five parts are built, one branch each, stacked in the order above. Not yet merged or released.
What differs from the design:

- **Health** leaves push out of Services. Expo push needs no setting on the server, so "Set up" would always
  be true and say nothing.
- **Nightly finance** used to swallow a failure in refunds, unsent refunds or disputes. It now names the failed
  steps, and the run is recorded as Failed although the rest of the work is done.
- **Company details** are stored as one JSON value, like a document's `customer`, not seventeen columns.
- **Bank and paybill alerts** go to every admin directly, outside My alerts, so nobody can mute them.
- **Releasing:** each migration must reach a database before the code that reads it. Checkout and payouts read the
  pause columns on every call, so they would fail without them.
