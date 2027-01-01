import { beforeEach, describe, expect, it, vi } from "vitest"

const APPROVED = {
  id: 7,
  status: "approved",
  full_name: "Mary Wanjiku",
  payout_method: "bank",
  payout_mpesa_msisdn: null as string | null,
  payout_bank_name: "KCB" as string | null,
  payout_bank_account: "11029012" as string | null,
  payout_bank_code: "01" as string | null,
  paystack_recipient_code: "RCP_old" as string | null,
  created_at: new Date(),
  updated_at: new Date(),
  documents: [],
}
let profile = { ...APPROVED }
let verified = true
let banks: { name: string; code: string }[] | null = null
const order: string[] = []

vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireDriverAccess: vi.fn(async () => ({ access: { userId: "driver_1" } })),
}))
vi.mock("@/lib/privacy/recent-verification", () => ({
  requireRecentVerification: vi.fn(async () => (verified ? null : new Response("{}", { status: 403 }))),
}))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn(async () => null) }))
vi.mock("@/lib/payments/kes-banks", () => ({
  cachedKesBanks: vi.fn(async () => {
    if (!banks) throw new Error("Paystack is down")
    return banks
  }),
}))
const notify = vi.fn(async (_userId: string) => void order.push("notify"))
vi.mock("@/lib/payments/money-notify", () => ({ notifyPayoutDetailsChanged: (id: string) => notify(id) }))
const audit = vi.fn(async (_userId: string, _event: { summary: string }) => undefined)
vi.mock("@/lib/audit", () => ({ auditFromDriverUser: (id: string, event: { summary: string }) => audit(id, event) }))
const updateMany = vi.fn(async ({ data }: { where: object; data: object }) => {
  profile = { ...profile, ...data }
  return { count: 1 }
})
vi.mock("@/lib/prisma", () => ({
  prisma: { driverProfile: { findUnique: async () => profile, updateMany: (args: { where: object; data: object }) => updateMany(args) } },
}))
vi.spyOn(console, "error").mockImplementation(() => {})

import { PATCH } from "./route"

const send = (body: object) => PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }))
const MPESA = { payout_method: "mpesa", payout_mpesa_msisdn: "+254 712 345 678" }

describe("PATCH /v1/driver/payout-details", () => {
  beforeEach(() => {
    profile = { ...APPROVED }
    verified = true
    banks = [{ name: "KCB", code: "01" }, { name: "Equity Bank", code: "68" }]
    order.length = 0
    vi.clearAllMocks()
  })

  it("refuses without a recent identity check, before touching anything", async () => {
    verified = false
    expect((await send(MPESA)).status).toBe(403)
    expect(updateMany).not.toHaveBeenCalled()
  })

  it("refuses a driver who isn't approved", async () => {
    for (const status of ["draft", "submitted", "changes_requested", "rejected", "deleted"]) {
      profile = { ...APPROVED, status }
      expect((await send(MPESA)).status).toBe(409)
    }
    expect(updateMany).not.toHaveBeenCalled()
  })

  it("replaces the whole destination, drops the Paystack recipient and tells the driver", async () => {
    const res = await send(MPESA)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ payout_method: "mpesa", payout_mpesa_msisdn: "0712345678", payout_bank_account: null })
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 7, status: "approved" },
      data: {
        payout_method: "mpesa",
        payout_mpesa_msisdn: "0712345678",
        payout_bank_name: null,
        payout_bank_account: null,
        payout_bank_code: null,
        paystack_recipient_code: null,
      },
    })
    expect(notify).toHaveBeenCalledWith("driver_1")
  })

  it("never writes a full number to the audit log", async () => {
    await send(MPESA)
    const { summary } = audit.mock.calls[0]![1]
    expect(summary).toBe("Changed their payout details from KCB ••• 9012 to M-Pesa ••• 5678")
  })

  it("takes the bank's name from its code", async () => {
    expect((await send({ payout_method: "bank", payout_bank_code: "68", payout_bank_account: "0110 2901 2345" })).status).toBe(200)
    expect(profile).toMatchObject({ payout_bank_name: "Equity Bank", payout_bank_code: "68", payout_bank_account: "011029012345" })
  })

  it("does nothing when nothing changed", async () => {
    expect((await send({ payout_method: "bank", payout_bank_code: "01", payout_bank_account: "11029012" })).status).toBe(200)
    expect(updateMany).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it("refuses other fields, half a destination, bad numbers and unknown banks", async () => {
    for (const body of [
      { ...MPESA, full_name: "Someone Else" },
      { ...MPESA, kra_pin: "A000000000B" },
      { payout_method: "mpesa" },
      { payout_method: "mpesa", payout_mpesa_msisdn: "12345" },
      { payout_method: "bank", payout_bank_code: "01" },
      { payout_method: "bank", payout_bank_code: "01", payout_bank_account: "abc" },
      { payout_method: "bank", payout_bank_code: "99", payout_bank_account: "11029012" },
    ]) {
      expect((await send(body)).status, JSON.stringify(body)).toBe(400)
    }
    expect(updateMany).not.toHaveBeenCalled()
  })

  it("saves nothing when the bank list can't be read", async () => {
    banks = null
    expect((await send({ payout_method: "bank", payout_bank_code: "68", payout_bank_account: "11029012" })).status).toBe(502)
    expect(updateMany).not.toHaveBeenCalled()
  })
})
