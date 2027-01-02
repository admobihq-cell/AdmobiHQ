# Customer mobile (`apps/customer-mobile`)

Expo customer product twin of the web app at **`app.admobihq.com`**.

**Clerk sign-in is live** (email code + Google, same customer instance as `apps/customer-web`), always on. Full reference: [AUTH.md](../shared/AUTH.md). Ops staff mobile is at [`apps/ops-mobile`](../../apps/ops-mobile) (separate, ops Clerk instance, also always on).

**Builds, APKs, OTA:** [MOBILE-BUILDS.md](../shared/MOBILE-BUILDS.md)

---

## Local development

```bash
npm install
npm run env:pull -w customer-mobile   # optional; falls back to local defaults
npm run dev -w customer-mobile        # Metro on port 8082
npm run dev:clear -w customer-mobile  # same, clears Metro cache
```

Or with the rest of the stack: `npm run dev:all` (starts ops-mobile, customer-mobile, and driver-mobile).

Metro for this app listens on **port 8082** (ops **8081**, driver **8083**) so `npm run dev:all` can run all three. Dev scripts use `--host lan` so physical devices on the same Wi‑Fi can load the dev client (scan QR or open the network URL). If Expo CLI crashes on startup with `Body is unusable`, retry with `expo start --port 8082 --offline` (disables LAN).

---

## Navigation and look

Four tabs: **Home**, **Campaigns**, **Wallet**, **Account** (`app/(tabs)`). Everything else is a
screen pushed over them from the root stack: `/campaigns/[id]`, `/campaigns/new`, `/calendar`,
`/map`, `/media`, `/reports`, `/search`, `/legal/*`, `/notifications` and `/settings/*`. `/settings/billing` redirects to `/billing`, so old
links keep working.

Colours, type, buttons, cards, headers and the tab bar come from `@workspace/mobile-ui`
(`packages/mobile-ui`), shared by the three phone apps. Terracotta is kept for money; the
primary button is ink. Pill labels, the Draft → In review → Approved → Live line and the
second line of a campaign come from `lib/campaign-view.ts`.

**Going back.** Every pushed screen uses the native stack, so the iPhone edge swipe and Android's
back work without extra code. Three places need more, and follow these rules:

- A screen that keeps steps in its own state (campaign wizard, email sign-in) uses
  `usePreventRemove`, so a swipe goes back one step. Leaving the wizard's first step saves the draft; if that
  fails, the person can stay or leave without saving.
- Sheets (`Sheet` in mobile-ui) close with Android's back or by dragging the handle or title down.
  Opening one right after closing another is safe: iOS would drop it, so `Sheet` waits its turn.
  `onClose` may refuse (unsaved changes, still saving): a dragged sheet then slides back.
- `Screen` shows the refresh spinner only when someone pulled for it.
- To leave pushed screens for a tab, use `goToTab` (`lib/navigation.ts`). `router.replace` on a tab
  path stacks a second copy of the tabs.
- Tapping the tab you're on scrolls it to the top (`useScrollToTop` with `Screen`'s `scrollRef`).

**Product tour.** After the first sign-in a short tour opens Home, the campaign wizard, the wallet and
Account, and points at what to do there. Account → Product tour (`/tour`) replays it and has a chapter for
each other task. When you move or rename something a chapter describes, update `lib/tour-chapters.ts` and keep
its `TourTarget`. See [PRODUCT-TOUR.md](../shared/PRODUCT-TOUR.md#phone-apps).

**Keyboard.** Android draws the app edge to edge, so the window doesn't shrink for the keyboard and
React Native's own `KeyboardAvoidingView` can't be relied on. All three apps use
`react-native-keyboard-controller`, with `KeyboardProvider` in the root layout. In this app `Screen`
and `Sheet` do the work: the focused field scrolls clear and the footer rides on top of the keyboard.
A form outside them uses `KeyboardAwareScrollView`. Don't put that inside a `KeyboardAvoidingView`:
both make room, so the screen moves twice.

`@react-navigation/native` is a direct dependency at **the same range Expo Router uses**. A newer
range installs a second copy, and hooks from it can't see the app's navigator.

**Signing in.** `/sign-in` offers two choices, Google or email; `/sign-up` is the same screen. Email
opens `/sign-in/email`: an address with an account gets a code, a new one is asked for a name and an
optional company first, as on the web. Google opens as an account picker over the app once its client IDs are set, and in the browser until
then ([AUTH.md](../shared/AUTH.md#google-on-phones)). While it is in progress the same screen stays up with
its button turning until Home fades in, and closing Google returns to the two choices without an error.

`AuthGate` shows the splash only until the first screen. After that the navigator stays mounted, because Clerk
reports "not loaded" for a moment whenever the session changes.

**Coming back from the browser.** Google (`admobihq-app://sso-callback`) and Paystack
(`admobihq-app://payment-return`) end on links that aren't screens. `app/+native-intent.ts` stops the router
opening them; the screen that opened the browser carries on. If Android closed the app meanwhile, a payment opens
its own screen instead. A new link of this kind goes in `lib/browser-return.ts`, or people see "We can't find that page".
Both browsers open with `createTask: false`, or Android shows the launch screen on the way back.

**Legal documents.** `/legal/privacy` and `/legal/terms` show the published documents inside the app,
offline too. They're linked from Account, Your data and the line under the sign-in choices, and open
without signing in. The text lives once, in `packages/ops-contracts/src/legal.ts`, which the website's
`/privacy` and `/terms` render as well; a document added there appears in the Account list by itself.
`AuthGate` lists the screens anyone may open (`PUBLIC_SCREENS`).

**Design preview.** `EXPO_PUBLIC_DESIGN_PREVIEW=1 npx expo start --web` skips sign-in in
development builds only (`lib/env.ts`), so screens can be looked at in a browser with a stubbed
API. It has no effect in a release build.

---

The eye beside the main amount hides every amount in the app. See [Hiding amounts](../shared/HIDDEN-AMOUNTS.md).

While our API is down, the app shows what it saved and greys the buttons that send something. See [When Admobi can't be reached](../shared/API-DOWN.md).

## Map

The **Map** (`app/map.tsx`) opens from Campaigns for everything that's live, or from one campaign
(`/map?campaign=4`). **Areas** come from the campaigns' own markets, drawn as circles by
`marketCircle` in `@workspace/geo` (`market-areas.ts`; h3-js stays out of the phone bundle). **Routes**
and **Proof of play** are off by default and marked **Sample**: they're example data, as on the web.

`components/maps/customer-map.tsx` picks the renderer: MapLibre React Native in a development or EAS
build, a WebView with MapLibre GL in Expo Go, an iframe on Expo web. All three draw `map-data.ts`.

---

## Env

| Variable | Required | Notes |
|----------|----------|--------|
| `EXPO_PUBLIC_APP_URL` | Optional | Web customer origin (`http://localhost:3002`) |
| `EXPO_PUBLIC_API_URL` | Yes (for support, announcements, flags, push) | Business API |
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | Required | Customer Clerk publishable key (mapped on `env:pull`) |
| `EXPO_PUBLIC_CLERK_GOOGLE_*` | Optional | Google account picker, see [AUTH.md](../shared/AUTH.md#google-on-phones) |

---

## Identity

| Platform | ID |
|----------|-----|
| iOS | `com.admobihq.app` |
| Android | `com.admobihq.app` |
| Scheme | `admobihq-app` |
| EAS slug | `admobihq-app` |

`lib/auth/use-customer-session.ts` persists an `anonymousDeviceId` (via `getOrCreateDeviceId()`), sent as `anonymous_device_id` on support cases and used for push-token rows. `<AuthGate>` keeps every screen, support included, behind sign-in, so support cases are listed by account.

### Team, roles, and invitations

Parity with customer-web:

| Screen | Notes |
|--------|-------|
| `app/settings/team/index.tsx` | Org rename, invite, member roles, transfer ownership, remove, invitations (resend / revoke, declined shown with **Ask again**), and admin access requests (approving grants the "Admin" role — an org can have several) |
| `app/settings/team/roles.tsx` | Create, edit and delete org roles; editing a shared starter clones it for the org. Owner-only. **What each role can do** explains Owner, Admin and Member |
| `app/settings/activity.tsx` | Org activity feed, with search and the kind, period and order dropdowns, as on the web. Hidden from Settings without `activity:read` |
| `app/settings/account.tsx` | Profile: name, username, sign-in methods, whether two-factor is on, signed-in devices, leave or delete the organization, delete the account. Deleting asks for DELETE to be typed |
| `app/settings/billing-details.tsx` | Billing email and KRA PIN. Needs `billing:read` to see, `billing:write` to change |
| `app/settings/data.tsx` | Your data: choose sections, download the PDF, past downloads, ask for deletion |
| `app/invitations/[token].tsx` | Review an invitation, then Accept or Decline — never auto-accepts. Opens signed out, and signing in comes back to it (`lib/auth/pending-invitation.ts`) |

**Confirming it's you.** The API refuses a data download, deleting an account and deleting an
organization unless the person was checked in the last 10 minutes. `useIdentityCheck()`
(`components/settings/identity-check.tsx`) emails a code through Clerk, or asks for the person's second
factor when they have one, then hands back a token
getter that skips the cache, because the cached token still says they weren't checked.

Capability comes from [lib/use-org.ts](../../apps/customer-mobile/lib/use-org.ts) (`useOrg` / `useOrgPermissions`) and the shared `orgCan()` helper — the same contract customer-web uses. The campaign wizard hides *Submit for review* without `campaigns:submit`.

**Invitation deep links.** Invite emails point at `https://app.admobihq.com/invitations/<token>`. `app.json` claims that path via Android `intentFilters` (`autoVerify`) and iOS `associatedDomains`, so the app opens it directly once customer-web serves the matching `/.well-known` files — see [DEPLOYMENT.md](../shared/DEPLOYMENT.md). Until those env vars are set the link opens in the browser, which still works. `admobihq-app://invitations/<token>` always works.

---

### When an account is restricted

The same rules as the web: [APP.md § When an account is restricted](./APP.md#when-an-account-is-restricted). `components/account-gate.tsx` puts the restricted screen on top of the app, so it opens where it was once the restriction is lifted. A suspended organization's members see a notice on Home, Campaigns, Wallet, Media, Team, Roles, Billing details and in a campaign, and the buttons they can't use are off. The shared parts are in `packages/mobile-ui/src/account-restriction.tsx`.

## Home tab

`app/(tabs)/index.tsx`, top to bottom:

- **Wallet band** — available balance and what's held for campaigns, with View wallet, Top up,
  New campaign and Calendar. Actions the viewer's role can't use are left out.
- **Needs attention** — anything our team sent back, then the shared rules in
  `@workspace/ops-contracts/attention` (short or low funds, delivery behind plan), the same
  function customer-web's Overview calls.
- **Results** (`components/home/results-card.tsx`) — for 7, 30 or 90 days, all time or two dates: spent (`billing:read`),
  estimated impressions and delivery (`reports:read`), each with its change, and one chart (Spend, Impressions or
  Plays) with the period before dashed beneath. The wallet and Needs attention always cover the last 30 days.
- **Campaigns** — up to three: live, then in review. A live one shows when it ends and how much of the whole flight has
  been delivered, the same figure as the Campaigns tab.
- **Coming up** — the next four scheduled flights.
- **Name your workspace**, then **Finish your profile** — one at a time, once each per person on this phone
  (`components/home/setup-nudge.tsx`), under the web's conditions; the first also needs `org:manage`.
- **Recent activity** — the merged inbox (`useCustomerInbox()`); opening a row marks it read.

An organisation with no campaigns sees a three-step introduction instead of the lists.
Pull-to-refresh refetches everything the viewer may read.

The balance comes from `/v1/customer/finance/summary`; without `billing:read` it shows a dash
and no request is made.

**Wallet** (`/billing`) shows the available balance and what's held for campaigns, how long the
balance lasts at the last 30 days' spend, the total spent over a chosen range with its change and split by campaign and by type, the
latest transactions, **Where your money is** (the same all-time breakdown as web billing), planned
spend, and money in and out by month. Three lists open over it: `/wallet/transactions` (search,
type, dates, sort), `/wallet/invoices` (receipts, plus quotes and invoices from the account manager,
as PDFs) and `/wallet/statements`. Web links still work: `/billing?tab=invoices` opens that list and
`/billing?topup=5000` opens the top-up sheet. Opening a quote or invoice from the account manager
offers **Pay** or **Accept**/**Decline** under the same rules as the web (`billing:write`, and the
`invoice_payments` flag for Pay); `/billing?tab=invoices&document=ID` opens one. **Request a refund** (`billing:write`) opens a support
case, as on the web. Amount rules, suggested amounts and labels are shared with the web in
`@workspace/ops-contracts/wallet`.

**Paying.** Top-ups, campaign payments and invoice payments go through `openCheckout` (`lib/payments.ts`): the app
opens `/wallet/payment/[reference]`, then Paystack's page in the in-app browser. That screen checks
`GET /v1/customer/payments/:reference` every 3 s for up to 5 minutes, and again whenever the app
comes back to the front. Coming back drops a check still in progress, because Android may have put the app to sleep and
lost its answer. The app starts checkouts with `?from=app`, so Paystack ends on `GET /v1/public/payment-return`, which opens the app;
when Chrome won't do that by itself the page's button does. Leaving it is safe: a notification arrives when the payment lands. If the money landed but the campaign didn't go to review
(its space went, or more is due), the screen says so and opens the campaign (`campaignSubmitted: false`).
For an invoice the screen names the invoice, never the wallet, and leads back to it.

**Pay at submission.** The review step shows the budget, what's in the wallet and what's left or due.
If the wallet doesn't cover it, a sheet offers **Pay KES {due} and submit**; on success the server has
already funded and submitted the campaign. The server decides: a `402` with `dueKes` replaces the
app's own figure, and `owedKes` says how much of it is an older debt. A campaign that was funded
before (sent back for changes) isn't charged again.

**Delete and withdraw.** The campaign screen offers **Delete draft** on drafts
(`campaigns:write`) and **Withdraw** on a campaign that hasn't run yet
(`campaigns:submit`; rule `canWithdrawCampaign` in `@workspace/ops-contracts`,
same as web and the API), each behind a confirm. Withdrawing returns the
unspent budget to the available balance. Details in [APP.md](APP.md).

---

## Campaigns

API-backed against `/v1/customer/campaigns` (same contracts as customer-web):

- **List / detail / calendar** — real data; pills include derived flight phase (`scheduled` / `live` / `completed`). Above the list: budget committed (funded campaigns), the next flight and all-time estimated impressions (`reports:read`). A draft says what it needs next (`BRIEF_NEXT_STEP`, shared with the web) and a scheduled campaign says Funded or Not funded. The list filters by All, Live, In review, Needs you, Scheduled, Drafts and Completed. The detail shows delivery against plan for people with `reports:read`. A key under the calendar names its colours. Moving or planning a flight on the calendar needs `campaigns:write`, and neither can put a flight in the past.
- **New artwork and copies** — the detail also has Replace on each file of an approved campaign, Duplicate, Extend and Add budget, and the linked campaigns, with the web's rules, words and feature switches ([APP.md](./APP.md)). A `/campaigns/<id>?copy=duplicate` link opens the question here too.
- **Create / edit** — full-screen four-step wizard at `/campaigns/new` (resume with `id` param): Brief, Artwork, Budget, Review. Drafts save themselves 0.8 s after a change once they have a name; saves run one after another so a draft is never created twice, and send only the fields changed here, so a teammate's edits survive. Editing always starts from a fresh copy. The budget is locked once the campaign is paid for. Artwork comes from the phone (`expo-image-picker`, images and video) or the **Media Library** (`media:read`); formats are PNG/JPG/GIF/MP4 only (from `CREATIVE_SPECS` in `@workspace/ops-contracts`).
- **Watching artwork** — tapping artwork in a campaign, an artwork change or the media library opens it full screen, and
  videos play (`components/media/artwork-viewer.tsx`, a WebView, sent with a fresh token). In the picker the small
  button on a file views it; tapping the file still chooses it. A file just picked from the phone plays once it's uploaded.
- **From our team** — shows ops `review_reason` verbatim when status is `changes_requested` or `rejected`.
- **Multi-select brief** — Markets and Objectives are toggle chips (several can be on), stored as `", "`-joined lists with the first as primary; same contract as web, see `docs/customer/APP.md`.
- **Wizard header + creative sections** — the step header (a labelled bar per step and "Step N of 4 · name") is rendered *above* the `ScrollView`, so it stays pinned while a long step scrolls. The creative step mirrors web: one section per panel (taxi top 3:1, bike box 1:1) with its own add button, checked against that panel's spec (`checkCreativeDimensions`), grouped by `creativesForPanel`; unfitting files get a "Doesn't fit this campaign" section. *Skip for now* is allowed without art; *Submit for review* is disabled until `missingPanels` is empty. Thumbnails use `resizeMode="contain"` so a 3:1 banner isn't cropped.
- **Booking space** — the Budget step mirrors the web: ad length, the area by time-of-day grid
  (`footfall-picker.tsx`), bikes, and what the budget buys (`budget-result.tsx`). Sums and availability come
  from `previewBooking()` in `@workspace/ops-contracts` and `GET /v1/customer/slots`; rules in [APP.md](APP.md).
  If the space goes to someone else before paying, the wizard returns to this step and says so.
- **PDF export** — parity with customer-web. The detail screen offers
  **Proof of play** on approved, dated campaigns; the calendar shows the
  active-budget total and downloads the **budget statement**. Both go through
  `useDownloadPdf()` → `File.downloadFileAsync()` (`expo-file-system`), which
  streams to the cache with the bearer token attached, so a multi-page PDF
  never sits in JS memory and no base64 round-trip is needed. The bytes are
  checked for the `%PDF` magic number before sharing — a download helper
  writes whatever the server sent, and a 401 or the 409 an unapproved campaign
  returns would otherwise be saved as a "PDF" that is really a JSON error.
  Delivery is the OS share sheet (`expo-sharing`): there is no "save to
  Downloads" on iOS, so sharing is how a file leaves the app on both platforms.

## Reports, media and search

- **Filters, periods and orders are dropdowns** (`SelectChip` in `packages/mobile-ui`, also used by the driver app): a chip says what is chosen and opens the
  list, and turns dark when it filters something out. Several sit in one `ChipScroll` row. `ChipRow`, with every choice in
  view, is only for the parts of one screen, such as the report tabs. Campaigns adds a red **Needs you** chip beside its
  Status dropdown while something waits on the person.
- **Reports** (`app/reports`, from Home and Search) has the web's five tabs, filters and permissions:
  `reports:read` to open, `billing:read` for money. Delivery and Campaigns export CSV through the
  share sheet. A campaign's own report (`/reports/campaigns/[id]`) downloads the report and
  proof-of-play PDFs. The period is a preset or two dates from the calendar (`usePeriod`, also used by the
  Wallet and Transactions). The Audience grids are laid out like the one in the booking step, with each time of day's hours, but show
  the campaign's own estimated impressions. The Audience tab draws the areas shaded by impressions (`market-map.tsx`): a
  plain drawing, so it needs no map tiles. Wording and the spend-pace rule are shared from `ops-contracts/report-format`.
- **Saved views** — the **Saved views** chip on Reports saves the tab, period and filters, and opens, renames, deletes or sets the one
  that opens by itself (`useSavedViews`, `GET/POST /v1/customer/saved-views`, the same list as the web). The default opens only
  when Reports was opened without a tab or filter in the link and nothing has been chosen yet. A filter that no longer works, such as a
  deleted campaign, is left out and named in a note. `/reports` takes the web's link parameters (`tab`, `range`, `from`, `to`, `campaign`…).
- **Media library** (`app/media.tsx`, from Campaigns and Search): upload several files, folders, stars,
  filters, rename, move, delete, as pictures or a list (remembered on the phone). `?add=1` opens with the upload choices. A folder is the same screen with `?folder=3`, so going back leaves it.
  Changes need `media:write`.
- **Search** (`app/search.tsx`, from Home) calls `GET /v1/customer/search`, the web palette's endpoint,
  and offers shortcuts before you type, including Top up wallet, Upload media and Contact support.

---

## Support

`app/settings/support/*`: your requests (Open, then Closed, each with its topic and the day it was opened), a new request (topic, an optional campaign or payment to tag,
subject, message) and the conversation. A request opened on the web can be read and answered here:
`lib/support.ts` falls back to the account token when this phone has no per-case token. A reply from
our team arrives as an email, a notification and a push that open the conversation; replying to a
resolved request reopens it.

## Live updates

`components/live-updates.tsx` holds the `/v1/customer/live` stream while the app is open and refreshes
whatever an event makes stale (`customerKeysForEvent`, shared with the web). The stream closes when
the app leaves the screen; coming back reconnects and refreshes everything it covers. There are no
in-app toasts: the phone's own push banner is the alert. The hook, `useLiveEvents` in
`@workspace/mobile-ui`, needs `expo/fetch`, because React Native's `fetch` can't read a stream.

---

## Notifications + push

- **Merged inbox** (`useCustomerInbox`) — announcements + `/v1/customer/notifications`, newest-first; row tap marks read and follows `href` (e.g. `/campaigns/:id`); the dot on the right switches one row between read and unread. A dropdown filters by All, Unread or category, and **Show older notifications** loads the next page of both feeds. The unread count is the server's. If either feed fails, the screen says so instead of "all caught up".
- **Notification settings** (`/settings/notifications`) — a phone and an email switch for each optional message, and **Who gets the reports** for people with `org:manage`. Rules and wording are shared with the web: see [APP.md](./APP.md#notification-choices-report-recipients-and-share-links). The **Share link** button on a campaign's report is the same too, with the phone's share sheet.
- **Feedback links** — `/feedback/[token]` in the app opens the web form in the in-app browser, then goes back. Works signed out.
- **Push deep links** — `usePushRegistration` reads `data.href` from cold start, background, and foreground taps; sign-in re-registers so `clerk_user_id` is linked immediately (`userId` in effect deps), and signing out sends `signedOut: true`, which stops the last account's alerts. Permission is asked for once per launch.

---

## Building an APK for the team

From **`apps/customer-mobile`** (not repo root):

```powershell
npx eas-cli login
npx eas-cli build -p android --profile preview
```

Download the APK from the EAS dashboard when the build completes. See [MOBILE-BUILDS.md](../shared/MOBILE-BUILDS.md) for OTA updates, local debug APKs, and ops app builds.
