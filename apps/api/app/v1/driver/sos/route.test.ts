import { expect, it, vi } from "vitest"

vi.mock("@/lib/api-utils", () => ({ requireDriverAccess: async () => ({ access: { userId: "drv1" } }), jsonError: vi.fn(), parseJsonBody: vi.fn() }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    safetyIncident: {
      findMany: async () => [
        {
          id: 7,
          driver_clerk_user_id: "drv1",
          driver_name: "David M.",
          type: "accident",
          status: "resolved",
          acknowledged_at: new Date("2026-09-06T12:05:00Z"),
          acknowledged_by_email: "ops@admobi.test",
          resolved_by_email: "ops@admobi.test",
          logged_by_clerk_id: "user_staff",
          logged_by_name: "Staff Person",
          client_request_id: "request-1",
          escalated_at: new Date("2026-09-06T12:03:00Z"),
          admins_alerted_at: new Date("2026-09-06T12:10:00Z"),
          created_at: new Date("2026-09-06T12:00:00Z"),
          updated_at: new Date("2026-09-06T12:05:00Z"),
          _count: { photos: 2 },
        },
      ],
    },
  },
}))

import { GET } from "./route"

it("lists a driver's reports with no staff details and nothing about escalation", async () => {
  const text = await (await GET()).text()
  expect(JSON.parse(text).items[0]).toMatchObject({ id: 7, photo_count: 2, acknowledged_at: "2026-09-06T12:05:00.000Z" })
  expect(text).not.toMatch(/ops@admobi|user_staff|Staff Person|request-1|_by_email|logged_by|client_request_id|escalated_at|admins_alerted_at/)
})
