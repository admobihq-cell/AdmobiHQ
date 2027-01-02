# Driver SOS / safety incidents

A one-tap SOS on both driver surfaces that files a structured safety incident
with photos and location, alerts ops loudly, and gives ops a dedicated review
queue on both of their surfaces.

Design record: `docs/superpowers/specs/2026-09-06-driver-sos-safety-incidents-design.md`.

## Why it is not a support case

`SupportCase` already has a driver id, a category, a priority, a status
lifecycle, ops assignment, and a message thread, so extending it would have
been the smaller diff. It was rejected for three reasons:

1. **Acknowledgement is the whole point.** An SOS is measured by how fast a
   human sees it (`acknowledged_at`). Adding an ack clock that is meaningless
   for 95% of support rows is worse than a table where every row has one.
2. **Access model mismatch.** `SupportCase` is built around anonymous
   `access_token_hash` grants and an email-keyed `SupportIdentity`, because it
   serves logged-out visitors on the marketing site. An SOS is only ever filed
   by an authenticated driver, or by staff for a driver who phones.
3. **Operational separation.** An SOS must never sit in a helpdesk inbox behind
   billing questions. Its own table means its own nav entry, permission, and
   alerting — filtering discipline is not the only thing keeping an accident
   visible.

## Lifecycle

```
new ──▶ acknowledged ──▶ in_progress ──▶ resolved
 │            │                │
 └────────────┴────────────────┴──────▶ cancelled   (driver only, false alarm)
```

- **new** — filed, nobody has looked. The red clock runs.
- **acknowledged** — an ops user has seen it, or replied to the driver (a team
  note doesn't count). Nothing goes back to `new` after this (400). Stamps `acknowledged_at` and
  `acknowledged_by_email` (first acknowledgement only — re-acknowledging never
  restarts the clock), writes a `system` update, and
  tells the driver (`notifyDriver`: inbox row, live update and push).
- **in_progress** — ops is actively coordinating.
- **resolved** — stamps `resolved_at`, `resolved_by_email`, and **requires** a
  `resolution` note; the API returns 400 without one. Notifies the driver.
- **cancelled** — driver-initiated only. Ops cannot cancel (the API returns
  400); ops resolves.

The driver's copy of a report (`DriverSafetyIncidentDto`) never says who in ops
answered, resolved or wrote a message. Add staff-only fields to
`toOpsIncident`, not to `toDriverIncidentSummary`.

`ACK_TARGET_SECONDS = 300` in `@workspace/ops-contracts` drives the red clock
in the ops list.

Severity is **derived from the incident type** at create
(`SEVERITY_BY_TYPE`), never asked of the driver — someone who has just been hit
should not be classifying their own emergency. Ops can change it.

## Escalation: when nobody answers

| After | Who is alerted | Column |
|---|---|---|
| 3 minutes | All ops staff again: every ops phone, the shared inbox, and staff who get SOS emails | `escalated_at` |
| 10 minutes | **Every ops admin**, by phone alert and email, whatever their alert settings say, plus the shared inbox | `admins_alerted_at` |

There is no backup person to set up. It stops as soon as someone acknowledges,
replies to the driver or resolves it, or the driver cancels. The times are in
`packages/ops-contracts/src/sos-log.ts`.

- **Timer.** `createIncident` (`lib/safety/create-incident.ts`) sends two delayed
  messages to the Vercel Queues topic `sos-escalation`
  (`lib/safety/escalation-queue.ts`). `app/api/queues/sos-escalation` receives
  them. The trigger in `apps/api/vercel.json` connects the two.
- **Who can call it.** Vercel makes a function with a queue trigger private: only
  Vercel Queues can call it. `@vercel/queue` itself checks no signature, so a stage
  is also refused until the SOS has waited its 3 or 10 minutes. A forged call could
  only do what the timer is about to do.
- **A stage is claimed, then finished.** `escalateIncident`
  (`lib/safety/escalate-incident.ts`) sets the column first, and only on a report
  that is still waiting. The team note "No answer after … minutes." marks it as
  finished, so don't reword one without the other. A repeated timer stops only if
  that note is there.
- **A run that died half way.** With the column set and no note, the timer comes
  back. After 300 seconds (the longest the route can run), or on the last try, it
  takes over. Someone may be alerted twice; nobody is missed.
- **What counts as done.** At 3 minutes, one phone or one email. At 10 minutes the
  email to the admins must be accepted, and Expo must accept the alert for at least
  one admin phone if any is registered. A failed email is tried 3 times in the run,
  unless someone answers in between. Otherwise the column is cleared and the queue
  tries again, up to 10 times over at least 7 minutes. Phones that could be reached
  ring each time; the same email to the same people normally goes out once. The third
  email try of each run has its own key, in case Resend remembers a refusal, so a
  second email is possible. On the last try
  the email is enough, and the log says `NO ADMIN PHONE REACHED`.
- **If the last try crashes**, the queue delivers it up to 2 more times
  (`maxDeliveries` in `vercel.json` is 12), and each of those counts as a last try.
- **Admins can't be looked up** (Clerk is down): every ops phone and the shared
  inbox are alerted on each try, and it keeps trying. On the last try that counts
  as done, and the log says `ADMINS NOT FOUND`.
- **Only company addresses.** An admin without one can't open ops, so they get
  nothing.
- **The driver sees none of it.** The line in the thread is an internal note.
- **The timer is set before the answer.** It is what still alerts people if the
  server dies right after saving. The answer waits for it for 2 seconds at most, and
  a second try of the same report sets it again (one timer per stage). If it can't be set, the log says `ESCALATION TIMER NOT SET`; that report is saved and the
  first alerts still go out, but it won't escalate.
- **Only on Vercel.** In development the timer is skipped, so nothing escalates. On
  previews and staging it runs against that environment's database.
- **Known gap:** a server that dies in the moment between saving the report and
  setting the timer alerts nobody, unless the app or staff try again.

### Check before release: live timing is untested

The logic is tested against a database, but no real delayed message has been
sent. On a deployed preview or staging, before production:

1. File an SOS and answer nothing. Ops phones ring again after about 3 minutes;
   every admin gets a phone alert and an email after about 10. Ops shows both times.
2. File another and acknowledge it within 3 minutes. Nothing more arrives.
3. Look in the API logs for `ESCALATION TIMER NOT SET`, `ESCALATION GAVE UP`,
   `ADMINS NOT FOUND` and `NO ADMIN PHONE REACHED`. None should be there. Each is worth a log alert in production.
4. Send a plain `POST` to `/api/queues/sos-escalation`. It must not reach the
   handler: Vercel should keep a function with a queue trigger private.

Vercel Queues is in beta, and a message goes to the deployment that sent it, so
don't delete a deployment within an hour of an SOS.

## When a driver phones

Staff with the `safety` permission use **Log an SOS** (ops web: the SOS page; ops
phone: the Respond tab and All incidents). It starts as `new` and sends the same
alerts as one from the app, including the escalation: logging it is not answering it.

- **Find the driver** by name or number (`GET /v1/safety-incidents/drivers?q=`:
  name, number and any open report only), or type a name or number. A typed number
  is kept even when a driver is chosen: they may be calling from another phone.
- **Already open.** If that driver, or that number, has an open report, staff are
  sent to it first and have to choose to log another (`409` with
  `open_incident_id`, until `confirmed`).
- **Double taps.** `client_request_id` files one emergency however often it is sent.
- **With an account** the driver sees the report in their app, and can cancel it,
  without any staff name. **Without one** there is nobody to reply to: the reply
  box becomes team notes, a public reply is refused (400), and their number is
  shown to call.
- Ops sees "Logged by …" and the place they gave (`reported_place`).

## Surfaces

| App | Entry | Screens |
|---|---|---|
| driver-mobile | Global FAB mounted in `app/_layout.tsx` + a row in Account | `app/sos/index.tsx`, `app/sos/[id].tsx` |
| driver-web | Global FAB mounted in `components/shell/app-shell.tsx` | `app/(shell)/sos`, `app/(shell)/sos/[id]` |
| ops | `SOS` nav item, above Support | `app/(dashboard)/sos` (with Log an SOS), `app/(dashboard)/sos/[id]` |
| ops-mobile | Respond tab | `app/(ops)/sos/index.tsx`, `[id].tsx`, `new.tsx` |

driver-web's report screen is laid out for a desktop, not as a port of the
phone screen: a page header, then a two-column grid with the form on the left
and the **Call 999** card in a 340px right rail. The card stays *first in the
DOM* so it is still the first thing on a phone and the first thing a screen
reader reaches — the grid coordinates (`lg:col-start-2 lg:row-start-1`) only
move it visually. The file input deliberately omits `capture`: forcing the rear
camera hides the gallery, and a driver filing after the fact usually already
has the photo.

Both driver FABs are mounted **once per app**, not per screen, so a screen
added later gets it for free. They are hidden on auth, onboarding,
profile-setup, and the SOS screens themselves. The mobile one also hides where it
would cover a form, a reply box or a footer button (`HIDDEN_PREFIXES`).

**The FAB only navigates — it never files an incident.** That is what makes an
always-present control safe: nothing reaches the ops queue until the driver
picks a type and submits, so a pocket-tap costs a dismissed screen rather than
a false alarm someone has to stand down.

Both driver surfaces put a `tel:999` button *above* our own form, with copy
stating Admobi is not an emergency service.

## Location

**Snapshot at submit.** `expo-location` on mobile, `navigator.geolocation` on
web, both with an **8 second timeout**. Permission denied, unavailable, or
timed out all file the incident anyway with null coordinates, and ops sees
"location unavailable". **The report is never blocked on a fix.**

**Re-ping while open.** Neon is this platform's main compute cost driver, so
the loop is deliberately cheap:

- Interval **120 seconds**.
- Only while the status is non-terminal **and** the app/tab is foregrounded
  (`AppState` on mobile, `document.visibilityState` on web). No
  `expo-task-manager`, no background task, no always-on location permission.
- The server writes **one UPDATE of three columns** (`last_lat`, `last_lng`,
  `last_location_at`). There is **no ping-history table** — ops sees the
  current pin move, not a breadcrumb trail. Do not start appending; if a trail
  is ever needed it gets its own table.
- `POST /v1/driver/sos/[id]/location` returns **204 and writes nothing** if the
  incident is terminal, or if `created_at` is more than **6 hours** ago. The
  age cap self-terminates a client that never saw the resolve — a phone left in
  a drawer cannot ping forever. The check runs *before* body parsing, so a
  stale ping costs one indexed read.

## Photos

Up to **4** per incident, **8MB** each, `image/jpeg | image/png | image/webp`.
Stored through `apps/api/lib/safety/incident-photo-storage.ts`, a thin wrapper over
the shared `apps/api/lib/storage/private-media.ts` helper — Cloudinary `authenticated`
delivery type, signed URLs minted and fetched server-side only. Clients only
ever see the DB-assigned photo id; the `cloudinary_public_id` never leaves the
API.

Up to four a report. The limit is checked again with the report locked, so photos sent together can't pass it.

**Photos upload *after* the incident is created**, from the tracking screen. If some fail, the driver is told how many
and asked to describe them in a message instead. The phone gives up on a photo after 60 seconds and on any other SOS
request after 20, so a dead connection never means an endless wait.
No answer to **Send SOS** doesn't mean it didn't arrive, so both driver apps then look for the report
(`justSentReport` in `@workspace/ops-contracts`) and open it if it's there. Only if it isn't do they say it may not have
reached the team. The phone app then offers to call 999.
Ops is alerted the moment the driver taps Send — waiting on four image uploads
before alerting anyone would be the wrong trade in an emergency, and a failed
upload must never lose the report.

## Alerting

| Channel | How |
|---|---|
| Push to all ops devices | `notifyOpsStaffAlert({ type: "safety", … })` with title/body/channel/colour overrides. `channelId: "safety"`, red, high priority. |
| Admin email | `sendAdminEmail` + `lib/email/templates/SafetyIncidentAlert.tsx` — tappable phone number, maps link, direct ops link. |
| Driver, on ack, resolve and an ops message | `notifyDriver` (an ops message sends type `sos_message` and never quotes the text; internal notes send nothing): a `DriverNotification` row, a live update, and a push that opens `/sos/[id]`. |

ops-mobile registers a **MAX-importance `"safety"` Android channel** in
`lib/push-notifications.ts`. Without a registered channel Android silently
routes the push to the default one and the heads-up banner never appears — the
alert looks delivered in the Expo receipt and is invisible on the device.

`bypassDnd` is deliberately **not** set: it needs `ACCESS_NOTIFICATION_POLICY`
in the Android manifest (which ops-mobile does not declare), so it would force
a native rebuild for a flag that also requires the user to grant Do Not Disturb
access by hand.

All alerting starts once the report is saved and runs on after the response
(`createIncident`), each part on its own. Only setting the escalation timer is
waited for, for 2 seconds at most. A failed alert never fails the report or stops
the other alerts.

## Permission and rollout

- Ops permission key: **`safety`**. Org admins have it implicitly; members need
  it granted under Team → Roles. The additive SQL grants it to the seeded
  Member role automatically.
- **No platform flag.** SOS was briefly built behind an `sos` flag and that
  was removed: a driver's route to reporting an accident must not depend on a
  toggle someone can forget to turn on, or that gets switched off during an
  unrelated incident. The FAB is live on both driver surfaces the moment the
  build ships, which means **the API must be deployed before the driver
  clients are** — see Deploying below.
- Audit entity type: **`safety_incident`**, written on create and on every ops
  status change. Location pings write **no** audit event — one every two
  minutes would drown the activity trail.

## Deploying

Schema ships as additive SQL, **never `prisma migrate`** (the Neon DB is shared
with self-hosted n8n):

```bash
npm run db:safety-incidents -w web        # dev
npm run db:safety-incidents:prod -w web   # production
```

The script is idempotent — every statement is `IF NOT EXISTS` or guarded — so a
second run is a no-op. **Run it before the API deploys**, or every SOS route
500s on a missing table.

Then deploy in order: **api first**, then ops, driver-web, and the two mobile
OTA updates (`NEXT_PUBLIC_API_URL` is inlined at build time — see
`docs/shared/FEATURE-INVENTORY.md`).

**This order is now load-bearing.** With no platform flag there is nothing
holding the driver-facing button back: the moment a driver client ships, every
driver sees a live SOS button. If the API is not already deployed with the
`/v1/driver/sos/*` routes and the tables created, the button opens a form whose
Send fails — the worst possible outcome for this particular feature. Ship the
SQL and the API, verify a real submit, and only then ship the driver clients.

**Mobile is OTA-only — no native rebuild.** `expo-location` and
`expo-image-picker` are already configured with permission strings in both
apps' `app.json`, Android already declares `ACCESS_FINE_LOCATION` /
`ACCESS_COARSE_LOCATION`, and the new notification channel is created by a
runtime call. Pass `--environment preview` to `eas update`.

## Deliberately not built

- Background location, geofencing, breadcrumb trails.
- Paging rotas, SMS/WhatsApp alerting.
- An embedded map in the ops detail view — it ships coordinates plus a Google
  Maps deep link, which always works.
