import { createHash, randomBytes } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { deflateSync } from "node:zlib"

import { expect, test, type Page } from "@playwright/test"
import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { v2 as cloudinary } from "cloudinary"

const env = Object.fromEntries(
  readFileSync("apps/api/.env.local", "utf8")
    .split(/\r?\n/)
    .flatMap((line) => {
      const m = /^\s*([A-Za-z_]+)\s*=\s*["']?(.*?)["']?\s*$/.exec(line)
      return m ? [[m[1], m[2]]] : []
    }),
) as Record<string, string>

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL! }) })
const run = `e2e-booking-${Date.now()}`
// Reserved, so it reaches nobody; Paystack refuses .test addresses.
const email = `${run}@example.com`

test.beforeAll(() => {
  // Real money and real customers live behind these: never run this there.
  if (!env.PAYSTACK_SECRET_KEY?.startsWith("sk_test_")) throw new Error("apps/api/.env.local must have Paystack test keys")
})

test.afterAll(async () => {
  const orgs = await db.advertiserOrg.findMany({ where: { name: { startsWith: run } }, include: { mediaAssets: true } })
  const org_id = { in: orgs.map((o) => o.id) }
  cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET })
  for (const a of orgs.flatMap((o) => o.mediaAssets)) {
    await cloudinary.uploader.destroy(a.cloudinary_public_id, { type: "authenticated", resource_type: a.resource_type })
  }
  await db.invoice.deleteMany({ where: { org_id } })
  await db.payment.deleteMany({ where: { org_id } })
  await db.walletTransaction.deleteMany({ where: { org_id } })
  await db.campaign.deleteMany({ where: { org_id } })
  await db.mediaAsset.deleteMany({ where: { org_id } })
  await db.advertiserInvitation.deleteMany({ where: { org_id } })
  await db.advertiserOrg.deleteMany({ where: { id: org_id } })
  await db.$disconnect()
})

/** What ops saves when booking for a caller; the ops side has its own tests in apps/api/lib/bookings. */
async function book(name: string, over: object = {}) {
  const token = randomBytes(24).toString("base64url")
  const day = new Date(new Date(Date.now() + 500 * 86_400_000).toISOString().slice(0, 10))
  const org = await db.advertiserOrg.create({ data: { name: `${run} ${name}`, billing_email: email } })
  const campaign = await db.campaign.create({
    data: {
      org_id: org.id, name: `${name} campaign`, market: "Karen", format: "taxi_top", dayparts: "night", slot_seconds: 15,
      budget_kes: 5000, starts_on: day, ends_on: day, status: "draft", contact_name: "Amina", contact_email: email,
      booked_by_ops_id: "e2e", booked_by_ops_email: "e2e@example.test", ops_hold_until: new Date(Date.now() + 3 * 86_400_000),
      bookingLinks: { create: { token_hash: createHash("sha256").update(token).digest("hex") } },
      ...over,
    },
  })
  return { id: campaign.id, path: `/booking/${token}` }
}

/** A plain PNG of any size, made here so no test files are needed. */
function png(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Buffer) => (b.reduce((c, x) => crcTable[(c ^ x) & 255]! ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const pixels = Buffer.alloc((width * 3 + 1) * height, 0x40)
  for (let y = 0; y < height; y++) pixels[y * (width * 3 + 1)] = 0
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))])
}

const addArtwork = (page: Page, name: string, width: number, height: number) =>
  page.getByLabel("Artwork file").setInputFiles({ name, mimeType: "image/png", buffer: png(width, height) })

const outbox = () => {
  const file = process.env.E2E_OUTBOX!
  const lines = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean) : []
  return lines.map((l) => JSON.parse(l) as { url: string; body: { to?: string; html?: string } }).filter((m) => m.body?.to === email)
}

test("a customer without an account pays, adds artwork and sends the campaign to review", async ({ page }) => {
  const booking = await book("Java")
  await page.goto(booking.path)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pay to confirm your booking")
  await expect(page.getByText(email)).toHaveCount(0)
  await page.getByRole("button", { name: "Essential only" }).click()

  // Pays first, on Paystack's own test page.
  await page.getByRole("button", { name: "Pay KES 5,000" }).click()
  await page.waitForURL(/checkout\.paystack\.com/, { timeout: 60_000 })
  await payOnPaystack(page)
  await page.waitForURL(/\/booking\//, { timeout: 90_000 })
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You're booked. Now add your artwork", { timeout: 90_000 })
  // The receipt prints first, then the booking comes back under it.
  await expect(page.getByText("Payment receipt")).toBeVisible()
  await expect(page.getByText("Payment complete")).toBeVisible()
  await expect(page.getByRole("button", { name: /^Pay/ })).toHaveCount(0)
  expect(new URL(page.url()).search).toBe("")

  // The wrong shape is refused and the page says so; the right one is kept.
  await addArtwork(page, "square.png", 400, 400)
  await expect(page.getByRole("alert")).toBeVisible()
  await addArtwork(page, "taxi.png", 960, 320)
  await expect(page.getByText("taxi.png")).toBeVisible()
  await expect(page.getByText("square.png")).toHaveCount(0)

  await page.getByRole("button", { name: "Send for review" }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("We're checking your campaign")
  await expect(page.getByRole("button", { name: /artwork|another file/i })).toHaveCount(0)
  expect((await db.campaign.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe("submitted")

  // The account link arrives by email and names the organization it hands over.
  await page.getByRole("button", { name: "Email me a link" }).click()
  await expect(page.getByText("We sent a link to create your account")).toBeVisible()
  const link = outbox().flatMap((m) => m.body.html?.match(/https?:\/\/[^"]*\/invitations\/[^"]+/g) ?? []).pop()
  expect(link).toBeTruthy()
  await page.goto(new URL(link!.replaceAll("&amp;", "&")).pathname)
  await expect(page.getByText(`${run} Java`).first()).toBeVisible()
  await expect(page.getByText("Admobi").first()).toBeVisible()
})

test("artwork can come before the payment, and be removed again", async ({ page }) => {
  const { path } = await book("First")
  await page.goto(path)
  await addArtwork(page, "taxi.png", 960, 320)
  await expect(page.getByText("taxi.png")).toBeVisible()
  await expect(page.getByRole("button", { name: "Pay KES 5,000" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Send for review" })).toHaveCount(0)
  await page.getByRole("button", { name: "Remove taxi.png" }).click()
  await expect(page.getByText("Still needed: Taxi-top LED")).toBeVisible()
})

test("a hold that ended says so and can still be paid", async ({ page }) => {
  const { path } = await book("Late", { ops_hold_until: new Date(Date.now() - 60_000) })
  await page.goto(path)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your space is no longer held")
  await expect(page.getByRole("button", { name: "Pay KES 5,000" })).toBeVisible()
})

test("money that arrives after the space has gone is never asked for twice", async ({ page }) => {
  const { path, id } = await book("Gone", { ops_hold_until: new Date(Date.now() - 60_000) })
  const { org_id } = await db.campaign.findUniqueOrThrow({ where: { id } })
  await db.walletTransaction.create({ data: { org_id: org_id!, campaign_id: id, kind: "top_up", amount_kes: 5000, provider: "manual", reference: `${run}-gone`, description: "e2e", occurred_at: new Date() } })
  await page.goto(path)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("We have your payment, but not your space")
  await expect(page.getByRole("button", { name: /^Pay/ })).toHaveCount(0)
})

test("asks for an email when there is none", async ({ page }) => {
  const { path, id } = await book("Phone", { contact_email: null })
  await db.advertiserOrg.updateMany({ where: { campaigns: { some: { id } } }, data: { billing_email: null } })
  await page.goto(path)
  await expect(page.getByLabel("Email for your receipt")).toBeVisible()
  await expect(page.getByRole("button", { name: "Email me a link" })).toHaveCount(0)
})

test("a dead link explains itself without a sign-in", async ({ page }) => {
  await page.goto("/booking/not-a-real-link")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link no longer works")
})

/** Paystack's test page offers a card that always succeeds. */
async function payOnPaystack(page: Page) {
  const card = page.getByText(/^(Pay with )?Card$/i).first()
  const success = page.getByText(/^Success$/i).first()
  await expect(card.or(success).first()).toBeVisible({ timeout: 60_000 })
  if (!(await success.isVisible())) await card.click()
  await success.click()
  await page.getByRole("button", { name: /^Pay/i }).last().click()
}
