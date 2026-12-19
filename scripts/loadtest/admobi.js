// k6 load test for the admobi-api loadtest copy.
// Run: k6 run -e BASE=https://<copy>.vercel.app -e PROFILE=smoke|load|stress|spike|soak admobi.js
// Mix per VU: 70% drivers, 25% advertisers, 5% ops, plus driver devices holding the live SSE stream.
import http from "k6/http"
import { check, sleep, group } from "k6"
import { SharedArray } from "k6/data"
import exec from "k6/execution"

const BASE = __ENV.BASE
const PROFILE = __ENV.PROFILE || "smoke"
const tokens = new SharedArray("tokens", () => {
  const t = JSON.parse(open("./tokens.json"))
  return [t.driver, t.customer, t.ops]
})

// Peak VUs per profile, and the stage shape (fractions of peak).
const PROFILES = {
  hobby: { peak: 200, stages: [["3m", 1], ["10m", 1], ["2m", 0]] },
  smoke: { peak: 5, stages: [["10s", 1], ["1m", 1]] },
  load: { peak: 500, stages: [["5m", 1], ["20m", 1], ["5m", 0]] },
  // ~5 min per step; abortOnFail below stops it once it is clearly broken.
  stress: {
    peak: 5000,
    stages: [["3m", 0.02], ["3m", 0.02], ["3m", 0.05], ["3m", 0.05], ["3m", 0.1], ["3m", 0.1],
      ["3m", 0.2], ["3m", 0.2], ["3m", 0.4], ["3m", 0.4], ["3m", 1], ["3m", 1], ["2m", 0]],
  },
  spike: { peak: 3000, stages: [["30s", 1], ["3m", 1], ["1m", 0]] },
  soak: { peak: 350, stages: [["5m", 1], ["170m", 1], ["5m", 0]] },
}
const p = PROFILES[PROFILE]
const shape = (share) => ({
  executor: "ramping-vus",
  startVUs: 0,
  gracefulRampDown: "30s",
  stages: p.stages.map(([duration, f]) => ({ duration, target: Math.max(f > 0 ? 1 : 0, Math.round(p.peak * share * f)) })),
})

export const options = {
  scenarios: {
    drivers: { ...shape(0.55), exec: "driver" },
    driver_live: { ...shape(0.15), exec: "driverLive" },
    advertisers: { ...shape(0.25), exec: "advertiser" },
    ops: { ...shape(0.05), exec: "ops" },
  },
  thresholds: {
    "http_req_failed{kind:api}": [{ threshold: "rate<0.01", abortOnFail: PROFILE === "stress", delayAbortEval: "1m" }],
    "http_req_duration{kind:api,op:read}": ["p(95)<1000"],
    "http_req_duration{kind:api,op:write}": ["p(95)<1500"],
    checks: ["rate>0.99"],
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "p(99)", "max"],
  discardResponseBodies: true,
}

function user(kind) {
  const list = tokens[kind]
  return list[exec.vu.idInTest % list.length].token
}
function req(method, path, token, body, op = "read") {
  const params = {
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    tags: { kind: "api", op, name: path.replace(/\/\d+(?=\/|$)/g, "/:id") },
    timeout: "30s",
    responseType: op === "write" ? "text" : "none", // need the created id back
  }
  const res = http.request(method, `${BASE}${path}`, body ? JSON.stringify(body) : null, params)
  check(res, { [`${method} ${params.tags.name} ok`]: (r) => r.status >= 200 && r.status < 300 })
  return res
}
const think = (a, b) => sleep(a + Math.random() * (b - a))

export function driver() {
  const t = user(0)
  group("driver", () => {
    req("GET", "/v1/driver/profile", t)
    think(2, 5)
    req("GET", "/v1/driver/notifications", t)
    req("GET", "/v1/driver/announcements", t)
    think(3, 8)
    req("GET", "/v1/driver/payouts", t)
    think(2, 5)
  })
  think(5, 15)
}

// A driver app with the live stream open. The server holds it up to its maxDuration;
// we hold 60s then reconnect, which is what a backgrounded/foregrounded app does.
export function driverLive() {
  const t = user(0)
  const res = http.get(`${BASE}/v1/driver/live`, {
    headers: { Authorization: `Bearer ${t}`, Accept: "text/event-stream" },
    tags: { kind: "live", name: "/v1/driver/live" },
    timeout: "60s",
    responseCallback: http.expectedStatuses(200, 204),
  })
  // status 0 + timeout error = we hung up on a healthy open stream: that's success here.
  check(res, { "live stream opened": (r) => r.status === 200 || r.status === 204 || r.error_code === 1050 })
  think(1, 3)
}

export function advertiser() {
  const t = user(1)
  group("advertiser", () => {
    req("GET", "/v1/customer/campaigns", t)
    think(2, 5)
    req("GET", "/v1/customer/finance/summary", t)
    req("GET", "/v1/customer/reports/overview", t)
    think(3, 8)
    req("GET", "/v1/customer/notifications", t)
    if (Math.random() < 0.4) req("GET", "/v1/customer/reports/spend", t)
    if (Math.random() < 0.3) req("GET", "/v1/customer/finance/transactions", t)
    if (Math.random() < 0.1) {
      const res = req("POST", "/v1/customer/campaigns", t,
        { name: `Loadtest ${exec.vu.idInTest}-${exec.vu.iterationInScenario}`, market: "Nairobi", format: "taxi_top", budget_kes: 50000 }, "write")
      if (res.status === 201) {
        think(1, 3)
        req("PATCH", `/v1/customer/campaigns/${res.json("id")}`, t, { notes: "load test draft" }, "write")
      }
    }
  })
  think(5, 15)
}

export function ops() {
  const t = user(2)
  group("ops", () => {
    req("GET", "/v1/me", t)
    req("GET", "/v1/campaigns/board", t)
    think(3, 8)
    req("GET", "/v1/drivers", t)
    req("GET", "/v1/ops/billing-documents", t)
    req("GET", "/v1/ops/payouts?month=2026-12", t)
    think(3, 8)
    if (Math.random() < 0.3) req("GET", "/v1/fleet", t)
  })
  think(5, 15)
}
