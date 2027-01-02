import { beforeEach, describe, expect, it, vi } from "vitest"

const notifyCustomerUsers = vi.fn()
const listOrgMemberIdsWithPermission = vi.fn()
const sendEmail = vi.fn()
const sendAdminEmail = vi.fn()
const notifyOpsStaffAlert = vi.fn()
const notifyUserPush = vi.fn()
const getCustomerEmail = vi.fn()
const getDriverEmail = vi.fn()
const orgFindUnique = vi.fn()
const campaignFindUnique = vi.fn()
const customerNotificationCreateMany = vi.fn()
const driverNotificationCreate = vi.fn()

vi.mock("@/lib/advertiser/advertiser-notify", () => ({
  notifyCustomerUsers: (...a: unknown[]) => notifyCustomerUsers(...a),
  listOrgMemberIdsWithPermission: (...a: unknown[]) => listOrgMemberIdsWithPermission(...a),
}))
vi.mock("@/lib/email/send-email", () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
  sendAdminEmail: (...a: unknown[]) => sendAdminEmail(...a),
}))
vi.mock("@/lib/email/render-template", () => ({ renderTemplate: async () => "<html />" }))
vi.mock("@/lib/push/ops-alerts", () => ({
  notifyOpsStaffAlert: (...a: unknown[]) => notifyOpsStaffAlert(...a),
}))
vi.mock("@/lib/push/user-push", () => ({ notifyUserPush: (...a: unknown[]) => notifyUserPush(...a) }))
vi.mock("@/lib/customer/customer-clerk", () => ({ getCustomerEmail: (...a: unknown[]) => getCustomerEmail(...a) }))
vi.mock("@/lib/driver/driver-clerk", () => ({ getDriverEmail: (...a: unknown[]) => getDriverEmail(...a) }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    campaign: { findUnique: (...a: unknown[]) => campaignFindUnique(...a) },
    advertiserOrg: { findUnique: (...a: unknown[]) => orgFindUnique(...a) },
    customerNotification: {
      createMany: (...a: unknown[]) => customerNotificationCreateMany(...a),
      findFirst: (...a: unknown[]) => customerNotificationFindFirst(...a),
    },
    driverNotification: { create: (...a: unknown[]) => driverNotificationCreate(...a) },
  },
}))

const publishLive = vi.fn(async (..._a: unknown[]) => undefined)
vi.mock("@/lib/realtime", async () => ({
  ...(await vi.importActual<typeof import("@/lib/realtime")>("@/lib/realtime")),
  publishLive: (...a: unknown[]) => publishLive(...a),
}))
const sendNotices = vi.fn()
vi.mock("@/lib/notifications/send-once", () => ({ sendNotices: (...a: unknown[]) => sendNotices(...a) }))

const customerNotificationFindFirst = vi.fn(async (..._a: unknown[]): Promise<unknown> => null)
const m = () => import("./money-notify")

beforeEach(() => {
  vi.clearAllMocks()
  listOrgMemberIdsWithPermission.mockResolvedValue(["user_a", "user_b"])
  getCustomerEmail.mockResolvedValue("a@x.co")
  orgFindUnique.mockResolvedValue({ name: "Acme", billing_email: "A@x.co" })
})

describe("notifyPaymentNotApplied", () => {
  const campaign = { id: 7, name: "Launch" }
  const withVideo = (seconds: number) => ({ format: "taxi_top", slot_seconds: 10, creatives: [{ media_asset: { name: "spot.mp4", width: 960, height: 320, duration_seconds: seconds } }] })
  const body = () => (notifyCustomerUsers.mock.calls[0]![1] as { body: string }).body

  it("a paid campaign that only needs submitting says so", async () => {
    campaignFindUnique.mockResolvedValue(withVideo(10))
    await (await m()).notifyPaymentNotApplied({ orgId: 1, amountKes: 5000, campaign, shortKes: 0 })
    expect(body()).toBe("KES 5,000 is in your balance. Submit Launch again to use it.")
  })

  it("says what is wrong first when its video is longer than the ad", async () => {
    campaignFindUnique.mockResolvedValue(withVideo(30))
    await (await m()).notifyPaymentNotApplied({ orgId: 1, amountKes: 5000, campaign, shortKes: 0 })
    expect(body()).toBe(
      `KES 5,000 is in your balance. "spot.mp4": This video is 30 seconds long, and this campaign's ad length is 10. Use a shorter video or a longer ad length. Then submit Launch again to use it.`,
    )
  })

  it("doesn't look at the artwork when more money is needed, and a failure never reaches the payment", async () => {
    await (await m()).notifyPaymentNotApplied({ orgId: 1, amountKes: 5000, campaign, shortKes: 100 })
    expect(campaignFindUnique).not.toHaveBeenCalled()
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    notifyCustomerUsers.mockRejectedValueOnce(new Error("inbox down"))
    await expect((await m()).notifyPaymentNotApplied({ orgId: 1, amountKes: 5000, campaign, shortKes: 100 })).resolves.toBeUndefined()
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})

describe("notifyPaymentReceived", () => {
  it("campaign payment: one email per distinct address, no inbox row", async () => {
    const { notifyPaymentReceived } = await m()
    await notifyPaymentReceived({
      orgId: 1,
      payerUserId: "user_a",
      amountKes: 50000,
      channel: "mobile_money",
      invoiceNumber: "INV-2026-000001",
      campaign: { id: 7, name: "Launch" },
    })
    expect(sendEmail).toHaveBeenCalledTimes(1)
    expect(sendEmail.mock.calls[0]![1]).toBe("Receipt: KES 50,000 for Launch")
    expect(notifyCustomerUsers).not.toHaveBeenCalled()
  })

  it("top-up: one email plus an inbox notice titled Payment received", async () => {
    orgFindUnique.mockResolvedValue({ name: "Acme", billing_email: "billing@x.co" })
    const { notifyPaymentReceived } = await m()
    await notifyPaymentReceived({
      orgId: 1,
      payerUserId: "user_a",
      amountKes: 2000,
      channel: "card",
      invoiceNumber: "INV-2026-000002",
      campaign: null,
    })
    expect(sendEmail).toHaveBeenCalledTimes(1)
    expect(sendEmail.mock.calls[0]![0]).toEqual(["a@x.co", "billing@x.co"])
    expect(notifyCustomerUsers).toHaveBeenCalledWith(
      ["user_a", "user_b"],
      expect.objectContaining({ type: "payment_received", title: "Payment received", body: "KES 2,000 added to your balance." }),
    )
  })

  it("a booking payment we hold back: a receipt for the booking, and only people who can open the balance hear about it", async () => {
    const { notifyPaymentReceived } = await m()
    const held = { orgId: 1, payerUserId: null, amountKes: 2000, channel: "card", invoiceNumber: "INV-3", campaign: { id: 7, name: "Launch" }, heldBack: true }
    await notifyPaymentReceived(held)
    expect(sendEmail.mock.calls[0]![1]).toBe("Receipt: KES 2,000 for Launch")
    expect(notifyCustomerUsers).toHaveBeenCalledWith(["user_a", "user_b"], expect.objectContaining({ body: "KES 2,000 added to your balance." }))
  })

  it("sends no email when neither address exists", async () => {
    getCustomerEmail.mockResolvedValue(null)
    orgFindUnique.mockResolvedValue({ name: "Acme", billing_email: null })
    const { notifyPaymentReceived } = await m()
    await notifyPaymentReceived({
      orgId: 1, payerUserId: "u", amountKes: 10, channel: null, invoiceNumber: "INV", campaign: null,
    })
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("never rejects when sendEmail throws", async () => {
    sendEmail.mockRejectedValue(new Error("resend down"))
    const err = vi.spyOn(console, "error").mockImplementation(() => {})
    const { notifyPaymentReceived } = await m()
    await expect(
      notifyPaymentReceived({
        orgId: 1, payerUserId: "u", amountKes: 10, channel: null, invoiceNumber: "INV", campaign: null,
      }),
    ).resolves.toBeUndefined()
    expect(sendAdminEmail).toHaveBeenCalledTimes(1)
    err.mockRestore()
  })

  it("alerts ops (push + admin email) for every settled payment", async () => {
    const { notifyPaymentReceived } = await m()
    await notifyPaymentReceived({
      orgId: 1, payerUserId: "u", amountKes: 50000, channel: "mobile_money", invoiceNumber: "INV-9",
      campaign: { id: 7, name: "Launch" },
    })
    expect(notifyOpsStaffAlert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "finance", title: "Payment received: KES 50,000 from Acme" }),
    )
    expect(sendAdminEmail).toHaveBeenCalledWith("Payment received: KES 50,000 from Acme", "<html />", "finance")
  })
})

describe("notifyCreditReleased", () => {
  it("completed reason says finished under budget", async () => {
    const { notifyCreditReleased } = await m()
    await notifyCreditReleased({ orgId: 1, amountKes: 2000, campaign: { id: 7, name: "Launch" }, reason: "completed" })
    const input = notifyCustomerUsers.mock.calls[0]![1]
    expect(input.title).toBe("KES 2,000 back in your balance")
    expect(input.body).toContain("finished under budget")
    expect(input.type).toBe("credit_released")
  })

  it("the nightly job running twice in a day says it once", async () => {
    const { notifyCreditReleased } = await m()
    customerNotificationFindFirst.mockResolvedValueOnce({ id: 1 })
    await notifyCreditReleased({ orgId: 1, amountKes: 2000, campaign: { id: 7, name: "Launch" }, reason: "completed" })
    expect(notifyCustomerUsers).not.toHaveBeenCalled()
  })
})

describe("notifyRefundUpdate", () => {
  it("delayed also alerts ops by push and email", async () => {
    const { notifyRefundUpdate } = await m()
    await notifyRefundUpdate({ orgId: 1, amountKes: 500, method: "mpesa", stage: "delayed" })
    expect(customerNotificationCreateMany).toHaveBeenCalled()
    expect(notifyOpsStaffAlert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "finance", href: "/(ops)/finances", title: "Refund needs attention: Acme" }),
    )
    expect(sendAdminEmail).toHaveBeenCalledTimes(1)
  })

  it("sent emails the payer-side addresses and pushes", async () => {
    const { notifyRefundUpdate } = await m()
    await notifyRefundUpdate({ orgId: 1, amountKes: 500, method: "card", stage: "sent" })
    expect(notifyCustomerUsers).toHaveBeenCalledWith(
      ["user_a", "user_b"],
      expect.objectContaining({
        type: "refund_sent",
        body: "KES 500 is going back to your card. It can take up to 10 business days.",
      }),
    )
    expect(sendEmail).toHaveBeenCalledWith(["A@x.co"], "Refund on its way", "<html />")
  })
})

describe("a refund of an invoice payment", () => {
  const document = { id: 5, number: "INV/2027/0005", status: "sent" as const, balanceKes: 400, overpaidKes: 0 }
  const refund = { orgId: 1, amountKes: 400, method: "mpesa" as const }

  it("names the invoice, says what is owed now, and links to the invoices", async () => {
    const { notifyRefundUpdate } = await m()
    await notifyRefundUpdate({ ...refund, stage: "sent", document })
    expect(notifyCustomerUsers.mock.calls[0]![1]).toMatchObject({
      href: "/billing?tab=invoices",
      body: "KES 400 for invoice INV/2027/0005 is going back to your M-Pesa. It can take up to 10 business days. INV/2027/0005 now has KES 400 owed.",
    })
    await notifyRefundUpdate({ ...refund, stage: "processed", document })
    expect(customerNotificationCreateMany.mock.calls[0]![0].data[0]).toMatchObject({
      href: "/billing?tab=invoices", body: "KES 400 for invoice INV/2027/0005 has been returned.",
    })
  })

  it("tells ops which invoice is overpaid when it fails", async () => {
    const { notifyRefundUpdate } = await m()
    await notifyRefundUpdate({ ...refund, stage: "delayed", document: { ...document, balanceKes: 0, overpaidKes: 400 } })
    expect(customerNotificationCreateMany.mock.calls[0]![0].data[0]).toMatchObject({ href: "/billing?tab=invoices", body: expect.stringContaining("INV/2027/0005") })
    expect(notifyOpsStaffAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Refund needs attention: Acme, INV/2027/0005",
        body: "A KES 400 refund on invoice INV/2027/0005 failed or needs attention in Paystack. INV/2027/0005 is now overpaid by KES 400.",
      }),
    )
  })
})

describe("alertOpsFinance", () => {
  it("pushes a finance alert to the finances screen; email only when asked", async () => {
    const { alertOpsFinance } = await m()
    await alertOpsFinance({ title: "T", body: "B" })
    expect(notifyOpsStaffAlert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "finance", href: "/(ops)/finances", title: "T", body: "B" }),
    )
    expect(sendAdminEmail).not.toHaveBeenCalled()
    await alertOpsFinance({ title: "T", body: "B", email: true })
    expect(sendAdminEmail).toHaveBeenCalledWith("T", "<html />", "finance")
  })
})

describe("billing document payments", () => {
  const paid = { orgId: 1, payerUserId: "user_a", amountKes: 1000, channel: "card", paidAt: new Date("2027-01-02") }
  const invoice = { id: 5, number: "INV/2027/0005", status: "sent" as const, overpaidKes: 0 }

  it("sends a receipt and an inbox notice about the invoice, never the balance", async () => {
    const { notifyDocumentPaid } = await m()
    await notifyDocumentPaid({ ...paid, document: invoice })
    expect(sendEmail.mock.calls[0]![1]).toBe("Receipt: KES 1,000 for invoice INV/2027/0005")
    const notice = notifyCustomerUsers.mock.calls[0]![1]
    expect(notice).toMatchObject({ type: "payment_received", body: "KES 1,000 paid on invoice INV/2027/0005.", href: "/billing?tab=invoices" })
    expect(notifyOpsStaffAlert).toHaveBeenCalledWith(expect.objectContaining({ title: "Payment received: KES 1,000 from Acme" }))
  })

  it("asks ops to look when the invoice was void or is now overpaid, even if the receipt fails", async () => {
    sendEmail.mockRejectedValueOnce(new Error("resend down"))
    const err = vi.spyOn(console, "error").mockImplementation(() => {})
    const { notifyDocumentPaid } = await m()
    await notifyDocumentPaid({ ...paid, document: { ...invoice, status: "void" as const } })
    await notifyDocumentPaid({ ...paid, document: { ...invoice, overpaidKes: 400 } })
    const alerts = notifyOpsStaffAlert.mock.calls.map((c) => c[0])
    expect(alerts[0].title).toBe("Check this payment: KES 1,000 on INV/2027/0005, which is void")
    expect(alerts[1].title).toBe("Check this payment: INV/2027/0005 is overpaid by KES 400")
    expect(alerts[0].body).toContain("Paystack dashboard")
    expect(notifyCustomerUsers).toHaveBeenCalledTimes(2)
    err.mockRestore()
  })

  it("the live payment event names the invoice, and a top-up's names nothing", async () => {
    const { notifyDocumentPaid, notifyPaymentReceived } = await m()
    const events = () => publishLive.mock.calls.map((c) => c[1]).filter((e) => (e as { topic: string }).topic === "payment")
    await notifyDocumentPaid({ ...paid, document: invoice })
    expect(events()).toEqual([{ topic: "payment", id: 5 }])
    publishLive.mockClear()
    await notifyPaymentReceived({ orgId: 1, payerUserId: "user_a", amountKes: 1000, channel: "card", invoiceNumber: "INV-1", campaign: null })
    expect(events()).toEqual([{ topic: "payment" }])
  })

  it("a failed invoice payment isn't called a top-up", async () => {
    const { notifyPaymentFailed } = await m()
    await notifyPaymentFailed({ orgId: 1, payerUserId: "user_a", campaign: null, documentNumber: "INV/2027/0005" })
    expect(customerNotificationCreateMany.mock.calls[0]![0].data[0]).toMatchObject({
      body: "Nothing was charged for invoice INV/2027/0005. You can try again.",
      href: "/billing?tab=invoices",
    })
  })

  it("tells ops how a quote was answered", async () => {
    const { notifyQuoteAnswered } = await m()
    await notifyQuoteAnswered({ orgId: 1, document: { id: 6, number: "QT/2027/0006" }, decision: "declined", reason: "Too dear" })
    expect(notifyOpsStaffAlert).toHaveBeenCalledWith(expect.objectContaining({ title: "Quote QT/2027/0006 declined by Acme", body: expect.stringContaining("Too dear") }))
  })
})

describe("driver notices", () => {
  const payout = { driverClerkUserId: "drv", amountKes: 3000, method: "mpesa" as const, reference: "adm-payout-42-202611", periodMonth: new Date("2026-11-01T00:00:00Z") }

  it("payout settled is emailed once per transfer, and a failed email changes nothing", async () => {
    const { notifyPayoutUpdate } = await m()
    await notifyPayoutUpdate({ ...payout, stage: "settled" })
    const [[notice]] = sendNotices.mock.calls[0]! as [[Record<string, never> & { email: { build: (to: object) => Promise<{ subject: string }> } }]]
    expect(notice).toMatchObject({ kind: "driver_payout", subject: "adm-payout-42-202611", audience: "driver", clerkUserId: "drv" })
    expect(notice).not.toHaveProperty("inbox")
    expect(notice).not.toHaveProperty("push")
    expect((await notice.email.build({ firstName: "Joseph" })).subject).toBe("KES 3,000 has been paid for November 2026")

    await notifyPayoutUpdate({ ...payout, stage: "failed" })
    expect(sendNotices).toHaveBeenCalledTimes(1)

    sendNotices.mockRejectedValueOnce(new Error("database down"))
    const err = vi.spyOn(console, "error").mockImplementation(() => {})
    await expect(notifyPayoutUpdate({ ...payout, stage: "settled" })).resolves.toBeUndefined()
    err.mockRestore()
  })

  it("payout settled writes an inbox row and a push", async () => {
    const { notifyPayoutUpdate } = await m()
    await notifyPayoutUpdate({ ...payout, stage: "settled" })
    expect(driverNotificationCreate).toHaveBeenCalledWith({
      data: { clerk_user_id: "drv", type: "payout_settled", title: "Payout sent", body: "KES 3,000 sent to your M-Pesa." },
    })
    expect(notifyUserPush).toHaveBeenCalledWith("driver", "drv", expect.objectContaining({ title: "Payout sent" }))
  })

  it("payout details changed is also emailed", async () => {
    getDriverEmail.mockResolvedValue("d@x.co")
    const { notifyPayoutDetailsChanged } = await m()
    await notifyPayoutDetailsChanged("drv")
    expect(driverNotificationCreate).toHaveBeenCalled()
    expect(sendEmail).toHaveBeenCalledWith("d@x.co", "Your payout details changed", "<html />")
  })
})
