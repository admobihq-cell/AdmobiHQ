import { mkdirSync } from "node:fs"
import path from "node:path"

import { defineConfig, devices } from "@playwright/test"

/**
 * The booking page in a real browser, against the real API, dev database, Cloudinary and Paystack test
 * mode: `npm run test:e2e:booking`. Needs apps/api and apps/customer-web's .env.local, so it is run by
 * hand and not in CI. Emails and pushes are captured, never sent.
 */
const outbox = path.join(__dirname, "test-results", "booking-outbox.jsonl")
mkdirSync(path.dirname(outbox), { recursive: true })
process.env.E2E_OUTBOX = outbox

export default defineConfig({
  testDir: "./e2e/booking",
  // Beside the outbox, not over it: Playwright empties this folder when it starts.
  outputDir: "./test-results/booking",
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 45_000 },
  reporter: "list",
  use: { ...devices["Pixel 7"], baseURL: "http://localhost:3002", screenshot: "only-on-failure", trace: "retain-on-failure" },
  webServer: [
    {
      command: "npm run dev -w api",
      url: "http://localhost:3003/v1/health",
      // Not an API that was already running, which would send real emails, unless you started it with the capture file.
      reuseExistingServer: !!process.env.E2E_REUSE_API,
      timeout: 180_000,
      env: { E2E_OUTBOX: outbox, NODE_OPTIONS: `--require ${path.join(__dirname, "e2e", "capture-outbound.cjs").replaceAll("\\", "/")}` },
    },
    { command: "npm run dev -w customer-web", url: "http://localhost:3002/api/health", reuseExistingServer: true, timeout: 180_000 },
  ],
})
