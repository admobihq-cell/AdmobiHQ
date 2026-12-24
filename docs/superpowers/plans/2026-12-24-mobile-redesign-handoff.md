# Mobile redesign and parity: handoff

Written 2026-12-24 on branch `feat/mobile-redesign`, last code commit `12e73b47`. The branch is local only: not pushed, no PR, nothing deployed, no over-the-air (OTA) update sent.

## The goal

Bring the three phone apps up to par with the web apps and the API, in both look and function: `apps/customer-mobile` (advertiser), `apps/driver-mobile`, `apps/ops-mobile`, in that order.

What Victor asked for along the way:

- All three design canvases are approved, including the ops tab bar. The exports are the untracked `Admobi {Advertiser,Driver,Ops} Design Direction.html` files in the repo root.
- Sign-in offers two choices, Google or email. Google should open as a popup, with no lag afterwards.
- Native behaviour, such as swiping from the edge to go back.
- Privacy, terms and the other legal documents inside the app.
- The keyboard never covers an input.
- Loading placeholders match the screen they stand in for, in every app.
- PDF reports in the driver app.

## Where it stands

| App | State |
|---|---|
| Advertiser | Built. Android build 0.0.7 finished. |
| Driver | Built, with PDF reports. Android build finished (runtime 0.0.2, versionCode 13). It lacks the A4 fix (`b7e276ab`), which needs an OTA update. |
| Ops | Mostly built, version 0.0.6. No new build made. |

Install links: [advertiser](https://expo.dev/artifacts/eas/QJ5SbqexW2GUqTfrYfY8ypm8bsm1lsRNuvjc2H_iFlc.apk) · [driver](https://expo.dev/artifacts/eas/CdrKIpjaALuU8ABEmVGSS1PPv3XqIB1GnLtFEIvrEaw.apk)

Done in ops: tabs by permission with Browse, one swipe-back stack, shared lists/records/forms, Overview by role, Needs you, Money (payouts, refunds, ledger, wallets, Paystack, tools), campaign and driver review, SOS, support, quotes and invoices, search, announcements (templates and chosen advertisers), live updates. Platform flags are in Account. Details are in `docs/ops/MOBILE-OPS.md`.

## Left to do in ops

1. **Sign-in.** Today it is email code only (`components/auth/SignInForm.tsx`, `SignUpForm.tsx`, `AuthFormKit.tsx`).
   - Copy the driver's pattern: `apps/driver-mobile/components/auth/{WelcomeScreen,EmailAuthScreen,GoogleButton,AuthLegalLine}.tsx` and `app/sign-in/`. Keep the fixed `@admobihq.com` ending on the email field.
   - **Settle first:** `docs/shared/AUTH.md` records ops as "no Google". Victor's request for two choices was general, so confirm it covers ops, then update that doc.
   - Google can use the browser through `useSSO` in `@clerk/clerk-expo` 2.20. The Clerk upgrade and native popup were approved for the advertiser and driver apps only.
   - Google is on in the ops *test* Clerk instance. The live one is unchecked. The redirect `admobihq://sso-callback` probably has to be allowed in Clerk.
   - Someone outside the company who signs in lands on `app/(customer)/index.tsx`, which has no sign-out button. Give it one.
   - `@react-navigation/native` is not a dependency of ops: use `useNavigation` from expo-router with `beforeRemove` (see `lib/use-leave-guard.ts`).
2. **Legal documents.** Add `/legal/[doc]` using `LegalView` from `@workspace/mobile-ui`, as in `apps/driver-mobile/app/legal/[doc].tsx`. `AuthGate` in `app/_layout.tsx` must let it through both signed in and signed out. Link it from Account.
3. **Screens with the old look:** `settings/integrations.tsx` and `components/settings/integration-sheet.tsx`, `notification-preview.tsx`, parts of `components/dashboards/dashboard-screen.tsx`, `(customer)/index.tsx`, and the old pieces in `components/ui.tsx` (`Screen`, `Card`, `Title`, `IconBox`, `EmptyState`) once nothing uses them.
4. **Closing note.** Add a dated addendum to `2026-11-11-mobile-parity-b-ops.md`. Don't rewrite its steps.

Left out on purpose: the demo vehicles on the ops phone map (lowest priority in the plan), driver tour replay.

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

## Questions for Victor

- Approved drivers can't edit payout details in the app, because the API refuses it. The approved board shows them editing. Which is right?
- Should the ops app offer Google sign-in?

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
