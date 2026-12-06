# Email redesign and expansion: design

Date: 2026-12-06. Status: awaiting approval.

## Intent and why

Admobi's transactional emails are functional but flat: a beige card, a serif heading, a stack of small-caps label/value pairs, one button. They sit next to a product that has had real design work, and they read as unfinished. The goal is for every email Admobi sends to look as designed as the best examples on Really Good Emails and Klaviyo's gallery, and to cover the moments in the advertiser and driver journey that currently send nothing. The assumed driver is polish and trust. If that is wrong, the scope below should be rechecked.

## Goals

- One shared email design kit, used by `apps/api` and `apps/web`, replacing the two drifting copies of `EmailLayout.tsx` and `email-theme.ts`.
- A visual direction that mixes the "Editorial" and "Status and data" mockups reviewed on 2026-12-06:
  - Serif headline (Georgia stack) and cream/ink/terracotta palette, kept from today.
  - Terracotta or ink hero band with a status pill, a "what happens next" timeline, a label/value details ledger (which also carries figures such as impressions and days), and a callout block. No label above headlines and no big-number stat tiles, per `PRODUCT.md` and `DESIGN.md`.
  - A photo hero reserved for a few big moments only (welcome, campaign live), not the default.
- Every existing template rebuilt on the kit, with no change to the data it receives or when it is sent.
- New transactional and lifecycle emails (listed below).
- Accessible by default: body text at least 14px, labels and meta at least 12px, text contrast at least 4.5:1, real alt text, one clear primary action per email.

## Non-goals

- Marketing email: newsletters, promos, seasonal campaigns, audience lists and unsubscribe management.
- A drag-and-drop editor, AI image editing, dynamic product feeds, AMP or interactive email, CSS animation.
- Changing who gets which email or any send trigger, except for the new emails.
- Copying any email from Really Good Emails or Klaviyo. They are inspiration only.

## Anti-goals

- Emails that break or look wrong in Gmail, Outlook (including Windows), or Apple Mail, even if they look good in a browser preview.
- Anything that depends on images loading to be understood.
- A kit so abstract that adding one email needs changes in several places.

## Constraints

- Stack stays React Email components rendered to HTML and sent through Resend. `render-template.ts` and the `resend.ts` clients stay as they are.
- Email HTML must use inline styles and table-based layout, which React Email components already do. Web fonts are not available in most inboxes, so the serif stays a system stack.
- Dark mode is best effort: Apple Mail and iOS honour it, Gmail mostly ignores it. Colours must stay readable when a client forces inversion.
- Images are hosted on `admobihq.com` and may be blocked by default, so every image needs alt text and the message must stand without it.
- Existing tests (`campaign-emails.test.tsx`, `outreach-email.test.tsx` and the route and lib tests that mock templates) must keep passing.
- Repo rules: update `docs/` in the same change for new behaviour (CLAUDE.md), and no AI co-author or "Generated with" lines in commits or PRs.

## Approaches considered

- **A. One shared kit in a new workspace package (chosen).** A package such as `packages/email` holds the theme, layout and blocks. Both apps import it, and the duplicate layouts are deleted. Costs more up front (new package, rewiring both apps) and ends the drift.
- **B. Redesign in `apps/api` and have `apps/web` reuse it.** Less setup, but keeps duplication or creates an awkward cross-app dependency.
- **C. Redesign in place in both apps.** Fastest, but every future email change has to be made twice.

## Design

### Package and wiring

- New workspace package, working name `@workspace/email`, following the shape of existing packages in `packages/`. It depends on `react-email` and `react`.
- It exports: the theme tokens, `EmailLayout` (outer shell, header, footer), the blocks below, and a preview-only fixtures file for every email.
- `apps/api/lib/email/templates/*` and `apps/web/lib/email/templates/*` keep their file names and prop types, and their bodies are rebuilt from the kit. Callers do not change.
- `apps/*/lib/email/templates/shared/` is removed once nothing imports it.

### Theme

- Keep the palette: canvas `#F4F0EB`, surface `#FDFBF8`, ink `#2C2824`, primary `#A85432`.
- Darken `faint` (currently `#8A837C`, about 3.6:1 on the surface) and `muted` as needed so all text meets 4.5:1.
- Add a status palette: success, warning, danger, info, each as a pill background and text pair that meets contrast.
- Type scale: headline 26–30px serif, body 16px, secondary 14px, labels and meta 12px minimum.

### Blocks

Hero (band with headline, optional subline and status pill), StatusPill, DetailsCard (label/value rows), Timeline (done, current, upcoming steps), Callout (info, warning, note), ReceiptTable (line items, totals), CTAButton (bulletproof, with a secondary text link variant), PhotoHero (image, alt text, overlay-free so it degrades), Footer (company line, support contact, link to the app, reason for the email).

### Existing emails to rebuild

AdminAlert, AdvertiserOrgInvite, BillingDocumentSent, CampaignConfirmation, CampaignDecision (approved, rejected, changes requested), CampaignSubmitted, DriverApplicationDecision, DriverApplicationSubmitted, DriverConfirmation, FleetPartnerConfirmation, MoneyUpdate, SafetyIncidentAlert, SupportCaseConfirmation, SupportCaseReply, and the outreach email. The four `apps/web` templates (AdminAlert, CampaignConfirmation, DriverConfirmation, FleetPartnerConfirmation) are rebuilt the same way, or removed if they turn out to be unused duplicates of the api ones (builder to check).

### New emails

In priority order. Each needs a trigger point confirmed in the code before it is built.

1. Welcome and onboarding for advertisers, and for drivers (photo hero).
2. Payment receipt (Paystack payments), using ReceiptTable.
3. Campaign went live (photo hero).
4. Campaign wrap-up with results (route illustration plus a details ledger).
5. Driver payout and weekly earnings.
6. Flight-ending reminder with a "run it again" action.
7. Feedback request after a campaign.
8. Re-engagement for dormant advertisers.

Items 5 to 8 may need a new scheduled trigger. If a trigger does not exist yet, that email is built and previewable but not wired up, and is flagged for a decision.

### Previewing and testing

- Every email gets a fixtures entry so it can be rendered with sample data.
- A single preview page (or the React Email dev server) shows all emails side by side at desktop and 375px mobile widths.
- A render test per email asserts it renders, contains its primary link, and has no image without alt text.
- Before release, render a sample of each layout type through a real inbox preview (Gmail web, Outlook, Apple Mail, iOS) and fix what breaks.

### Rollout

1. Kit plus one reference email (`CampaignDecision`), reviewed visually before anything else is rebuilt.
2. Rebuild the rest of the existing emails.
3. Add the new emails in priority order.
4. Docs: add a short email section under `docs/shared` covering the kit, how to add an email, and how to preview, and fix any doc that describes the old layout.

## Left to the builder

- Package name and exact folder layout, following existing `packages/*` conventions.
- Whether the web templates are used or can be deleted.
- Exact status colours, tile and timeline spacing, and the final hero wording per email.
- Which new emails have an existing trigger and which are built unwired.
- Hero imagery, decided after the 2026-12-06 design pass: campaign live uses the existing product render with the advertiser's creative on the roof screen; welcome and wrap-up use a generated route illustration; real Nairobi photography is a later swap. Until an image exists the email falls back to the plain Hero band. The Tokyo and New York stock photos in the app assets must not be used.

## Revision, 2026-12-06

After the design pass, two blocks changed to follow the project's design rules: the Hero eyebrow label was removed (the status pill carries the status) and `StatTiles` was dropped (figures go in the details ledger). Everything else in this design is unchanged.

## Open items for the owner

- Photo assets for the welcome and "campaign live" heroes.
- Support contact and sender address to show in the footer, if different from today.
