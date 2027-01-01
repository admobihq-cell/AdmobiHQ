# Security Testing Runbook

How to attack Admobi the way a real attacker would — safely, against local, and
reproducibly. Three layers, cheapest and safest first:

1. **Automated attacker suite** (`npm test`) — runs on every change, no setup. Start here.
2. **Burp Suite** — manual, for authorization / IDOR probing across actors. Highest value.
3. **OWASP ZAP** — automated spider + active scan, for injection / XSS / headers.

Architecture recap (why the target is the API): every frontend is UI-only; all
business data flows through `apps/api`. So the thing you attack is the **API at
`localhost:3003`**. The browser apps are how you (a) generate traffic and (b)
mint a session token. See [SECURITY.md](../shared/SECURITY.md) for the controls
you're testing.

---

## 0. Safety — read before every session

Active scanners fire destructive payloads (bulk delete, injection, tampering)
thousands of times. Get this wrong and you corrupt real data.

- **Confirm the target DB is NOT production.** From `apps/api`, check the host of
  `DATABASE_URL` in `.env.local`:
  ```bash
  cd apps/api
  node -e "const u=new URL(process.env.DATABASE_URL||require('fs').readFileSync('.env.local','utf8').split(/\r?\n/).find(l=>l.startsWith('DATABASE_URL=')).split('=').slice(1).join('=').replace(/^[\"']|[\"']$/g,'')); console.log(u.hostname, u.pathname)"
  ```
  Prod Neon lives in `.env.production.local` — it must **never** appear in
  `.env.local`. (This project has had staging point at prod before. Check first.)
- **Automated suite (layer 1)** runs only against a database on this computer, and
  refuses any other. Give it with `DATABASE_URL` on the same line as the command. **ZAP active scan (layer 3)** must run
  against a **throwaway DB** (a fresh Neon branch you can delete), never dev.
- **Use Paystack test keys and a dev Clerk instance.** Never point tooling at
  `api.admobihq.com` or any live third party (Clerk, Paystack, Cloudinary, Neon).
- Scan `http://localhost` only. Scope every tool to it explicitly.

---

## 1. Layer 1 — the automated attacker suite (run this first, every time)

These suites already attack the app: they seed two orgs and fire cross-org
reads/writes/PDF requests at the real handlers against a real DB, asserting
`404`/`403`. This is the Burp Autorize test, reproducible.

```bash
cd apps/api            # uppercase drive letter on Windows, or every test errors
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/<name>" npx vitest run \
  app/v1/customer/finance/finance.test.ts \
  app/v1/customer/reports/reports.test.ts \
  app/v1/customer/org/org.test.ts \
  app/v1/customer/media/media-library.test.ts \
  lib/payments/settle-payment.test.ts \
  lib/payments/paystack.test.ts \
  lib/security/route-guard-coverage.test.ts \
  lib/analytics/transaction-sort.test.ts
```

Green = the cross-org/authz/payment defenses hold today. `route-guard-coverage`
fails the moment someone adds a `/v1` route without a guard. These run
serially. If a suite says "skipped" or that it only runs on a database on this
computer, set `DATABASE_URL` as above.

---

## 2. Minting a session token (needed for layers 2 & 3)

A scanner with no token only sees `/v1/public/*` (the 5% already locked down).
To test the real surface you need a **Bearer token per actor**. There are three
isolated Clerk instances, so get one token for each role you want to test as:

| Actor | Sign in at | Token tests |
|---|---|---|
| **Customer** (advertiser) | `localhost:3002` | campaigns, media, invoices, org/roles |
| **Ops** (staff) | `localhost:3001` | the ops dashboard surface, finances, payouts |
| **Driver** | `localhost:3004` | driver profile, documents, SOS |

Steps (same for each):
1. `npm run dev` (boots all apps), open the app, sign in (email one-time code).
2. DevTools → **Network** → click anything that calls the API → pick a
   `localhost:3003/v1/...` request → **Headers** → copy the full
   `Authorization: Bearer eyJ...` value.
3. Tokens expire (~minutes). Re-copy when requests start returning `401`.

> The highest-value test is **authorization across actors**: take the customer
> token and try to reach ops routes, take Org A's token and try to read Org B's
> data. Bugs only appear when you're the *wrong* actor, so always test with a
> token, and always try the wrong one.

---

## 3. Layer 2 — Burp Suite (manual, for IDOR / broken access control)

### Where to get and run it
Burp Suite **Community Edition** is a free desktop app (already the right tool —
Pro only adds an automated scanner ZAP gives you for free).

1. Download: <https://portswigger.net/burp/communitydownload> (Windows installer).
2. Launch **"Burp Suite Community Edition"** → **Temporary project** → **Use Burp
   defaults** → **Start Burp**. It runs on your machine; its proxy listens on
   `127.0.0.1:8080`.
3. **Use Burp's built-in browser** (easiest — no cert setup): **Proxy** tab →
   **Intercept** → **Open Browser**. This Chromium is pre-configured to route
   through Burp and trust its CA. Browse the apps (`localhost:3001/3002/3004`)
   in *this* browser and every API call appears in Burp.
   - (Alternative: point your own Chrome at proxy `127.0.0.1:8080` and install
     Burp's CA cert from `http://burp` → "CA Certificate". The built-in browser
     avoids all of this.)

### The three-actor IDOR test (the one that matters most here)
1. Install the **Autorize** extension: **Extensions** → **BApp Store** →
   **Autorize** → **Install** (needs Jython; Burp prompts you — point it at a
   downloaded `jython-standalone.jar` if asked).
2. In Autorize settings, paste a **low-privilege** token's header, e.g. a
   customer from **Org B**: `Authorization: Bearer <Org B token>`.
3. Set Autorize to also test **unauthenticated** (it strips the header too).
4. Turn Autorize **on**, then in Burp's browser, sign in as **Org A** and click
   through everything — view campaigns, open an invoice PDF, list media, open org
   settings.
5. Autorize replays each of Org A's requests as Org B and as anonymous, and flags
   the result:
   - **Green / "Enforced!"** = Org B got `404`/`403`. Correct.
   - **Red / "Bypassed!"** = Org B got Org A's data. **Real vulnerability — write
     it up** (see §5).
6. Repeat with the **customer token against ops routes** and vice-versa.

### Manual tampering (Repeater)
Right-click any request → **Send to Repeater**. Use it to:
- Change an `{id}` in the path to another org's id → expect `404`.
- Change a body field the schema shouldn't allow (`org_id`, `status`, `isOwner`,
  `amount`) → expect it ignored or `400`.
- Replay a `POST` twice (checkout, payment) → expect idempotency, not double effect.

---

## 4. Layer 3 — OWASP ZAP (automated injection / XSS / headers)

Run against a **throwaway DB** (§0). Boot the API pointed at it:
`DATABASE_URL="<throwaway>" npm run dev` (or export it first).

1. **Scope**: Tools → Options → leave defaults; you'll scope via a Context.
2. **New Context** → **Include in context**: `http://localhost:3003/v1.*`
3. **Authentication** → method **HTTP Header** → add
   `Authorization: Bearer <token from §2>`. Session management → **HTTP Auth
   header**. (Add the user to the context's Users list.)
4. **Explore**: right-click the context → **Attack → Spider** (and **AJAX
   Spider** for client-rendered links). Let it map routes.
5. **Active Scan**: right-click the context → **Attack → Active Scan**, scoped to
   the context **only**. Default Policy covers SQLi, XSS, path traversal,
   injection, and header checks.
6. **Triage**: **Alerts** tab, sort by Risk. See §5.
7. **Re-run per actor**: repeat 3–6 with an **ops** token and a **driver** token.
   Authorization gaps only surface when logged in as the wrong role.

### Headless (CI / unattended), optional
```bash
# requires Docker; targets a running throwaway instance
docker run -t ghcr.io/zaproxy/zaproxy zap-baseline.py \
  -t http://host.docker.internal:3003 -r zap-report.html
```
Baseline = passive + spider only (safe-ish). The full active scan still wants a
throwaway DB.

---

## 5. Triage — what's real vs noise

| Severity | Examples here | Action |
|---|---|---|
| **Critical/High** | Autorize "Bypassed" on a `/v1` route; SQLi confirmed; another org's invoice/PDF/media returned; payment amount tampering accepted | Fix now. Write a failing test first (see below), then fix. |
| **Medium** | Missing security header on an API response; verbose error leaking internals; a `500` where `400/404` expected | Fix or justify. |
| **Low/Info** | "Cookie without SameSite", "X-Powered-By" (already off), CSP not set (known backlog), the `sslmode` deprecation warning | Usually ignore or batch into the hardening backlog. |

Ignore ZAP alerts about the marketing site's missing CSP and cookies set by
Clerk/third parties — those aren't yours to fix and are tracked in
[SECURITY.md §14](../shared/SECURITY.md).

### Turn every real finding into a permanent test
This codebase's convention is attacker-as-test (see the `*.test.ts` suites in
§1). For any confirmed bug:
1. Add a test that reproduces the attack and asserts the safe result (`404`/`403`
   / ignored field). It should **fail** first.
2. Fix the handler (root cause — usually one guard or one scoped `where`).
3. Test goes green; it now guards against regression forever.

---

## 6. Coverage checklist (map to the real attack surface)

- [ ] **Auth** — every `/v1` route rejects no-token with `401` (guard-coverage test proves the guard exists).
- [ ] **IDOR / tenant isolation** — Org B cannot read/modify Org A's campaigns, invoices, media, members, roles (Autorize + finance/media/org suites). Mismatch returns `404`, never `403`.
- [ ] **Role escalation** — a member can't grant themselves permissions or assign a role above their own; only the owner transfers ownership / deletes the org.
- [ ] **Payments** — forged webhook signature `401`s before any DB work; duplicate `charge.success` is idempotent; client can't tamper checkout amount; `transfer-approval` only OKs a payout we queued at the exact amount.
- [ ] **Uploads** — `.svg`/`.html` renamed as `.png` rejected; oversized file rejected; `../` in filename neutralized; another org's creative URL `404`s.
- [ ] **Injection** — ZAP active scan on any route taking free-text/sort/filter params; raw-SQL sort is allowlisted (`transaction-sort` test).
- [ ] **Rate limits** — public forms (`/v1/public/*`) throttle at the documented limits.
- [ ] **Business logic** — abuse sequences (fund → change dates → refund → resubmit; chargeback keeps credit). Code scanners miss these; reason through each money flow by hand.

---

## 7. Reporting

Per [SECURITY.md §15](../shared/SECURITY.md): report findings privately to the
team with reproduction steps — never a public GitHub issue. For an internal
finding, the reproduction *is* the failing test from §5.
