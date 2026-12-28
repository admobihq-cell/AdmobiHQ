# Bug sweep: findings and handoff (2026-12-25)

Branch `fix/bug-sweep-2026-12-25`. Work was paused part-way through checking: **every bug below has a code
change, but the full checks have not been run on the result.** Nothing is merged or deployed. No database
migration is needed.

"Tested" means a new regression test exists and passed. "Code only" means it was changed and type-checked
at some point, but nothing exercises the fix yet.

## Left to do

1. Rerun this group and read the result. It was still running when work paused, so its result is unknown:
   `cd apps/api && npx vitest run lib/payments/settle lib/payments/money lib/payments/checkout app/v1/customer/org lib/privacy app/v1/public app/v1/customer/campaigns`.
   It holds the new tests marked "result not seen" below.
2. `npx turbo typecheck` and `npx turbo lint` in every workspace. The type errors from the first full run
   were fixed and `api`, `customer-web`, `driver-web` and `ops` passed again, but the tests were written after
   that. Lint has not been run at all.
3. The full API suite (about 25 minutes in one run; split it by folder), then the other workspaces.
4. Reference docs. None are updated yet; see the last section.
5. Tests for the "code only" API rows, and a look at the changed screens in a browser and on a phone.
6. `graphify update .`.

`package-lock.json` was edited by hand for the new `@clerk/nextjs` dependency of `packages/query-client`.
Run `npm install` to confirm it.

## What passed

- `packages/ops-contracts`: 412 of 413. The one failure was a missing import in a new test, since fixed;
  that file then passed alone.
- `apps/api` `lib/slots`: 18 of 18.
- `apps/api` daily-spend, payouts, refunds, disputes, funding: 62 of 62.

These ran against the dev database.

## Findings

### Campaign booking and spend

| Bug | Fix | State |
|---|---|---|
| Moving a flight after it started charged more than the budget (14,000 on 10,000) | `daily-spend.ts` spreads only what is not charged yet | Tested |
| A campaign paid after its start date lost the days that had passed | Funding moves the start to today | Tested |
| Small budgets booked only the first days of the flight | `allocatePlays` breaks ties across the flight | Tested |
| Times of day already over today could be sold | `daypartOver` | Tested |
| A paid campaign could not be resubmitted after ops lowered an area's hours | It keeps its own booking | Tested |
| A second payment resubmitted a campaign already paid for | Left alone; the money is credit | Tested |
| Submit could race a withdrawal | Status and funding re-read under the lock | Tested in `fundAndBook`, not through the route |
| "Book space" could book twice, and oversold when there was room | Free space first; 409 if booked | Tested |
| The ops calendar counted plays of unpaid campaigns | 0 unless approved or funded | Code only |
| Booking previews ignored what was already charged | Both wizards use `budgetLeftToBookKes` | Tested in contracts, not on screen |
| The web wizard went on to pay after a failed save, and allowed past start dates | Stops; date has a minimum | Code only |
| Receipt lines showed no amount (`amount_kes` against `amountKes`) | Writes the right key, reads both | Code only |

### Money

| Bug | Fix | State |
|---|---|---|
| The payout run dialog could save one month's amounts under another | Clears on month change, ignores late answers | Code only |
| Two people saving a run could create two payouts for one driver | Driver profile row locked per save | Tested |
| A payout could be sent with an old amount | Uses the amount read when claimed | Tested |
| Reversed payouts could never be sent again | Resent with a new `-r<time>` reference | Tested |
| The web refund dialog invited a blind retry when no answer came back | Blocks it, as the phone app does | Code only |
| "Refund sent" even when Paystack refused every part | API returns `rejected` and `unconfirmed` | Tested in contracts and API, not on screen |
| Refunds stuck at `pending` after a crash | `reconcileUnsentRefunds` runs nightly; shown in attention lists | Tested |
| The last flight day looked free until the nightly run charged it | `unwrittenSpendKes` comes off the available balance | Tested |
| Ops wallets counted the wrong campaigns as committed | Same rule as `holdsFunds` | Code only |
| The runway average counted spend from after its window | Window ends today | Code only |
| A chargeback took back money already refunded; a refund after a chargeback we won was ignored | Both handled | Tested |

### Accounts, privacy and support (API)

| Bug | Fix | State |
|---|---|---|
| Artwork could change after a campaign was submitted | `whileEditable` locks and re-checks | Code only |
| SOS was rate limited by IP, so one driver could block another | Signs in first, limits per driver | Code only |
| Removed staff still got staff alerts | Their push tokens are deleted | Code only |
| A signed-out driver phone kept getting the last driver's alerts | `signedOut` flag, as in the customer app | New route test, result not seen |
| The data export showed billing email and KRA PIN to anyone in the org | Needs `billing:read` | Code only |
| A sole owner could not delete their account after deleting the org | An empty workspace goes with the account | Status check has a test, result not seen; the deletion itself has none |
| Someone who left could not be invited back, or join another org | Both allowed | New test, result not seen |
| A team manager could remove an owner | 403 | New test, result not seen |
| A customer reply on a `pending` case did not reopen it or tell ops | Reopens, moves `updated_at`, sends the live event | Code only |
| Deleted announcements stayed in inboxes | Filtered from the list and count | Code only |
| Incidents with a photo that failed to delete waited another year | Left untouched until it succeeds | New test, result not seen |
| The abandoned application purge ignored recent uploads | Upload date counts as activity | Code only |
| Teammates with `support:read_all` but no case of their own saw an empty list | They see the org's cases | Code only |
| Expired or declined invitations blocked deleting a role | Ignored | Code only |
| Two reviewers could both decide one driver application | Conditional update | Code only |
| Drafts voided before sending were visible to customers | `sent_at` must be set | Code only |

### Web screens (all code only unless noted)

- The billing send dialog could name an address the server does not use. It now saves first and shows the real one.
- A failed background refresh replaced the billing editor and lost typing.
- One account's cached data could show for the next. The cache is now per account, and refreshed after joining an org.
- Campaign phase used the server's day, not Nairobi's. Tested.
- Load errors looked like "nothing here" on campaigns, the ops board and support. They now show an error with retry.
- CSV cells could run as formulas (tested), and export dates were UTC days.
- The balance was not refreshed after submitting or withdrawing.
- The support list was not refreshed after opening a case.
- A CMS error on a blog post or case study was cached as a 404.

### Phone apps (all code only)

- A device you signed out stayed in the list (web too).
- A notification tap could be lost at launch (driver) or handled twice (driver, ops).
- Ops phones stayed registered for alerts after sign-out.
- Ops showed "You can't open this" when the role had only failed to load.
- Tapping the selected segment fired a change again.

## Test coverage

The tests do not cover the whole app. Before this work 103 of 204 API routes were imported by a test, and 69 of
the 122 that change data were not. CI has no database, so 35 API test files are skipped there. Adding Postgres to
CI is the most useful next step; it was suggested, not started.

## Docs to update

- `docs/api/API.md`: SOS limit and order, payout retry of reversed payouts, refund response fields, slots `spent`,
  Book space 409, support reply, driver push `signedOut`.
- `docs/shared/AUTH.md` (about line 328): joining after leaving another org, re-inviting, owner removal, account deletion.
- `docs/shared/DATABASE.md` (`Payout`): reversed payouts and their new reference.
- `docs/ops`, `docs/customer`, `docs/driver`, `docs/pricing`: check spend, available balance, refunds and booking.

## Addendum 2026-12-27: finished, with more bugs fixed

The "result not seen" group passed (14 files, 82 tests). `npm install` left the lockfile as it was. The docs listed
above are updated. New regression tests for the riskiest "code only" rows are in
`apps/api/app/v1/december-sweep.test.ts`.

Mistakes in the sweep itself, now fixed:

- The CSV formula guard put a `'` in front of every `+254…` phone number.
- Ops wallets did not take off finished flight days that are not charged yet, so ops and the advertiser saw
  different balances. A test now compares the two.
- Artwork could still be removed between the check and the submit or payment. `isReadyToSubmit` re-checks under the lock.

More bugs found and fixed:

- Driver documents and profile could change after submission, and a second submit could reset an approved application.
- Deleting a draft could delete a campaign that had just been paid for.
- Two owners leaving together could leave an org with no owner; ownership could go to someone who had just left.
- An admin request from someone who left could never be cleared, and two reviewers could both decide one.
- The public waitlist form returned the stored name and details of any email typed into it.
- The team page listed only 10 pending invitations. Revoking one left its role in use, so the role could not be deleted.
- Drivers were not told about SOS messages from ops, a cancel hid their photos, and could overwrite an ops resolve.
- Refund requests did not appear live in ops.
- Files exported by the API before 03:00 Nairobi carried yesterday's date.
- Load failures looked like "nothing here", "not found" or an endless skeleton on the advertiser calendar, campaign,
  overview, sessions and notification screens, the driver verification, sessions and updates screens, and ops notifications.
- `npm run dev` and every other script that loads an env file were broken by the dotenv 18 bump (#266): its own `dotenv`
  command hid the one from `dotenv-cli`. The scripts now use `dotenv run -f`, and `dotenv-cli` is gone. A missing env
  file now stops the script instead of being ignored.
- Retiring an org could time out after 5 seconds on a slow connection; it now has 20.

Still open:

- A check of the changed screens in a browser and on a phone.
- The two backfill script tests were not run: they need `DATABASE_URL` exported and sweep the whole shared dev database.
- Driver SOS replies, photos and cancels send ops no live event (the screens poll). The `sos` topic would raise the
  emergency toast, so it needs its own type.
- SOS messages, photos and location have no rate limit, and the support and push-token routes still limit by IP.

## Addendum 2026-12-27 (second): the open items, and another pass over all eight apps

Closed from the list above: SOS replies, photos and cancels now send ops their own live events, SOS messages, photos and
location are limited per driver, and support and push-token routes count signed-in callers by account.

More bugs found and fixed:

- Expo's `InvalidCredentials` means our own push key is wrong. The API read it as a dead phone, so one send with an
  expired key would have deleted every phone's registration.
- An invitation revoked while it was being accepted still let the person in, and a double tap answered 500.
- SOS photos sent together could pass the limit of four. Two changes to one report at once could overwrite each other.
- Back-office lists answered 500 to a bad `page`, `pageSize` or `range`.
- Wallet statement PDFs and "Paid online on" used the UTC day; so did dates in the ops tables, blog and help pages.
- Payout runs, recorded payments, ledger entries and announcements said "failed" when the answer was merely lost.
- The phones could wait forever: SOS requests on a dead connection, a location fix that never came, an ops edit form
  whose record failed to load.
- Load failures that looked like something else: advertiser roles ("only admins can edit"), team, activity, payment
  return, and ops campaign, application, support, SOS, team and roles pages.
- The website's lead forms showed the validator's own words, and two fleet fields blocked sending without saying why.
- A renamed help article kept its old address cached.
- "Leave and join" retired the person's own workspace before the invitation was theirs, so a revoke in between left them
  with neither. Both now happen in one transaction.
- An SOS whose answer was lost told the driver it wasn't sent. Both driver apps now look for it first.
- The ops SOS and support lists said there was nothing when they had failed to load, on the phone too after a failed
  refresh. Integrations crashed the page on a lost connection or a row someone else had removed.
- Nine optional website fields had hidden length limits that blocked sending without a word.

Still open:

- A check of the changed screens in a browser and on a phone.
- The public announcements feed and anonymous push registration are limited by IP, since there is no account to count.
- The two backfill script tests, for the reason given above.

## Addendum 2026-12-28: fourth pass, all apps, payments and security

Money:

- A chargeback accepted for less than was taken, or opened again after a win, left the balance wrong. The ledger now
  follows what the dispute says. A dispute or refund on a payment that was never credited is skipped.
- A refund could be sent to a payment the bank had already taken back.
- A driver payout Paystack `rejected` or `blocked` stayed "processing" for ever. Transfer approval also reads
  `{ transfers: [...] }`.
- A campaign that had spent part of its budget was asked for the whole budget again.
- Money could fund a campaign of a deleted organization, and an organization could be deleted with a checkout open.
- The payout run left out a driver whose amount was typed as `12,500`, without saying so.
- "Money back in your balance" could be sent twice in a day.

Access and privacy:

- Finance, support and lead alerts went to every staff phone. They now follow the permission of the screen they open.
- Two ownership transfers at once could leave two owners.
- A closed SOS could be reopened.
- Deleting a driver account left their email in the activity log and their phone's token in `push_tickets`. Documents on
  an application waiting for changes were never deleted by the retention job.

Lost or wrong data:

- **Changing only a lead's status emptied its cities and ad formats** (`.default()` still applies under `.partial()`),
  since `b90f2da8`, 2026-11-02. Template edits reset the channels the same way. Emptying a field in ops did nothing.
- Saves with `PUT` (starring media, screen hours) were blocked by CORS.
- Ops edit sheets lost what was typed after a failed save or a refresh. Fields that hold several values took only one.
- The campaign wizard could write old values over newer ones, or restart while someone was typing.
- Dropping a flight on an hour in the calendar cut it to one day.
- A roles screen left open undid a colleague's change.
- One emoji in a campaign name broke the budget statement and proof of play PDFs.
- Driver support messages could be posted twice. Ops replies and new documents now say when the answer was only lost.
- An error in the visitor's email stopped the one to Admobi. Alerts could be cut off when the response was sent.

Website: the error page retried itself for ever, the phone menu couldn't be scrolled, typing 30 in a number box gave 90,
Google Analytics never started without `NEXT_PUBLIC_GA_ID`, images and help categories stayed cached for a day, and links
to other articles in the CMS went nowhere.

Phones: SOS "Take a photo" did nothing without camera permission; the ops app could open a screen before it was ready
(Sentry ADMOBI-HQ-3M); a dead connection could block push registration.

Still open:

- Leads damaged since 2026-11-02: look for `audit_events` rows with `entity_type = lead`, `action = update`, and
  `metadata` holding `cities: []` but no `contact_name`.
- Ask Paystack, or test, before the first live payout run: the shape of a bulk transfer approval request, and that a
  dispute "resolved" as "declined" means Admobi won.
- `/pricing` links to two articles, `cost-of-taxi-top-led-advertising-nairobi` and
  `traditional-ooh-vs-moving-led-taxi-tops-kenya`. They are missing from the dev database; check they are live.
- `GET /v1/advertiser-orgs` shows wallet balances to staff without `finances`.
- Dashboards were not opened in a browser (they need a sign-in), nor the apps on a phone.
- Not read: map screens, the kanban board, most of the ops phone app's dashboards and Money tabs, onboarding.
- Any signed-in ops staff member can start the cron routes by hand, whatever their role.
- `npm audit` still lists 14 advisories (1 high: `image-size`, used by Expo's bundler). There is no fix without a breaking change.
- Release the API before the dashboards and phones: they now send `null` for a field someone emptied, and the old API may refuse it.
