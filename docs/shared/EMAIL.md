# Email

Transactional and lifecycle email is rendered by React Email templates in `apps/api/lib/email/templates/` and sent through Resend (see [FEATURE-INVENTORY.md](./FEATURE-INVENTORY.md#resend--transactional-email)). Every template is built from the shared kit in `packages/email` (`@workspace/email`). Marketing broadcasts and editors are out of scope.

## The kit

| Block | Use |
|---|---|
| `EmailLayout({ preview, children, reason? })` | Page shell: brand header, 560px fluid card, footer. `reason` is the "why you got this" line (e.g. outreach). |
| `Hero({ headline, subline?, tone?, status? })` | Terracotta (`brand`) or ink band with a serif headline and an optional status pill. |
| `StatusPill` | Status in words (`success`, `warning`, `danger`, `info`); colour is never the only signal. |
| `PhotoHero({ src?, alt, headline, subline? })` | Image across the top for big moments. Falls back to `Hero` when `src` is absent. |
| `DetailsCard({ rows })` | Label/value ledger; values may be links. Returns nothing when empty. |
| `Timeline({ steps })` | Steps with `done` / `current` / `upcoming`, stated in words. |
| `Callout({ tone, title?, children })` | Boxed note (`info`, `warning`, `note`); title on its own line. |
| `ReceiptTable({ lines, total })` | Receipt lines with a ruled total; amounts are preformatted strings. |
| `BulletList({ items })` | Short lists inside a callout or body. |
| `CTAButton({ href, variant? })` | `primary`, `dark` or `secondary`. |
| `Footer` | Rendered by `EmailLayout`. |

Body content goes in `<Section style={emailStyles.body}>` and the button in `<Section style={emailStyles.cta}>`.

## Theme rules

- Tokens live in `packages/email/src/theme.ts` (`emailColors`, `emailFonts`, `emailType`, `emailStyles`). Do not hard-code colours or sizes in a template.
- Text and background pairs must meet WCAG AA contrast; `theme.test.ts` enforces it.
- Nothing below 12px. `all-emails.test.tsx` fails any template that renders a smaller font size.
- The card is `width: 100%` capped at 560px, so one layout serves phones and laptops. Long names and unbroken text wrap (`overflow-wrap: anywhere`).
- Georgia for headlines (web fonts are unreliable in inboxes); system sans for everything else.

## Adding an email

1. Create `apps/api/lib/email/templates/<Name>.tsx` from kit blocks. Keep props plain data.
2. Add a fixture and a worst-case fixture in `apps/api/lib/email/fixtures.ts` with `add(...)`. List enum and URL props in `keep` so the hostile-text guard leaves them alone.
3. `all-emails.test.tsx` then checks every fixture automatically: https links, images have alt text, no font under 12px, hostile text is escaped.
4. Add one test asserting the key content (see `new-emails.test.tsx`).
5. Preview it (below), then wire the send call.

## Sending automatic messages

Anything a job sends, and any notice that must not repeat, goes through `sendNotices` in `apps/api/lib/notifications/send-once.ts`. Give it a list of people and what each should get in the inbox, by phone and by email.

- **Once each.** Every person and channel has one row in `notification_sends`, claimed before sending. Running it twice, or twice at once, sends nothing twice.
- **Retries.** Calling it again with the same notices retries what failed, three attempts in all. A claim older than 15 minutes counts as abandoned. Nothing retries by itself.
- **The record is honest.** `sent` means Resend or Expo accepted it. `skipped` is final: turned off, restricted, no phone or no address. `failed` is worth another try.
- **No double email after a crash.** The ledger key is also Resend's idempotency key, which Resend remembers for 24 hours. A crash in the moment between sending and recording, retried more than 24 hours later, can still repeat one email. Expo has no such key, so a push can repeat after a crash.
- **Choices and restrictions** are read just before each group of people. Everyone's inbox note and push go before the first email, so a run that is out of time has still reached everybody. Choices never remove the inbox row. Someone banned or suspended, or in a suspended organization, gets no optional message at all, but always gets the always-on ones.
- **People without an account** can't save a choice, so of the optional messages they only get "campaign live" and the wrap-up, about their own booking.

### Unsubscribe links

Every optional email gets a "Turn off these emails" line and `List-Unsubscribe` headers. `sendNotices` adds both, so its templates don't include one. Organization outreach doesn't go through `sendNotices`: `OutreachMessage` takes the link as `unsubscribeUrl`. The link is signed with `UNSUBSCRIBE_SECRET` (API only, any long random string) and never expires, but does nothing once the account is deleted. Changing the secret breaks the links in emails already sent. While it is not set, an announcement that includes email is refused (409) before anything is sent or saved.

**Without the secret, optional emails are held back**, not recorded as sent. The job summary shows how many as `emailsHeldNoUnsubscribeSecret`, and they go out on the next run after it is set, if they are still due.

`sendEmail` also takes `headers` and `idempotencyKey`, waits and retries once when Resend says it is busy, and gives up on a request after 15 seconds. With a key it then asks once more, because no answer does not mean not sent.

## Previewing

`npm run email:preview -w api` writes `apps/api/.email-previews/` (gitignored): one HTML file per fixture and an index that shows each at 375px and 640px.

`npm run email:send-previews -w api -- you@example.com` sends every standard fixture (about 30 emails, subjects start "[Preview]", fixture data only) to one inbox so you can check them in a real mail client. It needs `resend_api_key` in `apps/api/.env.local`.

## Images

Hero images are 1120×560 JPEG under 200 KB, served from `apps/web/public/email/` at `EMAIL_IMAGE_BASE` (`https://admobihq.com/email`). `PhotoHero` takes the full URL as `src` and falls back to the plain `Hero` without it.

Current files: `hero-welcome.jpg` (used by `AdvertiserWelcome` and `DriverWelcome`) and `hero-live.jpg` (used by `CampaignLive`). Both are the same crop of a Nairobi skyline at dusk from Pexels (photo 29069329, free licence, no attribution required), cropped to 2:1. Replace either file in place to change the picture, and keep the size and format.

The images are only reachable once `apps/web` is deployed with these files, so deploy web before sending any photo email, or the hero shows as a broken image.

## Campaign life messages and reports

Welcomes go once per person, after the request that creates their organization or driver profile. `DriverPayout` goes when a payout is paid. The rest go from two daily jobs, each behind a flag in ops → Platform flags. Both are on by default (migration `20270102010000`), and nothing goes out about a campaign that ended before the day its flag was first switched on. One already running that day gets no late "live", but does get ending soon, finished, feedback and its report. The weekly summary and the monthly report are the exception: they list every campaign that ran in that week or month, so the list matches the spend. So the monthly report for the launch month, and the first weekly summary, can list campaigns that ended before launch. Days are Nairobi days, and every message is once per person.

`lifecycle_daily` (08:30 Nairobi, flag `lifecycle_messages`, `lib/campaigns/lifecycle-messages.ts`):

| Message | When | Who |
|---|---|---|
| Campaign live (`CampaignLive`) | The first day, or up to 2 days after it. A campaign approved late counts from its approval | Members with `campaigns:read`; the booking's contact when they have no account |
| Ending soon (`FlightEndingSoon`) | 1 to 3 days before the end, on flights of 7 days or more. Not on the day "live" goes | Members with `campaigns:read` |
| Finished, inbox and phone | 1 to 7 days after the end. The email is the campaign report, below | Members with `campaigns:read` |
| Finished, email with a booking link (`CampaignWrapUp`) | 1 to 7 days after the end | The booking's contact when they have no account |
| Feedback request (`CampaignFeedback`) | 3 to 7 days after the end. The link works for 30 days and takes one answer; a 1 or 2 alerts ops | Members with `campaigns:write` |
| Weekly summary (`ReportSummary`) | Monday, or Tuesday if Monday was missed, if something ran and Sunday's spend is written | Members with `campaigns:read` who turned it on |
| Win-back (`AdvertiserReengagement`) | 60 to 90 days after the last campaign, at most every 90 days, never with a campaign booked or in review | Members with `campaigns:write` |

`reports_daily` (09:30 Nairobi, flag `campaign_reports`, `lib/reports/report-emails.ts`):

| Report | When | Attached |
|---|---|---|
| Campaign report (`CampaignWrapUp`) | 1 to 7 days after the end, once the last day is charged | The report as a PDF |
| Monthly report (`ReportSummary`) | The 1st to the 5th, once the finance job has run that month. Only if a campaign ran, money moved or there is a balance | The month's campaigns as a PDF, and the wallet statement for people with `billing:read` |

- **Who gets reports:** the owner and admins, until someone with `org:manage` saves a list (`/v1/customer/org/report-settings`). Only active members, never an outside address.
- **Money** is decided per person just before their email goes. Without `billing:read` there is none in the email or the PDF.
- **Dates:** moving a campaign's dates makes its messages due again. Approving the same dates again doesn't.
- **Linked campaigns:** ending soon and feedback wait for the last one in the group. Ones that end together get one message. Each still gets its own report.
- **Plays delivered** reads "Delivery isn't measured yet" until there is real delivery data.
- **Sample data:** seeded campaigns are skipped, and organizations with seeded ledger rows get no reports or weekly summary.
- **Booking contacts:** if the contact's address belongs to a member of that organization, only the member is written to, and their choices apply. If Clerk refuses an address, only that contact waits for the next run.
- **No secret:** without `UNSUBSCRIBE_SECRET` no feedback requests go out, because their links are signed with it.
- **When something is lost** the job is marked failed, which emails the team, with how many: messages that failed or weren't reached in time, emails held or feedback requests skipped for the missing secret, contacts Clerk couldn't check, and reports or weekly summaries still waiting for the finance job. Campaign and monthly reports may wait one day, and weekly summaries from Monday to Tuesday, before that counts.

## Holiday greetings

`HolidayGreeting` is the email of an automatic greeting, sent by the `holiday_greetings` job (four times a day, flag `holiday_greetings`, `lib/holidays/send-greetings.ts`). It is only the title and the message ops wrote: `{{first_name}}` and `{{org_name}}` are filled in per person, and a blank line starts a new paragraph. A picture, if it has one, goes on top with its description as alt text; `OutreachMessage` does the same. By default only New Year, Easter, the two Eids, Jamhuri Day and Christmas have one.

It is an optional email: it has the "Turn off these emails" line, replies go to support, and without `UNSUBSCRIBE_SECRET` it is held back and the preview in ops says so. Each person gets it once per holiday and year, even with both an advertiser and a driver account at the same address. Who gets it and when is in [OPS-ADMIN.md](../ops/OPS-ADMIN.md#announcements).

## Booking emails

Emails about a campaign ops booked come from `bookings@mail.admobihq.com`, and replies go to `bookings@admobihq.com` (`BOOKING_MAIL` in `apps/api/lib/email/config.ts`): `mail.admobihq.com` can only send. The footer (`templates/BookingQuestions.tsx`) tells the customer to reply, or to send a support request at admobihq.com/help/contact with the campaign's ID or name.
