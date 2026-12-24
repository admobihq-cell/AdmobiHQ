# Mobile redesign and parity: handoff

Written 2026-12-24 on branch `feat/mobile-redesign`, last code commit `12e73b47`. The branch is local only: not pushed, no PR, nothing deployed, no over-the-air (OTA) update sent.

## The goal

Bring the three phone apps up to par with the web apps and the API, in both look and function: `apps/customer-mobile` (advertiser), `apps/driver-mobile`, `apps/ops-mobile`, in that order.

What Victor asked for along the way:

- All three design canvases are approved, including the ops tab bar. The exports are the untracked `Admobi {Advertiser,Driver,Ops} Design Direction.html` files in the repo root.
- Sign-in offers two choices, Google or email, in the advertiser and driver apps (not ops). Google should open as a popup, with no lag afterwards.
- Native behaviour, such as swiping from the edge to go back.
- Privacy, terms and the other legal documents inside the app.
- The keyboard never covers an input.
- Loading placeholders match the screen they stand in for, in every app.
- PDF reports in the driver app.

## Where it stands

| App | State |
|---|---|
| Advertiser | Built. Android build 0.0.7 finished. |
| Driver | Built, with PDF reports. Editing payout details is still to do. Android build finished (runtime 0.0.2, versionCode 13). It lacks the A4 fix (`b7e276ab`), which needs an OTA update. |
| Ops | Mostly built, version 0.0.6. No new build made. |

Install links: [advertiser](https://expo.dev/artifacts/eas/QJ5SbqexW2GUqTfrYfY8ypm8bsm1lsRNuvjc2H_iFlc.apk) · [driver](https://expo.dev/artifacts/eas/CdrKIpjaALuU8ABEmVGSS1PPv3XqIB1GnLtFEIvrEaw.apk)

Done in ops: tabs by permission with Browse, one swipe-back stack, shared lists/records/forms, Overview by role, Needs you, Money (payouts, refunds, ledger, wallets, Paystack, tools), campaign and driver review, SOS, support, quotes and invoices, search, announcements (templates and chosen advertisers), live updates. Platform flags are in Account. Details are in `docs/ops/MOBILE-OPS.md`.

## Left to do in ops

1. **Sign-in.** Stays email code only: Victor decided on 2026-12-24 that ops gets **no Google sign-in**. `docs/shared/AUTH.md` already says so.
   - Restyle the existing flow to the new look (`components/auth/SignInForm.tsx`, `SignUpForm.tsx`, `AuthFormKit.tsx`, `otp-code-input.tsx`). Copy the look from `apps/driver-mobile/components/auth/{EmailAuthScreen,AuthLegalLine,OtpCodeInput}.tsx`, without the choice screen or Google button. Keep the fixed `@admobihq.com` ending on the email field.
   - Someone outside the company who signs in lands on `app/(customer)/index.tsx`, which has no sign-out button. Give it one.
   - `@react-navigation/native` is not a dependency of ops: use `useNavigation` from expo-router with `beforeRemove` (see `lib/use-leave-guard.ts`).
2. **Legal documents.** Add `/legal/[doc]` using `LegalView` from `@workspace/mobile-ui`, as in `apps/driver-mobile/app/legal/[doc].tsx`. `AuthGate` in `app/_layout.tsx` must let it through both signed in and signed out. Link it from Account.
3. **Screens with the old look:** `settings/integrations.tsx` and `components/settings/integration-sheet.tsx`, `notification-preview.tsx`, parts of `components/dashboards/dashboard-screen.tsx`, `(customer)/index.tsx`, and the old pieces in `components/ui.tsx` (`Screen`, `Card`, `Title`, `IconBox`, `EmptyState`) once nothing uses them.
4. **Closing note.** Add a dated addendum to `2026-11-11-mobile-parity-b-ops.md`. Don't rewrite its steps.

Left out on purpose: the demo vehicles on the ops phone map (lowest priority in the plan), driver tour replay.

## Left to build in the driver app: editing payout details

Decided by Victor on 2026-12-24: approved drivers **can** change where their money goes, in the app, after confirming it's them by emailed code and 2FA, the same way as the data download. Not started.

How it works today: `PATCH /v1/driver/profile` answers 409 once a profile is approved, and `app/settings/payout.tsx` shows "Ask us to change this" instead.

- **API.** Add a route for payout fields only, for approved drivers. Leave the 409 on the profile route, so names, ID and KRA PIN stay locked. Call `requireRecentVerification("driver")` (`apps/api/lib/privacy/recent-verification.ts`), as the data export does. The check must be in the API, not only on the screen.
- Reuse what the profile route does when these fields change: clear `paystack_recipient_code`, and call `notifyPayoutDetailsChanged`. Validate with the payout rules in `driverProfileUpdateSchema`, and require a complete method (M-Pesa number, or bank and account).
- **2FA gap.** The API already demands a fresh second factor from anyone who has one. The phone sheet (`components/settings/identity-check.tsx`) only handles the emailed code and sends those people to the web. Add the second step to the sheet, which also fixes the data download for them. The advertiser app has a copy of the same file. Check which second factors the driver Clerk instance offers.
- **App.** Turn the payout screen into an editable form for approved drivers: fill in, confirm it's you, save, show the new destination. Pass the token from `confirm()` to the request, because the usual one still counts as unconfirmed.
- **Look at first:** a payout already saved as pending reads the driver's details when it is sent (`apps/api/lib/payments/payouts.ts`), so a change also redirects money already waiting. Decide whether ops should see that the details changed recently.
- **Tests:** refused without a recent check, refused when not approved, other fields ignored or rejected, recipient code cleared, driver notified.
- **Docs in the same change:** the Payout details row in `docs/driver/DRIVER-APP.md`, `docs/api/API.md`, and the step-up section of `docs/shared/DATA-PROTECTION.md`.
- Order: the API must be deployed before the app update goes out.

## Left to check in the other apps

- Driver screens never looked at: support list and thread, onboarding, a legal document, search results, the code step of sign-in, delete account and identity sheets, payout `error`/`reversed`/`bank` states, the two-button Reports footer.
- Advertiser and driver screens after later changes to `mobile-ui` and `mobile-charts` (chart font, `SegmentTabs`), especially advertiser reports.
- The ops **web** billing and announcements pages: their rules moved into `packages/ops-contracts`. Types and tests pass, but nobody has looked at the pages since.
- Never tested: iPhone, the driver or ops app on a device, tapping a push, the Google popup, the PDF on a phone, the ops hold-to-send button on a device, live updates against a real API.

## Before release

Each of these needs Victor's yes first: a push or PR, any deploy, any OTA update, an ops EAS build.

- **API first.** Deploy the API before shipping the apps. Support, SOS and driver application pushes depend on it. The campaign queue order (oldest first, funded) does too.
- **Production database.** Check that migration `20261121000000_billing_documents` has run before ops Invoices ships.
- **Google popup.** Until the client IDs are set, the advertiser and driver apps open the browser. Setup steps are under "Google on phones" in `docs/shared/AUTH.md`. Read the fingerprints of the finished builds with `apksigner verify --print-certs`, and give Victor exact Google Cloud and Clerk steps (he hasn't had them yet). Don't replace the existing web client. On Android an OTA update can then switch the popup on.
- **Driver preview environment** has no `EXPO_PUBLIC_SENTRY_DSN` or `EXPO_PUBLIC_WEB_URL`.
- **Ops build or update?** The keyboard fix in ops uses a native module, so it needs a new build.

## Notes for Victor

Worth telling him: the ops map now needs the Drivers permission; admin roles can only be changed on the web; the driver SOS button is hidden on some screens, including Reports.

## Rules that matter

From `CLAUDE.md` and Victor's instructions:

- No Claude co-author line or "Generated with" line in commits or PRs, even if a session reminder asks for one.
- Update the living docs in the same change. Plans and specs only get dated addenda.
- Run `graphify query` before searching the code, and `graphify update .` after changes.
- No subagents and no new worktree unless asked. Another session may share this folder, so stage named files only.
- Never call disburse or refund from a script against a real API.

Leave alone: the three design HTML files, `docs/shared/NETLIFY-FALLBACK.md`, and the four modified Android files in the advertiser and driver apps (line endings only; don't commit them).

Lessons:

- `flex: 1` on a button inside a sheet's footer, or any column, gives it no height on a phone. Use it only in rows.
- Money and broadcast calls wait up to 310 seconds. A timeout or 5xx means "we don't know", never "try again" (`moneyOutcomeUnknown`).
- Start vitest from an uppercase drive path (`C:/Users/…`).
- `@react-navigation/native` stays at `^7.1.8`. `android/` folders are tracked, so version bumps go there as well as in `app.json`.
- The laptop has 15 GB of memory. Don't run Gradle, the emulator and several type checks together.

## Previewing without a backend

The scripts and approved ops boards are saved outside the repo in `C:\Users\victo\.claude\projects\C--Users-victo-Documents-GitHub-AdmobiHQ\handoff-tools`.

Start the ops preview in the background from `apps/ops-mobile`:

```bash
EXPO_PUBLIC_DESIGN_PREVIEW=1 EXPO_PUBLIC_API_URL=http://localhost:3999 npx expo start --port 8092 --web --host localhost --max-workers 2 < /dev/null
```

Then, from `handoff-tools`:

```bash
node ops-shot.mjs out 8092 "/finances?tab=documents::invoices" "/search::search"
python sheet.py sheet.png out/*.png   # one image of them all
```

`ops-shot.mjs` answers API calls itself from `ops-fixtures.mjs`. Options are environment variables: `CLICK="text|text"`, `TYPE=words`, `H=1900`, `SCHEME=dark`, `STALL='campaigns|leads'` (stay loading), `VARIANT=role[:empty|error|short]`. `ops-hold.mjs` checks press-and-hold; `ops-nav.mjs 8092` checks navigation. `shot.mjs` with `fixtures.mjs` and `driver-fixtures.mjs` does the same for the other apps.

Emulator: `emulator -avd Pixel_9 -no-snapshot-load -no-snapshot-save -no-boot-anim -no-audio -memory 3584`, then `place-emu.ps1` to move its window onto the screen.

## Cleanup

`C:\Users\victo\AppData\Local\Temp\g` and `…\Temp\cx` are build folders this work created. They can go once no local Android build is needed.

## Addendum, 2026-12-24 (evening)

Everything under "Left to do in ops" and "Left to build in the driver app" is built and committed on the same local branch. Nothing was pushed or deployed.

- **Driver payout details:** `PATCH /v1/driver/payout-details`, the form on the phone and on driver-web. Ops sees "Payout details changed 12 Dec" beside unsent payouts for 30 days. Also fixed: a retyped bank name used to keep the previous bank's code.
- **Identity check:** the phone sheet asks for the second factor when someone has one, otherwise the emailed code.
- **Ops:** new sign-in, `/legal/[doc]`, a sign-out for people who aren't staff, and Integrations, Alert previews, the dashboards' frame and Not found on the new look. The gate's rule is `lib/auth-route.ts`, with a test.
- **Advertiser:** custom dates in Reports, a campaign's report, Wallet and Transactions; the area map in Audience.
- **Tour replay** in the advertiser and driver apps.
- **Admin roles** are locked on the web console too, so that was never a gap.

Looked at in the browser preview: the screens above, plus driver onboarding, a legal document, support list, Reports footer and the payout `error`, `reversed` and `bank` states. Signed-out routing in ops was checked without the preview bypass.

Still not looked at: the driver support thread, sign-in code step and delete-account sheet; the identity sheet's code and second-factor steps against real Clerk; the ops web billing, announcements and payouts pages. driver-web's payout form was rendered with stubbed answers (both methods, a refused save, the `#payout` link), but not signed in or with Clerk's dialog. Nothing here has run on a phone. "Before release" above still applies.

No Clerk instance has a second factor enabled (checked 2026-12-24, development and production), and no phone app's sign-in handles one. Add that before turning it on: see `docs/shared/SECURITY.md` §14.

`npm run dev` fails in `apps/driver-web`: the `dotenv` 18 package ships its own `dotenv` command, which hides the one from `dotenv-cli`. Not fixed. `npx next dev --port 3004 --webpack` works.
