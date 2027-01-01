import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { queryFinancePayouts, type Db } from "@workspace/ops-queries"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { PaystackError } from "@/lib/payments/paystack"
import { testDatabaseUrl } from "@/lib/test-database-url"

let denied: string[] = []
let driverUserId = ""
// The real one counts in Upstash, which is shared: a run would use up alerts that are limited to 5 an hour.
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn(async () => null) }))
vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")
  return {
    ...actual,
    requireOpsPermissionAccess: vi.fn(async (permission: string) =>
      denied.includes(permission) ? { error: actual.jsonError("Forbidden", 403) } : { access: { userId: "ops_1", email: "ops@x" } },
    ),
    requireDriverAccess: vi.fn(async () => ({ access: { userId: driverUserId } })),
  }
})
vi.mock("next/server", async () => ({
  ...(await vi.importActual<typeof import("next/server")>("next/server")),
  after: (fn: () => unknown) => void fn(),
}))
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: vi.fn() }))
const paystack = {
  bulkTransfer: vi.fn(),
  createTransferRecipient: vi.fn(),
  getKesBalance: vi.fn(),
  verifyTransfer: vi.fn(),
  listKesBanks: vi.fn(),
}
vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  bulkTransfer: (...a: unknown[]) => paystack.bulkTransfer(...a),
  createTransferRecipient: (...a: unknown[]) => paystack.createTransferRecipient(...a),
  getKesBalance: (...a: unknown[]) => paystack.getKesBalance(...a),
  verifyTransfer: (...a: unknown[]) => paystack.verifyTransfer(...a),
  listKesBanks: (...a: unknown[]) => paystack.listKesBanks(...a),
}))
const notify = { emailPayout: vi.fn(), notifyPayoutUpdate: vi.fn(), alertOpsFinance: vi.fn(), notifyPayoutDetailsChanged: vi.fn() }
vi.mock("@/lib/payments/money-notify", () => ({
  emailPayout: (...a: unknown[]) => notify.emailPayout(...a),
  notifyPayoutUpdate: (...a: unknown[]) => notify.notifyPayoutUpdate(...a),
  alertOpsFinance: (...a: unknown[]) => notify.alertOpsFinance(...a),
  notifyPayoutDetailsChanged: (...a: unknown[]) => notify.notifyPayoutDetailsChanged(...a),
}))

let payoutsPaused = false
vi.mock("@/lib/pauses", async () => {
  const actual = await vi.importActual<typeof import("@/lib/pauses")>("@/lib/pauses")
  return {
    ...actual,
    assertNotPaused: vi.fn(async (key: string) => {
      if (payoutsPaused && key === "payouts") throw new actual.PausedError("Driver payouts are paused")
    }),
  }
})

import { POST as retryRoute } from "@/app/v1/ops/payouts/[id]/retry/route"
import { POST as disburseRoute } from "@/app/v1/ops/payouts/disburse/route"
import { GET as listPayouts } from "@/app/v1/ops/payouts/route"
import { POST as transferApproval } from "@/app/v1/payments/paystack/transfer-approval/route"
import { PATCH as patchProfile } from "@/app/v1/driver/profile/route"
import {
  approveTransfer,
  disburse,
  estimateTransferFeeKes,
  handleTransferEvent,
  reconcileProcessingTransfers,
  resendPayoutEmails,
  savePayoutRun,
  timing,
  transferReference,
} from "./payouts"

const databaseUrl = testDatabaseUrl()

describe("transferReference and fees", () => {
  it("formats the reference", () => {
    const ref = transferReference(42, new Date("2026-11-01"))
    expect(ref).toBe("adm-payout-42-202611")
    expect(ref.length).toBeGreaterThanOrEqual(16)
    expect(ref.length).toBeLessThanOrEqual(50)
  })

  it("estimates Paystack transfer fees", () => {
    expect(estimateTransferFeeKes("mpesa", 1500)).toBe(20)
    expect(estimateTransferFeeKes("mpesa", 1501)).toBe(40)
    expect(estimateTransferFeeKes("mpesa", 20001)).toBe(60)
    expect(estimateTransferFeeKes("bank", 50001)).toBe(140)
  })
})

describe.skipIf(!databaseUrl)("driver payouts", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `payout-test-${Date.now()}`
  const month = new Date("2026-11-01")
  let profileId = 0

  const payout = (over: object = {}) =>
    prisma.payout.create({
      data: { driver_profile_id: profileId, amount_kes: 1000, period_month: month, provider: "paystack", ...over },
    })

  beforeAll(async () => {
    driverUserId = `${tag}-driver`
    profileId = (
      await prisma.driverProfile.create({
        data: { clerk_user_id: driverUserId, full_name: `${tag} Driver`, status: "approved", payout_method: "mpesa", payout_mpesa_msisdn: "0710000000" },
      })
    ).id
  }, 30_000)

  beforeEach(async () => {
    denied = []
    payoutsPaused = false
    vi.clearAllMocks()
    vi.spyOn(console, "error").mockImplementation(() => {})
    timing.wait = async () => undefined
    paystack.getKesBalance.mockResolvedValue(1_000_000)
    paystack.createTransferRecipient.mockResolvedValue({ recipientCode: "RCP_test" })
    paystack.bulkTransfer.mockImplementation(async (items: { reference: string }[]) =>
      items.map((i) => ({ reference: i.reference, transferCode: `TRF_${i.reference}`, status: "pending" })),
    )
    await prisma.payout.deleteMany({ where: { driver_profile_id: profileId } })
    await prisma.driverProfile.update({ where: { id: profileId }, data: { paystack_recipient_code: null, payout_mpesa_msisdn: "0710000000" } })
  })

  afterAll(async () => {
    await prisma.payout.deleteMany({ where: { driver_profile_id: profileId } })
    await prisma.driverProfile.deleteMany({ where: { id: profileId } })
    await prisma.$disconnect()
  })

  it("approves only a processing payout with the exact amount", async () => {
    const p = await payout({ status: "processing", reference: `adm-payout-${tag}-a` })
    expect(await approveTransfer({ reference: "adm-payout-unknown", amount: 100000 })).toBe(false)
    expect(await approveTransfer({ reference: p.reference, amount: 100001 })).toBe(false)
    expect(await approveTransfer({ reference: p.reference, amount: 100000 })).toBe(true)
    const pending = await payout({ status: "pending", reference: `adm-payout-${tag}-b` })
    expect(await approveTransfer({ reference: pending.reference, amount: 100000 })).toBe(false)
    expect(await approveTransfer({})).toBe(false)
    // Bulk transfers may arrive as an array: approve only if every item is ours.
    const p2 = await payout({ status: "processing", reference: `adm-payout-${tag}-c` })
    expect(await approveTransfer([{ reference: p.reference, amount: 100000 }, { reference: p2.reference, amount: 100000 }])).toBe(true)
    expect(await approveTransfer([{ reference: p.reference, amount: 100000 }, { reference: "adm-payout-unknown", amount: 100000 }])).toBe(false)
    expect(await approveTransfer([])).toBe(false)
    expect(await approveTransfer({ transfers: [{ reference: p.reference, amount: 100000 }] })).toBe(true)
    expect(await approveTransfer({ transfers: [{ reference: p.reference, amount: 100001 }] })).toBe(false)
  })

  it("a transfer Paystack refused to send doesn't stay processing for ever", async () => {
    const p = await payout({ status: "processing", reference: `adm-payout-${tag}-r`, updated_at: new Date(Date.now() - 2 * 86_400_000) })
    // The job looks at every stale payout in the database; only this one was refused.
    paystack.verifyTransfer.mockImplementation(async (ref: string) => ({ status: ref === p.reference ? "rejected" : "pending", reason: null }))
    await reconcileProcessingTransfers()
    expect((await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("failed")
  })

  it("the nightly job emails a payout again only while Resend still remembers the first try", async () => {
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000)
    const recent = await payout({ status: "settled", reference: `adm-payout-${tag}-e1`, paid_at: ago(23.5) })
    await payout({ status: "settled", reference: `adm-payout-${tag}-e2`, paid_at: ago(23.95) })
    await payout({ status: "reversed", reference: `adm-payout-${tag}-e3`, paid_at: ago(1) })
    await payout({ status: "settled", reference: `adm-payout-${tag}-e4`, paid_at: ago(1), provider: "manual" })
    await resendPayoutEmails()
    const mine = notify.emailPayout.mock.calls.map((c) => c[0]).filter((p) => p.driverClerkUserId === driverUserId)
    expect(mine).toEqual([{ driverClerkUserId: driverUserId, amountKes: 1000, reference: recent.reference, periodMonth: month }])
    expect(notify.notifyPayoutUpdate).not.toHaveBeenCalled()
  })

  it("the approval route answers 400 for an unknown transfer and alerts ops", async () => {
    const res = await transferApproval(
      new Request("http://localhost", { method: "POST", body: JSON.stringify({ reference: "adm-payout-x-202611", amount: 5 }) }),
    )
    expect(res.status).toBe(400)
    expect(notify.alertOpsFinance).toHaveBeenCalledWith(expect.objectContaining({ email: true }))
    expect(paystack.getKesBalance).not.toHaveBeenCalled()
  })

  it("refuses to disburse when the balance is short by KES 1, changing nothing", async () => {
    const p = await payout({ amount_kes: 1000 })
    paystack.getKesBalance.mockResolvedValue(1000 + 20 - 1)
    await expect(disburse([p.id], "ops@x")).rejects.toThrow("Paystack balance too low")
    expect((await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("pending")
    expect(paystack.bulkTransfer).not.toHaveBeenCalled()
  })

  it("the disburse route needs the payouts permission", async () => {
    denied = ["payouts"]
    const res = await disburseRoute(new Request("http://localhost", { method: "POST", body: JSON.stringify({ payoutIds: [1] }) }))
    expect(res.status).toBe(403)
  })

  it("a pause refuses send and retry with a 409, never a 5xx, and changes nothing", async () => {
    payoutsPaused = true
    const p = await payout()
    const failed = await payout({ status: "failed", reference: `adm-payout-${tag}-f`, period_month: new Date("2026-10-01") })
    const send = await disburseRoute(new Request("http://localhost", { method: "POST", body: JSON.stringify({ payoutIds: [p.id] }) }))
    const retry = await retryRoute(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: String(failed.id) }) })
    for (const res of [send, retry]) {
      expect(res.status).toBe(409)
      expect((await res.json()).error).toBe("Driver payouts are paused")
    }
    expect(paystack.bulkTransfer).not.toHaveBeenCalled()
    expect((await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("pending")
    expect((await prisma.payout.findUniqueOrThrow({ where: { id: failed.id } })).status).toBe("failed")
  })

  it("sends in chunks of 100 and marks every row processing first", async () => {
    // 150 rows need distinct (driver, month) pairs only in real use; the test reuses one profile.
    await prisma.payout.createMany({
      data: Array.from({ length: 150 }, (_, i) => ({
        driver_profile_id: profileId,
        amount_kes: 1000,
        provider: "paystack",
        period_month: new Date(Date.UTC(2020 + Math.floor(i / 12), i % 12, 1)),
      })),
    })
    const rows = await prisma.payout.findMany({ where: { driver_profile_id: profileId }, select: { id: true } })
    const result = await disburse(rows.map((r) => r.id), "ops@x")
    expect(result.queued).toBe(150)
    expect(paystack.bulkTransfer).toHaveBeenCalledTimes(2)
    expect(paystack.bulkTransfer.mock.calls[0]![0]).toHaveLength(100)
    expect(paystack.bulkTransfer.mock.calls[1]![0]).toHaveLength(50)
    expect(await prisma.payout.count({ where: { driver_profile_id: profileId, status: "processing" } })).toBe(150)
    expect(paystack.createTransferRecipient).toHaveBeenCalledTimes(1)
    expect(paystack.createTransferRecipient).toHaveBeenCalledWith(
      expect.objectContaining({ type: "mobile_money", bankCode: "MPESA", accountNumber: "0710000000" }),
    )
  })

  it("transfer.success settles once and notifies once", async () => {
    const p = await payout()
    await disburse([p.id], "ops@x")
    const { reference } = await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })
    await handleTransferEvent("transfer.success", { reference: reference!, fee_charged: 2000 })
    await handleTransferEvent("transfer.success", { reference: reference!, fee_charged: 2000 })
    const after = await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })
    expect(after.status).toBe("settled")
    expect(Number(after.fee_kes)).toBe(20)
    expect(notify.notifyPayoutUpdate).toHaveBeenCalledTimes(1)
    expect(notify.notifyPayoutUpdate).toHaveBeenCalledWith(expect.objectContaining({ stage: "settled", driverClerkUserId: driverUserId, reference: expect.stringMatching(/^adm-payout-/), periodMonth: expect.any(Date) }))
  })

  it("a retry after failure reuses the same reference", async () => {
    const p = await payout()
    await disburse([p.id], "ops@x")
    const first = (await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })).reference
    await handleTransferEvent("transfer.failed", { reference: first!, reason: "Recipient unreachable" })
    expect(notify.alertOpsFinance).toHaveBeenCalledTimes(1)
    await disburse([p.id], "ops@x")
    const again = await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })
    expect(again.reference).toBe(first)
    expect(again.status).toBe("processing")
    expect(paystack.bulkTransfer.mock.calls[1]![0][0].reference).toBe(first)
  })

  it("a reversed payout can be sent again, as a new transfer", async () => {
    const p = await payout()
    await disburse([p.id], "ops@x")
    const first = (await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })).reference!
    await handleTransferEvent("transfer.success", { reference: first, fee_charged: 2000 })
    await handleTransferEvent("transfer.reversed", { reference: first })
    expect((await disburse([p.id], "ops@x")).queued).toBe(1)
    const again = await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })
    expect(again).toMatchObject({ status: "processing", paid_at: null, fee_kes: null })
    expect(again.reference).not.toBe(first)
    expect(again.reference).toMatch(/^adm-payout-\d+-202611-r\d+$/)
    expect(await approveTransfer({ reference: again.reference, amount: 100000 })).toBe(true)
    // A late event about the old transfer must not touch the new one.
    await handleTransferEvent("transfer.reversed", { reference: first })
    expect((await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("processing")
  })

  it("sends the amount as it stands when the payout is claimed", async () => {
    const p = await payout()
    // The run is saved again while the balance is being read.
    paystack.getKesBalance.mockImplementation(async () => {
      await prisma.payout.update({ where: { id: p.id }, data: { amount_kes: 750 } })
      return 1_000_000
    })
    await disburse([p.id], "ops@x")
    expect(paystack.bulkTransfer.mock.calls[0]![0][0].amountKes).toBe(750)
  })

  it("saving the same run twice at once makes one payout per driver", async () => {
    const save = (amountKes: number) => savePayoutRun("2026-10", [{ driverProfileId: profileId, amountKes }], "ops@x")
    await Promise.all([save(500), save(600), save(700)])
    expect(await prisma.payout.count({ where: { driver_profile_id: profileId } })).toBe(1)
  })

  it("won't send a settled payout again", async () => {
    const p = await payout({ status: "settled", reference: `adm-payout-${tag}-s` })
    expect((await disburse([p.id], "ops@x")).skipped[0]).toEqual({ id: p.id, reason: "Already settled" })
    expect(paystack.bulkTransfer).not.toHaveBeenCalled()
  })

  it("a batch Paystack refuses is reported as skipped with its reason, not queued", async () => {
    const p = await payout()
    paystack.bulkTransfer.mockRejectedValue(new PaystackError("You cannot initiate third party payouts as a starter business", 400, null))
    const result = await disburse([p.id], "ops@x")
    expect(result.queued).toBe(0)
    expect(result.skipped).toEqual([{ id: p.id, reason: expect.stringContaining("starter business") }])
    expect((await prisma.payout.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("failed")
  })

  it("a changed payout number clears the recipient and notifies; an identical PATCH doesn't", async () => {
    await prisma.driverProfile.update({ where: { id: profileId }, data: { status: "changes_requested", paystack_recipient_code: "RCP_old" } })
    const send = (body: object) => patchProfile(new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }))
    expect((await send({ payout_mpesa_msisdn: "0710000000" })).status).toBe(200)
    expect(notify.notifyPayoutDetailsChanged).not.toHaveBeenCalled()
    expect((await send({ payout_mpesa_msisdn: "0722000000" })).status).toBe(200)
    expect(notify.notifyPayoutDetailsChanged).toHaveBeenCalledTimes(1)
    expect((await prisma.driverProfile.findUniqueOrThrow({ where: { id: profileId } })).paystack_recipient_code).toBeNull()
    await prisma.driverProfile.update({ where: { id: profileId }, data: { status: "approved" } })
  })

  it("ops sees when a driver changed their payout details in the last 30 days, and not before", async () => {
    const p = await payout()
    const change = (daysAgo: number) =>
      prisma.auditEvent.create({
        data: {
          app: "driver-mobile",
          actor_type: "driver",
          action: "payout_change",
          entity_type: "driver_profile",
          entity_id: String(profileId),
          summary: tag,
          created_at: new Date(Date.now() - daysAgo * 86_400_000),
        },
      })
    const db: Db = {
      query: async <R extends object>(sql: string, params: unknown[] = []) => {
        const rows = await prisma.$queryRawUnsafe<R[]>(sql, ...params)
        return { rows, rowCount: rows.length }
      },
    }
    const seen = async () => {
      const list = await (await listPayouts(new Request("http://localhost/v1/ops/payouts?month=2026-11"))).json()
      return [
        list.drivers.find((d: { driverProfileId: number }) => d.driverProfileId === profileId).detailsChangedAt,
        (await queryFinancePayouts(db, "90d")).rows.find((r) => r.id === p.id)!.detailsChangedAt,
      ]
    }
    try {
      await change(31)
      expect(await seen()).toEqual([null, null])
      const at = (await change(2)).created_at.toISOString()
      expect(await seen()).toEqual([at, at])
    } finally {
      await prisma.auditEvent.deleteMany({ where: { summary: tag } })
    }
  })

  it("a bank typed by hand drops the old bank's code", async () => {
    const bank = { payout_method: "bank", payout_bank_name: "KCB", payout_bank_account: "11029012", payout_bank_code: "01" }
    await prisma.driverProfile.update({ where: { id: profileId }, data: { status: "changes_requested", ...bank } })
    const send = (body: object) => patchProfile(new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }))
    expect((await send({ payout_bank_name: "Equity Bank" })).status).toBe(200)
    expect(await prisma.driverProfile.findUniqueOrThrow({ where: { id: profileId } })).toMatchObject({
      payout_bank_name: "Equity Bank",
      payout_bank_code: null,
    })
    await prisma.driverProfile.update({
      where: { id: profileId },
      data: { status: "approved", payout_method: "mpesa", payout_bank_name: null, payout_bank_account: null, payout_bank_code: null },
    })
  })
})
