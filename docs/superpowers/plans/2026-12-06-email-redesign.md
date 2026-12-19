# Email redesign and expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every Admobi transactional email a designed, accessible look from one shared kit, and add the missing lifecycle emails.

**Architecture:** A new workspace package `@workspace/email` holds the theme and React Email blocks. `apps/api` imports it; its template files keep their names and props and are rebuilt from the blocks. The `apps/web` email templates are dead code (nothing outside their own folder imports them) and are deleted. Rendering and sending (`renderTemplate`, Resend) are untouched.

**Tech Stack:** React Email (`react-email` ^6.3.0), React 19, Resend, Vitest 5, TypeScript, npm workspaces + Turborepo.

**Spec:** `docs/superpowers/specs/2026-12-06-email-redesign-design.md`

## Global Constraints

- Palette stays: canvas `#F4F0EB`, surface `#FDFBF8`, ink `#2C2824`, primary `#A85432`. `faint` and `muted` are darkened until every text/background pair is at least 4.5:1.
- Type: headline 26–30px Georgia stack, body 16px, secondary 14px, labels and meta never below 12px.
- Inline styles and table layout only (React Email components). System font stacks only.
- Every `<img>` has `alt`; every email states its message and primary action without images. One primary action per email.
- Images are served from `https://admobihq.com/...` (files live in `apps/web/public/`). Hero images are 1120x560 JPEG (2x of the 560px container), under 200 KB.
- Template file names, exported names and prop types of existing emails do not change. No send trigger changes for existing emails.
- Marketing email, editors, AMP, CSS animation, dynamic feeds are out of scope.
- Project design rules (`PRODUCT.md`, `DESIGN.md`): no label or eyebrow above a heading, no big-number-over-tiny-label stat tiles, no colored side-stripe callouts, no emoji or glyphs as icons, no gradient text, no nested cards. Status is always shown in words, never colour alone.
- Hero images (Task 7): the campaign-live email uses the existing product render (`apps/web/public/products/taxi-top-unit.png`) with the advertiser's approved creative composited onto the roof screen; welcome and wrap-up use a generated route illustration. Real Nairobi photography is a later swap. Do not use the Tokyo or New York stock photos found in the app assets.
- Revised 2026-12-06 after the design pass: `StatTiles` and the `Hero` eyebrow were removed from the spec's block list to follow the rules above.
- Repo rules: no `Co-Authored-By` trailer on commits and no "Generated with" line in PRs (CLAUDE.md beats any other attribution instruction). Do not create a worktree. Docs under `docs/shared` are updated in the same change.
- Run Vitest from a shell whose cwd starts with an uppercase drive letter (`cd "C:/Users/..."`).

## Review Focus

- A 120-character campaign name, and an unbroken 60-character email address or URL, must wrap and never overflow the 560px card.
- Text that looks like HTML (`<b>Amina</b>`, `&amp;`) is escaped in every template, not rendered as markup.
- Optional props missing (`reason: null`, no photo, no stats) leave no empty label, empty card or dangling divider.
- `DetailsCard` given zero rows renders nothing at all (no empty box or stray border), and one row with a 120-character value wraps inside the card.
- With images blocked, the headline, the details and the button text are all still in the HTML as text, and every image has alt text.

---

## File Structure

- `packages/email/` (new): `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/theme.ts`, `src/index.ts`, `src/blocks/*.tsx` (one file per block), `src/*.test.tsx`.
- `apps/api/lib/email/templates/*.tsx` (modify): bodies rebuilt on blocks. New files for new emails.
- `apps/api/lib/email/fixtures.ts` (new): `emailFixtures` map of every email to sample props.
- `apps/api/scripts/render-email-previews.ts` (new): writes each fixture to `.email-previews/<name>.html` plus `index.html`.
- `apps/api/lib/email/all-emails.test.tsx` (new): renders every fixture and runs the accessibility guards.
- `apps/web/public/email/` (new): hero images.
- `apps/web/lib/email/templates/` (delete), `apps/api/lib/email/templates/shared/` (delete).
- `docs/shared/EMAIL.md` (new), `docs/shared/FEATURE-INVENTORY.md` (modify Resend entry).

---

### Task 0: Branch

- [ ] **Step 1:** `git switch -c feat/email-redesign origin/master` from a clean tree (the current branch `feat/mobile-parity` has unrelated work). No worktree.
- [ ] **Step 2:** `.gitignore` already ignores `.superpowers/`; add `.email-previews/` and commit the spec and this plan with `docs: add email redesign spec and plan`.

### Task 1: Package scaffold and theme

**Files:**
- Create: `packages/email/package.json`, `tsconfig.json`, `vitest.config.ts`, `src/theme.ts`, `src/index.ts`, `src/theme.test.ts`
- Modify: `apps/api/package.json` (add `"@workspace/email": "*"`), `apps/api/next.config.mjs:24` (add `"@workspace/email"` to `transpilePackages`)

**Interfaces:**
- Produces from `src/theme.ts`: `emailColors` (existing keys plus `success`, `successBg`, `warning`, `warningBg`, `danger`, `dangerBg`, `info`, `infoBg`, `heroInk`), `emailFonts` (`serif`, `ui`), `emailType` (`headline`, `body`, `secondary`, `label`, `meta` as `{ fontSize: string; lineHeight: string }`), `emailStyles` (the existing keys, restyled), and type `StatusTone = "success" | "warning" | "danger" | "info"`.

- [ ] **Step 1: Write failing tests in `src/theme.test.ts`.** `it("every text colour meets 4.5:1 on the surface it is used on")` computes WCAG contrast (helper in the test) for pairs: ink/surface, muted/surface, faint/surface, primary/surface, primaryText/primary, each status text on its Bg, and white-ish on `heroInk`. `it("no emailType size is below 12px")` parses `fontSize`. `it("headline is within 26-30px")`.
- [ ] **Step 2:** Run `npm run test -w @workspace/email`; expect FAIL (no package yet / `faint` ratio about 3.6).
- [ ] **Step 3:** Scaffold the package mirroring `packages/ops-contracts` (`type: module`, `exports: { ".": "./src/index.ts" }`, scripts `lint`, `typecheck`, `test`, devDeps `@workspace/eslint-config`, `@workspace/typescript-config`, `@workspace/vitest-config`, `vitest`, deps `react`, `react-email`). Mirror the JSX transform from `apps/api/vitest.config.ts`. Implement `theme.ts` by moving the existing `email-theme.ts` values, darkening `faint`/`muted`, adding the status and type tokens.
- [ ] **Step 4:** `npm install` at the repo root, then `npm run test -w @workspace/email` and `npm run typecheck -w @workspace/email`; expect PASS.
- [ ] **Step 5:** Commit `feat(email): add shared email package with accessible theme tokens`.

### Task 2: Core blocks

**Files:** Create `packages/email/src/blocks/{EmailLayout,Hero,StatusPill,CTAButton,Footer}.tsx`, `packages/email/src/blocks/core.test.tsx`; modify `src/index.ts` to export them.

**Interfaces:**
- Produces: `EmailLayout({ preview: string; children: ReactNode; reason?: string })`, `Hero({ headline: string; subline?: string; tone?: "brand" | "ink"; status?: { tone: StatusTone; label: string } })`, `StatusPill({ tone: StatusTone; children: ReactNode })`, `CTAButton({ href: string; children: ReactNode; variant?: "primary" | "dark" | "secondary" })`, `Footer({ reason?: string })` (used inside `EmailLayout`). `renderBlock(el: ReactElement): Promise<string>` test helper in `src/test-utils.ts` wrapping `render` from `react-email`.

- [ ] **Step 1: Write failing tests** in `core.test.tsx`: Hero renders headline, subline (when given) and status label as text, and has no element above the headline other than the status pill; `tone="ink"` uses `heroInk` background; `CTAButton` renders an `<a href>` with the label text for all three variants; `EmailLayout` includes the preview text, the logo `<img>` with a non-empty `alt`, a footer with `admobihq.com`, and the `reason` when given; a name `<b>x</b>` passed as a child string is escaped (`&lt;b&gt;`); a 120-character headline contains `word-break` or `overflow-wrap` styling; the container is fluid on phones and capped on laptops, asserted as `width="100%"` with `max-width:560px` (and no fixed `width` above 560 anywhere in the output), and the two-column `DetailsCard` row never sets a fixed pixel width on its cells.
- [ ] **Step 2:** Run `npm run test -w @workspace/email`; expect FAIL.
- [ ] **Step 3:** Implement each block with the signature above. `EmailLayout` evolves the current `apps/api/.../EmailLayout.tsx` (header with logo-mark and wordmark, cream canvas, 560px container); the Hero is the full-width band inside the card with serif headline and optional pill; apply `overflowWrap: "anywhere"` to headline and body text styles in the theme.
- [ ] **Step 4:** Run the tests and `npm run typecheck -w @workspace/email`; expect PASS.
- [ ] **Step 5:** Commit `feat(email): add layout, hero, status pill and button blocks`.

### Task 3: Data blocks

**Files:** Create `packages/email/src/blocks/{DetailsCard,Timeline,Callout,ReceiptTable,PhotoHero}.tsx`, `packages/email/src/blocks/data.test.tsx`; export from `src/index.ts`.

**Interfaces:**
- Produces: `DetailsCard({ rows: { label: string; value: string }[] })` (label/value ledger rows; also carries figures such as impressions and days, replacing the dropped stat tiles), `Timeline({ steps: { label: string; when?: string; state: "done" | "current" | "upcoming" }[] })`, `Callout({ tone: "info" | "warning" | "note"; title?: string; children: ReactNode })`, `ReceiptTable({ lines: { description: string; amount: string }[]; total: { label: string; amount: string } })` (amounts are preformatted strings), `PhotoHero({ src?: string; alt: string; headline: string; subline?: string })` (falls back to `Hero` when `src` is absent).

- [ ] **Step 1: Write failing tests:** DetailsCard renders each label and value, renders nothing when `rows` is empty, and wraps a 120-character value; Timeline renders state as text ("Done", "In progress", "Upcoming") as well as colour so state is not colour-only; Callout renders title only when given; ReceiptTable renders lines and a total row; PhotoHero with `src` renders an `<img>` with the given `alt` and the headline as text, and without `src` renders no `<img>`.
- [ ] **Step 2:** Run tests; expect FAIL.
- [ ] **Step 3:** Implement the blocks per the mockup reviewed on 2026-12-06 (details card as hairline-separated label/value rows with the label left and the value right-aligned and bold; timeline as stacked rows with a dot marker drawn as a bordered or filled table cell, never an emoji or glyph, plus a vertical rail; callout as a tinted box with a full 1px border and no thick side stripe; receipt as the same ledger with a heavier total row). Use `Row`/`Column` from `react-email` so it collapses cleanly in Outlook.
- [ ] **Step 4:** Run tests and typecheck; expect PASS.
- [ ] **Step 5:** Commit `feat(email): add details, stats, timeline, callout, receipt and photo hero blocks`.

### Task 4: Reference email and preview tooling (review checkpoint)

**Files:**
- Modify: `apps/api/lib/email/templates/CampaignDecision.tsx`
- Create: `apps/api/lib/email/fixtures.ts`, `apps/api/scripts/render-email-previews.ts`, `apps/api/lib/email/all-emails.test.tsx`
- Modify: `apps/api/package.json` (script `"email:preview": "tsx scripts/render-email-previews.ts"`)

**Interfaces:**
- Produces: `emailFixtures: Record<string, { component: (props: any) => ReactElement; props: Record<string, unknown> }>` with one entry per email name (starting with `CampaignDecision.approved`, `.rejected`, `.changes_requested`); `renderAllFixtures(): Promise<Record<string, string>>`.

- [ ] **Step 1: Write failing tests** in `all-emails.test.tsx`: for every fixture, the rendered HTML (a) contains an `href` to an `https://` URL, (b) has no `<img` without `alt=`, (c) contains no inline `font-size` under 12px, (d) escapes `<script>` when a fixture's text prop is set to `"<script>x</script>"` (parameterize a `hostile` copy of each fixture's string props). Keep the existing `campaign-emails.test.tsx` assertions unchanged: they must still pass.
- [ ] **Step 2:** Run `npm run test -w api -- lib/email`; expect FAIL.
- [ ] **Step 3:** Rebuild `CampaignDecision` on the kit: `Hero` with status pill (approved: success, changes requested: warning, rejected: danger), body paragraph, `DetailsCard` for campaign and reason (reason row omitted when null, labelled with the existing `reasonLabel` copy, shown verbatim), `Timeline` for approved only ("Approved", "Installed on taxis", "Goes live"), one `CTAButton`. Keep all copy keys and the `campaignUrl` import. Implement fixtures and the preview script (writes `.email-previews/<name>.html` and an `index.html` linking them, each at 375px and 640px iframes).
- [ ] **Step 4:** Run `npm run test -w api -- lib/email` and `npm run typecheck -w api`; expect PASS. Run `npm run email:preview -w api` and open the index.
- [ ] **Step 5:** Commit `feat(email): rebuild CampaignDecision on the shared kit and add previews`.
- [ ] **Step 6: Stop and show the owner the three rendered decision emails.** Do not start Task 5 until they approve the look. Adjust theme and blocks first if they ask.

### Task 5: Rebuild the remaining existing emails

**Files:** Modify each template in `apps/api/lib/email/templates/`, add its entry to `fixtures.ts`. Group the work and commit per group:

| Group | Templates |
|---|---|
| Campaign | `CampaignSubmitted`, `CampaignConfirmation` |
| Driver | `DriverApplicationSubmitted`, `DriverApplicationDecision`, `DriverConfirmation`, `FleetPartnerConfirmation` |
| Support | `SupportCaseConfirmation`, `SupportCaseReply` |
| Money | `BillingDocumentSent`, `MoneyUpdate` |
| Internal and org | `AdminAlert`, `SafetyIncidentAlert`, `AdvertiserOrgInvite`, the outreach email (see `outreach-email.test.tsx` for its component) |

- [ ] **Step 1 (per group): add fixtures** for each template with realistic data, plus one worst-case variant per template (120-character name, `reason: null`, unbroken 60-character email). Run `npm run test -w api -- lib/email`; the guard tests fail only if a template breaks a rule, so first confirm they pass on the old templates except the 12px and contrast rules, then use failures as the to-do list.
- [ ] **Step 2: Rebuild each template** on the kit, keeping exported name, props and all copy that tests assert. Pick blocks by content: status or decision emails use `Hero` + `StatusPill` + `Timeline`; confirmations use `Hero` + `DetailsCard`; money emails use `ReceiptTable`/`DetailsCard`; alerts use `Callout`. `SafetyIncidentAlert` and `AdminAlert` stay compact (no hero band) because ops reads them in volume.
- [ ] **Step 3:** Run `npm run test -w api -- lib/email app/v1 lib/campaigns lib/driver lib/billing` and `npm run typecheck -w api`; expect PASS.
- [ ] **Step 4:** Commit per group, for example `feat(email): rebuild campaign emails on the shared kit`.

### Task 6: Remove dead code

**Files:** Delete `apps/web/lib/email/templates/` and `apps/api/lib/email/templates/shared/`.

- [ ] **Step 1:** Confirm nothing imports them: `rg "email/templates" apps/web apps/api -g "!node_modules" -g "!.next"` must show only the files being deleted. Also check `apps/web/lib/email/{send-email,resend,config,render-template}.ts` for remaining callers with `rg "lib/email" apps/web`; if none, delete those too, otherwise keep them.
- [ ] **Step 2:** Delete, then run `npm run typecheck -w api -w web` and `npm run test -w api`; expect PASS.
- [ ] **Step 3:** Commit `chore(email): remove unused web email templates and the old shared layout`.

### Task 7: Hero images

**Files:** Create `apps/web/public/email/hero-welcome.jpg`, `hero-live.jpg`; modify nothing else until the photos exist.

- [ ] **Step 1:** Show the owner the proposed image types (see the image direction produced alongside this plan) and get the photos or approved illustrations. Export 1120x560 JPEG under 200 KB.
- [ ] **Step 2:** Until the files exist, `PhotoHero` runs in its no-`src` fallback. Add a constant `EMAIL_IMAGE_BASE = "https://admobihq.com/email"` in `packages/email/src/theme.ts`, used by the welcome and live emails.
- [ ] **Step 3:** After upload, `curl -I https://admobihq.com/email/hero-welcome.jpg` returns 200 with `content-type: image/jpeg`.
- [ ] **Step 4:** Commit `feat(email): add welcome and campaign-live hero images`.

### Task 8: New emails

For each email: create `apps/api/lib/email/templates/<Name>.tsx`, add a fixture and worst-case fixture, extend `all-emails.test.tsx` coverage automatically through `emailFixtures`, add one test asserting its key content, and commit separately as `feat(email): add <Name>`. Before wiring each, search for an existing trigger (named below). If there is none, build and preview the email but do not wire it; list it under "Unwired emails" in `docs/shared/EMAIL.md`.

| Email (export name) | Blocks | Props | Trigger to look for |
|---|---|---|---|
| `AdvertiserWelcome`, `DriverWelcome` | `PhotoHero`, `Timeline` (next steps), `CTAButton` | `{ name: string }` | account creation in the Clerk webhook handler |
| `PaymentReceipt` | `Hero`, `ReceiptTable`, `DetailsCard` | `{ name; reference; paidAt; lines; total }` | Paystack success handling (see `apps/api/lib/billing`) |
| `CampaignLive` | `PhotoHero` (product render with the advertiser's creative), `DetailsCard` (taxis, days, areas) | `{ name; campaignName; campaignId; taxis: number; days: number }` | campaign status moving to live |
| `CampaignWrapUp` | route illustration, `Hero`, `DetailsCard` (impressions, days, taxis, top area), `CTAButton` + secondary "Run it again" link | `{ name; campaignName; campaignId; stats }` | campaign status moving to completed |
| `DriverPayout` | `Hero`, a three-segment Saved / Sending / Paid bar with the stage named in words, `DetailsCard` | `{ name; amount: string; period: string; reference }` | payout marked paid |
| `FlightEndingSoon` | `Hero`, `Callout`, `CTAButton` ("Run it again") | `{ name; campaignName; campaignId; endsOn }` | scheduled job; none expected |
| `CampaignFeedback` | `Hero`, `CTAButton` | `{ name; campaignName; feedbackUrl }` | scheduled job; none expected |
| `AdvertiserReengagement` | `Hero`, `Callout`, `CTAButton` | `{ name; lastCampaignName?: string }` | scheduled job; none expected |

`DriverPayout`'s weekly-earnings summary is the same template with `period` set to the week.

### Task 9: Docs and graph

**Files:** Create `docs/shared/EMAIL.md`; modify `docs/shared/FEATURE-INVENTORY.md` (Resend entry near line 184).

- [ ] **Step 1:** `docs/shared/EMAIL.md` covers: the kit package and blocks table, theme rules (contrast, 12px floor), how to add an email (template, fixture, test), how to preview (`npm run email:preview -w api`), image specs, and the "Unwired emails" list. Update the Resend entry in `FEATURE-INVENTORY.md` to link it and drop any description of the old layout.
- [ ] **Step 2:** Run `graphify update .`, then the full gate: `npm run lint`, `npm run typecheck`, `npm run test`; expect PASS.
- [ ] **Step 3: Inbox check (manual).** Send one email of each layout type (decision, receipt, stats, photo hero) to a Gmail web, an Outlook and an Apple Mail/iOS inbox; fix anything that breaks in the kit, not in a single template. Dark mode is best effort: confirm text stays readable when the client inverts colours.
- [ ] **Step 4:** Commit `docs(email): document the email kit and previews`.
