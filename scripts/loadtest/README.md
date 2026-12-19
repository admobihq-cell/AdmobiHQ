# Load tests (k6)

Runs against a **copy** of prod, never prod itself. Test data never touches the prod database.

## The test environment

| Piece | What it is |
|---|---|
| Database | Neon branch `loadtest` (`br-withered-sunset-aq122whl`, project `restless-bird-04726977`), a copy of `production` with push tokens deleted so no test can notify a real phone |
| API | an `admobi-api` deployment with prod settings but **no domain**, made by `deploy-copy.sh`. Never click "Promote" on it. |
| Login | dev Clerk instances (caps: 100 users per instance, 5 members in the ops org) |
| Redis | a separate Upstash database in a separate account, never `admobi-rate-limit` |
| Paystack / Resend | dummy keys: no charges, no emails |

## Running

1. `LOADTEST_DB=... LT_REDIS_URL=... LT_REDIS_TOKEN=... bash scripts/loadtest/deploy-copy.sh` (only after code changes)
2. `node scripts/loadtest/seed-users.mjs apps/api/.env.local 150 150 5` (writes `tokens.json`, gitignored; tokens last 6 h, so re-run before each session)
3. `cd scripts/loadtest && k6 run -e BASE=https://<copy>.vercel.app -e PROFILE=<profile> admobi.js`

| Profile | Users | Length |
|---|---|---|
| `smoke` | 5 | 1 min |
| `hobby` | 200 | 15 min (the most that is safe on Vercel Hobby) |
| `load` | 500 | 30 min |
| `stress` | up to 5,000, stops itself above 1% errors | ~40 min |
| `spike` | 0 to 3,000 in 30 s | ~5 min |
| `soak` | 350 | 3 h |

`load`, `stress`, `spike` and `soak` need Vercel Pro: on Hobby they would use up the account's monthly limits, and Vercel would pause prod along with the copy.

Users per run: 55% drivers, 15% driver phones holding the live updates stream, 25% advertisers (10% of runs create a draft campaign), 5% ops.

## Reading results

Response times are measured from wherever k6 runs. From Kenya, `/v1/health` alone takes about 475 ms, so subtract that to estimate the server's own time, and check Vercel's function durations. A cut-off live stream counts in the untagged `http_req_failed`; use the `{kind:api}` numbers.

## 2026-12-17 baseline (`hobby` profile)

24,000 requests, 0 API errors. Reads: 470 ms median, 560 ms p95. Writes: 590 ms median, 665 ms p95. All from Kenya, against a network floor of about 475 ms.
