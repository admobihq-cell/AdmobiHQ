import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"
import { GET } from "./route"

const databaseUrl = testDatabaseUrl()

describe.skipIf(!databaseUrl)("GET /v1/public/announcements", { timeout: 30_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `pubfeed-${Date.now()}`

  beforeAll(async () => {
    const base = { body: "Body", sent_by_clerk_id: tag, sent_by_email: "ops@admobihq.com", target_apps: ["customer-mobile"] }
    await prisma.announcementBroadcast.create({ data: { ...base, title: `${tag}-apps` } })
    // An org message must stay out even if target_apps happened to match.
    await prisma.announcementBroadcast.create({ data: { ...base, title: `${tag}-orgs`, audience: "orgs", org_ids: [1] } })
  }, 30_000)

  afterAll(async () => {
    await prisma.announcementBroadcast.deleteMany({ where: { sent_by_clerk_id: tag } })
    await prisma.$disconnect()
  })

  it("lists app broadcasts but never org outreach", async () => {
    const res = await GET(new Request("http://localhost/v1/public/announcements?app=customer-mobile"))
    expect(res.status).toBe(200)
    const titles = ((await res.json()).items as { title: string }[]).map((i) => i.title)
    expect(titles).toContain(`${tag}-apps`)
    expect(titles).not.toContain(`${tag}-orgs`)
  })
})
