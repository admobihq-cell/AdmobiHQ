# Ops books a campaign for a customer without an account: design

Date: 2026-12-30 · Status: approved 2026-12-30

## Intent

Someone calls or emails wanting to advertise. Today ops can only tell them to
sign up, and some never do. Ops should be able to take the booking on the spot,
and the customer should be able to pay without creating an account.

## Goals

- Ops creates the customer, the campaign and the space hold from one screen, or
  from an existing Campaign Lead.
- The customer pays from a link, with no login. Bank and paybill also work.
- Artwork arrives either way: the customer uploads it from the same link, or
  sends it to ops, who upload it (user decision, 2026-12-30).
- Space is held until a deadline ops chooses, then released by itself.
- The customer can later take over the organization, with its history intact.

## Non-goals (v1)

- Running a campaign before it is paid (credit terms).
- Merging two organizations, or one person belonging to two.
- Booking from ops-mobile.

## Anti-goals

- A campaign running unpaid.
- The same payment counted twice.
- A stranger getting into a customer's organization.
- A customer paying and hearing nothing.

## Approaches

| Approach | Trade-off |
|---|---|
| **Real `AdvertiserOrg` with no members (chosen)** | Payments, slots, reports and quotes already hang off an org. Costs an owner-claim path and nullable author columns. |
| Separate guest booking table | Isolated, but duplicates payment, booking and reporting, then needs a migration at sign-up. |
| Ops creates a login for them | Little code, but ops would handle a customer's credentials and accounts appear without consent. |

When space is locked: on payment only, **held for a few days (chosen by the user
2026-12-30)**, or run now and pay later.

## Flow

```
Call / email / lead
  -> ops searches email, phone, company
       found      -> book into that existing org
       not found  -> new org, no members ("No account yet")
  -> campaign details -> space checked -> space held until deadline
  -> pay link by email, or copied into WhatsApp
       pays online      -> webhook funds and books
       pays bank        -> finance records it on the booking, same result
       doesn't pay      -> reminder, then the hold lapses
  -> artwork in? yes -> submitted -> normal review -> approved -> runs
                 no  -> "Paid, waiting for artwork", space kept
  -> customer may claim the org at any point
```

## Behaviour

### Booking (ops, `campaigns` permission)

- "Book for a customer" on Campaigns and on a Campaign Lead (prefilled).
- Search existing orgs first, by billing email, member email, campaign contact
  and company name. An exact email match must be used or explicitly dismissed.
- Company, contact name, and a phone or an email are required.
- Deadline: 1 to 7 days, default 3, never later than the end of the day before
  the campaign starts. A campaign starting today must be paid today.
- Ops can extend, resend, edit or cancel. Edits re-check the space in the same
  transaction: if the new version doesn't fit, nothing changes.
- Unpaid bookings are `draft`, which the default ops list hides, so Campaigns
  gets a **Waiting for payment** view with the deadline on each row.

### Booking page (public: pay and upload)

- Our own page at an opaque token URL. Only the hash is stored. Rate limited.
- Shows company, campaign, dates, areas, amount and deadline. No phone, email,
  other campaigns, balance or reports.
- The amount is worked out from the campaign on each visit, never from the link.
- **Pay** starts a new Paystack checkout, after re-checking space if the hold
  has lapsed. Asks for an email if we have none, because Paystack needs one.
- Needs its own return page: the current one is inside the signed-in app.
- After payment the same page shows status: paid, in review, approved, running.
- Opening checkout must never shorten the hold. `holdSlots` currently sets it to
  30 minutes and `releaseHold` clears it; both must keep the ops deadline.

### Bank or paybill (ops, `finances` permission)

- **Record payment** on the booking writes the wallet top-up, funds the
  campaign and books the space in one transaction.
- Reference required and unique. A part payment is kept as credit and shows what
  is left; the hold stays until its deadline.
- Manual invoices stay separate from the wallet, as decided 2026-11-21. Use a
  **quote** if the customer needs a document. Never record the same money both
  on a manual invoice and on the booking.

### Artwork

- Payment is accepted before artwork arrives. The campaign becomes funded with
  status `changes_requested` and the reason "Send us your artwork". That status
  already keeps both money and space, and can't run.
- `fundAndBook` currently refuses a campaign with no artwork; ops bookings need
  that one check relaxed. The normal customer route keeps it.
- **Two ways in, both always open.** Ops uploads files they were sent, or the
  customer uploads from their link. Whoever is first, the other sees it.
- The link is the same one used to pay, so there is one link to send. The page
  shows what is still needed: payment, artwork, or both, in either order.
- Same rules as the app: PNG, JPG, GIF or MP4, up to 50 MB, six files, checked
  against the panel's size. The page states the size needed before they pick a
  file, and explains a refusal in plain words.
- Uploads reuse the signed direct-upload ticket (`createUploadTicket`,
  `claimDirectUpload`), scoped to the booking's org. Rate limited per link.
- The page lists file names and lets the customer remove their own uploads. It
  does not serve the files, so a forwarded link doesn't expose the artwork.
- Paid with artwork complete: the customer presses **Send for review**, or ops
  does. Artwork complete first: payment submits it, as it does today.
- Once in review the upload closes. If ops asks for changes, it opens again and
  the email says what to fix.
- Ops sees who added each file ("Customer, by link" or the ops user) and gets an
  alert when a customer uploads.
- If the start date arrives without artwork, ops is alerted to move the dates
  or refund.

### Claiming the organization

- The org starts with no `AdvertiserMember`, so nobody can sign in to it.
- "Track your campaign" carries a single-use claim token, valid 30 days. Ops can
  resend, which replaces the old token.
- The person signs in or signs up, and their verified email must match the
  address on the booking. They become **owner**. Today's invitation route always
  sets `is_owner: false`, so this needs its own owner flag.
- Under the org lock: refused if the org already has an owner or is deleted.
- An untouched solo org created by an earlier sign-up is replaced, as
  invitations already do. An org with real content is never deleted by a claim;
  the person is told to contact us.
- Changing the contact email revokes the old payment and claim links.

### Messages

With no members, every inbox notice reaches nobody, so ownerless orgs get email
at the contact address: booking and pay link, reminder the morning before the
deadline, hold lapsed, payment received, payment failed or not applied, artwork
needed, decision, credit released, refund. Links go to the public page, never to
`/campaigns/:id`. If there is no email, ops gets a "call them" alert instead.

Reminders need a new morning job; `finance-daily` runs at 00:30 Nairobi time.

### Data

- `Campaign`: `clerk_user_id` nullable, plus `booked_by_ops_id`, `lead_id`, and
  an ops hold deadline separate from the checkout hold.
- `Payment.created_by` and `MediaAsset.created_by_clerk_user_id` nullable, plus
  who uploaded the file (ops user or link). Ops ids must not go in columns that are looked
  up in the customer Clerk instance.
- Link tokens: hash, purpose (booking page or claim), expiry, revoked and used times.
- `AdvertiserInvitation` is not reused for payment.
- A lead moves to `won` when its booking is paid.
- Every ops action is audited under the ops user.

## What can go wrong

| Case | What happens |
|---|---|
| Pays after the hold lapsed, space free | Booked as normal. |
| Pays after the hold lapsed, space gone | Money kept as credit, customer emailed, ops alerted to rebook or refund. |
| Pays twice (two tabs, or bank and M-Pesa) | Campaign funded once, the rest is credit, ops alerted. |
| Pays part | Kept as credit, shows what is left. |
| Price or dates change after the link is sent | The page shows the current price. A payment for the old price is treated as part payment or credit. |
| Card or M-Pesa fails | Link still works, hold unchanged. |
| Bank transfer not yet visible | Ops extends the hold. |
| Wrong email typed | Ops corrects it, old links stop working. |
| Link forwarded | The holder can see the summary, pay and add artwork. They can't sign in or claim, and nothing runs without ops approval. |
| Wrong size or type uploaded | Refused on the spot with the size needed; they can send it to ops instead. |
| Customer and ops both upload | Both files are listed. Ops removes the extra before approving. |
| Upload finishes after it went to review | Refused, so artwork can't change under a reviewer. |
| Customer already has an account | Booked into their org, so it shows in their app at once. |
| Signs up without using the link | They get a separate empty org; the claim link later replaces it. |
| Leaves an ops-created org unclaimed | Nothing breaks. Ops keeps managing it. |
| Contact is not the real owner | They claim, then transfer ownership in Team settings. |
| Two people claim at once | First wins, second is refused. |
| Ops books twice for one caller | Search first, and warn on the same email with overlapping dates. |
| Artwork rejected or late | Money and space stay held, ops fixes it with the customer. |
| Campaign rejected or cancelled | Money becomes credit. Ops moves it to a new booking or refunds it. |
| Ops holds space for people who never pay | 7-day cap, name on every hold, visible in Waiting for payment. |
| Caller never pays | Contact details removed with the existing privacy retention run after 90 days (my call). |

## Before launch

- `apps/api/lib/billing/company.ts` still has no KRA PIN, bank account or
  paybill. The bank route can't be offered until those are filled in.
- Migration on production, and the API must be deployed.

## Left to the builder

Screen layout within the existing ops patterns, route names, email wording, and
whether the ops form reuses the customer wizard's fields. Tests must cover: hold
never shortened by checkout, late payment, double payment, claim by the wrong
email, claim race, payment without artwork, and link upload refused once in
review or for another booking. Update OPS-ADMIN.md, API.md,
AUTH.md and DATABASE.md in the same change.

## Addendum, 2026-12-30

Booking from ops-mobile was a non-goal for v1. The user then asked for it, so it was built on the same branch with the same API and form rules.
