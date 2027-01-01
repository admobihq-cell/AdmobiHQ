import { beforeEach, describe, expect, it, vi } from "vitest"

const { prisma, destroyConfirmed } = vi.hoisted(() => ({
  prisma: {
    driverProfile: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    driverDocument: { findMany: vi.fn(), deleteMany: vi.fn() },
    safetyIncident: { findMany: vi.fn(), updateMany: vi.fn() },
    safetyIncidentPhoto: { deleteMany: vi.fn() },
    driverNotification: { deleteMany: vi.fn() },
    driverPushToken: { deleteMany: vi.fn() },
    announcementDelivery: { deleteMany: vi.fn() },
    auditEvent: { updateMany: vi.fn() },
    supportCase: { deleteMany: vi.fn() },
    advertiserOrg: { findMany: vi.fn(async () => []) },
    notificationPreference: { deleteMany: vi.fn() },
    accountNote: { deleteMany: vi.fn() },
    accountRestriction: { count: vi.fn(async () => 0), deleteMany: vi.fn(), updateMany: vi.fn() },
    notificationSend: { count: vi.fn(async () => 0) },
    $queryRaw: vi.fn(async () => []),
    $executeRaw: vi.fn(),
    $transaction: vi.fn(async (ops: unknown[]) => ops),
  },
  destroyConfirmed: vi.fn<(id: string, type: string) => Promise<boolean>>(async () => true),
}))
vi.mock("@/lib/prisma", () => ({ prisma }))
vi.mock("@/lib/storage/private-media", () => ({ destroyPrivateAssetConfirmed: destroyConfirmed }))

vi.mock("@/lib/advertiser/advertiser-org", () => ({ retireOrgRows: vi.fn() }))

import { deleteDriverPersonalData, runPrivacyRetention } from "./purge"

beforeEach(() => {
  vi.clearAllMocks()
  destroyConfirmed.mockResolvedValue(true)
})

describe("runPrivacyRetention", () => {
  beforeEach(() => {
    prisma.driverProfile.findMany.mockResolvedValue([{ id: 7, _count: { documents: 3 } }])
    prisma.driverDocument.findMany.mockResolvedValue([{ id: 1, cloudinary_public_id: "driver-documents/7/x" }])
    prisma.safetyIncident.findMany.mockResolvedValue([{ id: 9, photos: [{ id: 2, cloudinary_public_id: "sos/9/a" }] }])
  })

  it("only counts when not enforced — nothing is destroyed", async () => {
    const report = await runPrivacyRetention({ enforce: false })
    expect(report).toEqual({
      enforced: false,
      abandonedApplications: { profiles: 1, documents: 3 },
      closedIncidents: { incidents: 1, photos: 1 },
      unpaidBookings: { organizations: 0 },
      endedBlocks: { blocks: 0 },
      liftedBans: { bans: 0 },
      accountlessMessages: { messages: 0 },
    })
    expect(destroyConfirmed).not.toHaveBeenCalled()
    expect(prisma.driverDocument.deleteMany).not.toHaveBeenCalled()
    expect(prisma.safetyIncident.updateMany).not.toHaveBeenCalled()
  })

  it("deletes files, rows and incident locations when enforced", async () => {
    await runPrivacyRetention({ enforce: true })
    expect(destroyConfirmed).toHaveBeenCalledWith("driver-documents/7/x", "image")
    expect(destroyConfirmed).toHaveBeenCalledWith("sos/9/a", "image")
    expect(prisma.safetyIncident.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: [9] } }, data: expect.objectContaining({ reported_lat: null, driver_phone: null }) }),
    )
  })

  it("leaves an incident alone while one of its photos survives, so it is found again next week", async () => {
    destroyConfirmed.mockImplementation(async (id) => id !== "sos/9/a")
    await runPrivacyRetention({ enforce: true })
    expect(prisma.safetyIncident.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [] } } }))
  })
})

describe("deleteDriverPersonalData", () => {
  it("refuses while a failed payout is still owed", async () => {
    prisma.driverProfile.findUnique.mockResolvedValue({ id: 4, payouts: [{ status: "settled" }, { status: "failed" }] })
    expect(await deleteDriverPersonalData("drv1")).toEqual({ ok: false, reason: "payout_in_flight" })
  })

  it("refuses while a payout is in flight, before touching anything", async () => {
    prisma.driverProfile.findUnique.mockResolvedValue({ id: 4, payouts: [{ status: "processing" }] })
    expect(await deleteDriverPersonalData("drv1")).toEqual({ ok: false, reason: "payout_in_flight" })
    expect(prisma.driverDocument.findMany).not.toHaveBeenCalled()
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it("changes nothing in the database if a document file survives", async () => {
    prisma.driverProfile.findUnique.mockResolvedValue({ id: 4, payouts: [] })
    prisma.driverDocument.findMany.mockResolvedValue([
      { id: 1, cloudinary_public_id: "a" },
      { id: 2, cloudinary_public_id: "b" },
    ])
    destroyConfirmed.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect(await deleteDriverPersonalData("drv1")).toEqual({ ok: false, reason: "storage_unavailable" })
    // Only the confirmed file's row goes; the profile and everything else stay for a retry.
    expect(prisma.driverDocument.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [1] } } })
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it("keeps a name + KRA PIN stub when there are settled payouts", async () => {
    prisma.driverProfile.findUnique.mockResolvedValue({ id: 4, payouts: [{ status: "settled" }] })
    prisma.driverDocument.findMany.mockResolvedValue([])
    expect(await deleteDriverPersonalData("drv1")).toEqual({ ok: true })
    const data = prisma.driverProfile.update.mock.calls[0]![0].data
    expect(data).toMatchObject({ clerk_user_id: "deleted:4", national_id_number: null, payout_mpesa_msisdn: null, status: "deleted" })
    expect(data).not.toHaveProperty("full_name")
    expect(data).not.toHaveProperty("kra_pin")
    expect(prisma.driverProfile.delete).not.toHaveBeenCalled()
  })

  it("deletes the profile outright when there are no payouts", async () => {
    prisma.driverProfile.findUnique.mockResolvedValue({ id: 4, payouts: [] })
    prisma.driverDocument.findMany.mockResolvedValue([{ id: 1, cloudinary_public_id: "driver-documents/4/id" }])
    await deleteDriverPersonalData("drv1")
    expect(destroyConfirmed).toHaveBeenCalledWith("driver-documents/4/id", "image")
    expect(prisma.driverProfile.delete).toHaveBeenCalledWith({ where: { id: 4 } })
    expect(prisma.auditEvent.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { actor_email: null } }))
  })
})
