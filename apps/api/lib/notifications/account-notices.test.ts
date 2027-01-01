import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

let caller = ""
const sendEmail = vi.hoisted(() => vi.fn())
vi.mock("next/headers", () => ({ headers: async () => new Headers({ authorization: "Bearer test" }) }))
vi.mock("@clerk/backend", () => {
  const user = (id: string) => ({ id, firstName: id.split("_").pop(), primaryEmailAddressId: "e", emailAddresses: [{ id: "e", emailAddress: `${id}@example.com` }] })
  return {
    verifyToken: async () => ({ sub: caller }),
    createClerkClient: () => ({
      users: {
        getUser: async (id: string) => user(id),
        getUserList: async ({ userId }: { userId: string[] }) => ({ data: userId.map(user) }),
      },
    }),
  }
})
vi.mock("@/lib/email/send-email", () => ({ sendEmail }))
vi.mock("@/lib/audit", () => ({ auditFromCustomerUser: async () => undefined }))
// The real one calls Upstash over the internet, and the email waits for it.
vi.mock("@/lib/realtime", async (original) => ({ ...(await original<typeof import("@/lib/realtime")>()), publishLive: async () => undefined }))

import { DELETE, PATCH } from "@/app/v1/customer/org/members/[id]/route"
import { PATCH as CUSTOMIZE } from "@/app/v1/customer/org/roles/[roleId]/route"
import { POST as TRANSFER } from "@/app/v1/customer/org/transfer-ownership/route"
import { getCustomerAccess, invalidateAdvertiserAccessCache } from "@/lib/customer/customer-auth"
import { getOrCreateDriverProfile } from "@/lib/driver/driver-profile-store"
import { prisma } from "@/lib/prisma"

const tag = `an${Date.now()}`
const settle = () => new Promise((resolve) => setTimeout(resolve, 400))
const emails = () => sendEmail.mock.calls.map(([to, subject, html]) => ({ to: String(to).replace(`${tag}_`, "").replace("@example.com", ""), subject: subject as string, html: html as string }))
const sends = (userId: string) => prisma.notificationSend.findMany({ where: { clerk_user_id: userId }, orderBy: { id: "asc" } })

describe.skipIf(!testDatabaseUrl())("account notices", { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, "error").mockImplementation(() => {})
    sendEmail.mockResolvedValue({ success: true })
  })

  afterAll(async () => {
    const mine = { clerk_user_id: { startsWith: tag } }
    await prisma.notificationSend.deleteMany({ where: mine })
    await prisma.customerNotification.deleteMany({ where: mine })
    await prisma.driverProfile.deleteMany({ where: mine })
    await prisma.advertiserOrg.deleteMany({ where: { OR: [{ members: { some: mine } }, { name: { contains: tag } }] } })
  })

  describe("welcome", () => {
    it("goes once when two first requests arrive together, and never again after a new organization", async () => {
      caller = `${tag}_Amina`
      const [a, b] = await Promise.all([getCustomerAccess(), getCustomerAccess()])
      if (a.status !== "authorized" || b.status !== "authorized") throw new Error("unreachable")
      expect(b.orgId).toBe(a.orgId)
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(1), { timeout: 5000 })
      expect(emails()[0]).toMatchObject({ to: "Amina", subject: "Welcome to Admobi" })
      expect(emails()[0]!.html).toContain("Amina")
      await settle()

      await prisma.advertiserOrg.delete({ where: { id: a.orgId } })
      invalidateAdvertiserAccessCache(caller)
      const again = await getCustomerAccess()
      expect(again).toMatchObject({ status: "authorized" })
      expect((again as { orgId: number }).orgId).not.toBe(a.orgId)
      await settle()
      expect(sendEmail).toHaveBeenCalledTimes(1)
      expect(await sends(caller)).toMatchObject([{ kind: "advertiser_welcome", channel: "email", status: "sent" }])
    })

    it("never breaks the first request", async () => {
      caller = `${tag}_Broken`
      sendEmail.mockRejectedValue(new Error("Resend is down"))
      expect(await getCustomerAccess()).toMatchObject({ status: "authorized", isOwner: true })
      await vi.waitFor(async () => expect(await sends(caller)).toMatchObject([{ status: "failed" }]), { timeout: 5000 })
    })

    it("greets a driver once, however many first requests there are", async () => {
      const id = `${tag}_Joseph`
      const profiles = await Promise.all([1, 2, 3].map(() => getOrCreateDriverProfile(id)))
      expect(new Set(profiles.map((p) => p.id)).size).toBe(1)
      expect(profiles[0]).toMatchObject({ status: "draft", documents: [] })
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(1), { timeout: 5000 })
      await getOrCreateDriverProfile(id)
      await settle()
      expect(sendEmail).toHaveBeenCalledTimes(1)
      expect(emails()[0]!.html).toContain("driver.admobihq.com")
      expect(await sends(id)).toMatchObject([{ kind: "driver_welcome", audience: "driver" }])
    })
  })

  describe("team changes", () => {
    const owner = `${tag}_Olive`
    const juma = `${tag}_Juma`
    let orgId = 0
    let jumaId = 0
    let viewer = 0
    let editor = 0

    const patch = (id: number, body: object) =>
      PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: String(id) }) })
    const remove = (id: number) => DELETE(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve({ id: String(id) }) })
    const inbox = (userId: string) => prisma.customerNotification.findMany({ where: { clerk_user_id: userId }, orderBy: { id: "asc" } })

    beforeAll(async () => {
      orgId = (await prisma.advertiserOrg.create({ data: { name: `${tag} Foods` } })).id
      const role = (name: string) => prisma.advertiserRole.create({ data: { org_id: orgId, name, permissions: ["campaigns:read"] } })
      viewer = (await role("Viewer")).id
      editor = (await role("Editor")).id
      await prisma.advertiserMember.create({ data: { org_id: orgId, clerk_user_id: owner, is_owner: true } })
      jumaId = (await prisma.advertiserMember.create({ data: { org_id: orgId, clerk_user_id: juma, role_id: viewer } })).id
    })
    beforeEach(() => void (caller = owner))

    it("tells them about each real change, and nothing when nothing changed", async () => {
      expect((await patch(jumaId, { roleId: viewer })).status).toBe(200)
      await settle()
      expect(sendEmail).not.toHaveBeenCalled()

      for (const [i, roleId] of [editor, viewer, editor].entries()) {
        expect((await patch(jumaId, { roleId })).status).toBe(200)
        await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(i + 1), { timeout: 5000 })
      }
      expect(emails()[0]).toMatchObject({ to: "Juma", subject: "Your role changed" })
      expect(emails()[0]!.html).toContain("from Viewer to Editor")
      const rows = await inbox(juma)
      expect(rows).toHaveLength(3)
      expect(rows[0]).toMatchObject({ type: "role_changed", href: "/settings/team", org_id: orgId })
      expect(rows[0]!.body).toBe(`Your role in ${tag} Foods changed from Viewer to Editor.`)
    })

    it("sends one notice for a double click", async () => {
      const results = await Promise.all([patch(jumaId, { roleId: viewer }), patch(jumaId, { roleId: viewer })])
      expect(results.map((r) => r.status)).toEqual([200, 200])
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(1), { timeout: 5000 })
      await settle()
      expect(sendEmail).toHaveBeenCalledTimes(1)
    })

    it("says nothing when a starter role is customised", async () => {
      const starter = await prisma.advertiserRole.create({ data: { org_id: null, name: `${tag} Starter`, permissions: ["campaigns:read"] } })
      try {
        await prisma.advertiserMember.update({ where: { id: jumaId }, data: { role_id: starter.id } })
        const res = await CUSTOMIZE(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ permissions: ["campaigns:read", "media:read"] }) }), {
          params: Promise.resolve({ roleId: String(starter.id) }),
        })
        expect(res.status).toBe(200)
        const moved = await prisma.advertiserMember.findUniqueOrThrow({ where: { id: jumaId } })
        expect(moved.role_id).not.toBe(starter.id)
        await settle()
        expect(sendEmail).not.toHaveBeenCalled()
      } finally {
        await prisma.advertiserMember.update({ where: { id: jumaId }, data: { role_id: viewer } })
        await prisma.advertiserRole.delete({ where: { id: starter.id } })
      }
    })

    it("still changes the role when the notice can't go", async () => {
      sendEmail.mockRejectedValue(new Error("Resend is down"))
      expect((await patch(jumaId, { roleId: editor })).status).toBe(200)
      expect((await prisma.advertiserMember.findUniqueOrThrow({ where: { id: jumaId } })).role_id).toBe(editor)
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalled(), { timeout: 5000 })
    })

    it("emails a removed person only, each time they are removed", async () => {
      const before = (await inbox(juma)).length
      for (const time of [1, 2]) {
        expect((await remove(jumaId)).status).toBe(200)
        await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(time), { timeout: 5000 })
        await prisma.advertiserMember.update({ where: { id: jumaId }, data: { removed_at: null, role_id: viewer } })
      }
      expect(emails()[0]).toMatchObject({ to: "Juma", subject: `You were removed from ${tag} Foods` })
      expect(emails()[0]!.html).not.toContain("/settings/team")
      expect(await inbox(juma)).toHaveLength(before)
      expect((await sends(juma)).filter((s) => s.kind === "member_removed").map((s) => s.channel)).toEqual(["email", "email"])
    })

    it("doesn't email someone who removed themselves", async () => {
      const second = await prisma.advertiserMember.create({ data: { org_id: orgId, clerk_user_id: `${tag}_Self`, is_owner: true } })
      caller = `${tag}_Self`
      expect((await remove(second.id)).status).toBe(200)
      await settle()
      expect(sendEmail).not.toHaveBeenCalled()
    })

    it("tells both people when ownership moves", async () => {
      const res = await TRANSFER(new Request("http://localhost", { method: "POST", body: JSON.stringify({ memberId: jumaId }) }))
      expect(res.status).toBe(200)
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(2), { timeout: 5000 })
      const sent = new Map(emails().map((e) => [e.to, e]))
      expect([...sent.keys()].sort()).toEqual(["Juma", "Olive"])
      const mine = (await inbox(juma)).at(-1)!
      expect(mine).toMatchObject({ type: "ownership_transferred", body: `Olive made you an owner of ${tag} Foods. You can now manage its team, billing and settings.` })
      expect((await inbox(owner)).at(-1)!.body).toBe(`You made Juma an owner of ${tag} Foods. Your role is now Member.`)
    })

    it("doesn't tell an existing owner they became one", async () => {
      await prisma.advertiserMember.update({ where: { clerk_user_id: owner }, data: { is_owner: true, role_id: null } })
      const before = (await inbox(juma)).length
      invalidateAdvertiserAccessCache(owner)
      expect((await TRANSFER(new Request("http://localhost", { method: "POST", body: JSON.stringify({ memberId: jumaId }) }))).status).toBe(200)
      await vi.waitFor(() => expect(sendEmail).toHaveBeenCalledTimes(1), { timeout: 5000 })
      await settle()
      expect(emails()).toMatchObject([{ to: "Olive", subject: "Your role changed" }])
      expect(await inbox(juma)).toHaveLength(before)
    })
  })
})
