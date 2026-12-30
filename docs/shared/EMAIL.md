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

## Previewing

`npm run email:preview -w api` writes `apps/api/.email-previews/` (gitignored): one HTML file per fixture and an index that shows each at 375px and 640px.

`npm run email:send-previews -w api -- you@example.com` sends every standard fixture (about 30 emails, subjects start "[Preview]", fixture data only) to one inbox so you can check them in a real mail client. It needs `resend_api_key` in `apps/api/.env.local`.

## Images

Hero images are 1120×560 JPEG under 200 KB, served from `apps/web/public/email/` at `EMAIL_IMAGE_BASE` (`https://admobihq.com/email`). `PhotoHero` takes the full URL as `src` and falls back to the plain `Hero` without it.

Current files: `hero-welcome.jpg` (used by `AdvertiserWelcome` and `DriverWelcome`) and `hero-live.jpg` (used by `CampaignLive`). Both are the same crop of a Nairobi skyline at dusk from Pexels (photo 29069329, free licence, no attribution required), cropped to 2:1. Replace either file in place to change the picture, and keep the size and format.

The images are only reachable once `apps/web` is deployed with these files, so deploy web before sending any photo email, or the hero shows as a broken image.

## Unwired emails

These templates exist, are tested and preview correctly, but nothing sends them yet:

| Email | Needs |
|---|---|
| `AdvertiserWelcome`, `DriverWelcome` | A send on account creation; there is no Clerk `user.created` handler in `apps/api`. |
| `CampaignLive`, `CampaignWrapUp` | A status-change event; live and completed are phases computed from dates today. |
| `DriverPayout` | A send when a payout is marked paid (`lib/payments/payouts.ts`). Also serves a weekly earnings summary with `period` set to the week. |
| `FlightEndingSoon`, `CampaignFeedback`, `AdvertiserReengagement` | A scheduled job (see Vercel Schedules); `CampaignFeedback` also needs a feedback page for `feedbackUrl`. |

## Booking emails

Emails about a campaign ops booked come from `bookings@mail.admobihq.com`, and replies go to `bookings@admobihq.com` (`BOOKING_MAIL` in `apps/api/lib/email/config.ts`): `mail.admobihq.com` can only send. The footer (`templates/BookingQuestions.tsx`) tells the customer to reply, or to send a support request at admobihq.com/help/contact with the campaign's ID or name.
