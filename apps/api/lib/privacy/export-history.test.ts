import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, describe, expect, it } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

import { exportHistory } from "./export-history"

const databaseUrl = testDatabaseUrl()

describe.skipIf(!databaseUrl)("exportHistory", { timeout: 30_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const me = `user_exphist_${Date.now()}`
  const someoneElse = `${me}_other`
  const row = (over: object) =>
    prisma.auditEvent.create({
      data: {
        app: "api", actor_type: "customer", actor_user_id: me, actor_email: "me@example.com",
        action: "export", entity_type: "advertiser_member", entity_id: me,
        summary: "Downloaded their personal data (Account, Billing)", ...over,
      },
    })

  afterAll(async () => {
    await prisma.auditEvent.deleteMany({ where: { actor_user_id: { in: [me, someoneElse] } } })
    await prisma.$disconnect()
  })

  it("lists only the caller's own downloads, newest first, with who and which sections", async () => {
    await row({ created_at: new Date("2026-12-01T08:00:00Z") }) // older row: sections only in the summary
    await row({ created_at: new Date("2026-12-10T08:00:00Z"), metadata: { sections: ["Campaigns"] } })
    await row({ actor_user_id: someoneElse, entity_id: someoneElse }) // another person's download
    await row({ entity_type: "driver_profile" }) // same id, other app
    await row({ action: "delete" }) // not a download

    expect(await exportHistory("advertiser_member", me)).toEqual([
      { id: expect.any(Number), at: "2026-12-10T08:00:00.000Z", by: "me@example.com", sections: ["Campaigns"] },
      { id: expect.any(Number), at: "2026-12-01T08:00:00.000Z", by: "me@example.com", sections: ["Account", "Billing"] },
    ])
  })
})
