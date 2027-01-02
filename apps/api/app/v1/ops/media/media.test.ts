import { deflateSync } from "node:zlib"

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { AUDIT_ENTITY_TYPES, MAX_CREATIVE_BYTES, MAX_CREATIVES_PER_CAMPAIGN, nairobiDay, OPS_PICTURE_MAX_BYTES, type MediaFolderDto, type OpsMediaAssetDto, type PickedPicture } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

const tag = `opm${Date.now()}`
/** Who asks. The real permission check runs: only Clerk is a stand-in. */
let who = ""
const as = (role: "campaigns" | "announcements" | "both" | "neither") => void (who = `${tag}_${role}`)

const audit = vi.hoisted(() => vi.fn())
const put = vi.hoisted(() => vi.fn())
const del = vi.hoisted(() => vi.fn())
const cloud = vi.hoisted(() => ({ upload: vi.fn(), destroy: vi.fn(), resource: vi.fn() }))
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: who }),
  currentUser: async () => ({ id: who, primaryEmailAddressId: "e", emailAddresses: [{ id: "e", emailAddress: `${who}@admobihq.com` }] }),
  clerkClient: async () => ({ users: { getOrganizationMembershipList: async ({ userId }: { userId: string }) => ({ data: [{ organization: { id: "org_test" }, role: userId.endsWith("_admin") ? "org:admin" : "org:member" }] }) } }),
}))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("@/lib/audit", async () => ({ ...(await vi.importActual<object>("@/lib/audit")), auditFromOpsUser: audit }))
vi.mock("@/lib/realtime", async () => ({ ...(await vi.importActual<object>("@/lib/realtime")), publishLive: vi.fn() }))
// Nothing is ever uploaded for real.
vi.mock("@vercel/blob", () => ({ put, del }))
vi.mock("@/lib/storage/cloudinary", () => ({
  cloudinary: {
    config: () => ({ cloud_name: "test", api_key: "key", api_secret: "secret" }),
    url: (id: string, options: Record<string, unknown>) => `https://cloud.test/${id}?${new URLSearchParams(Object.entries(options).map(([k, v]) => [k, String(v)]))}`,
    utils: { api_sign_request: () => "sig" },
    api: { resource: cloud.resource },
    uploader: { upload: cloud.upload, destroy: cloud.destroy },
  },
}))

import { POST as OLD_UPLOAD } from "@/app/v1/notifications/broadcast-image/route"
import { POST as BOOKING_ARTWORK } from "@/app/v1/ops/bookings/[id]/creatives/route"
import { GET as PUBLIC_FEED } from "@/app/v1/public/announcements/route"
import { pictureForMessage } from "@/lib/ops-media/pictures"
import { readPicture } from "@/lib/ops-media/read-picture"
import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { attachDirectUpload } from "@/lib/campaigns/attach-creative"
import { claimDirectUpload, getOwnedMediaAsset, toMediaAssetDto } from "@/lib/campaigns/media-asset-store"
import { loadOpsBooking } from "@/lib/bookings/booking-links"
import { prisma } from "@/lib/prisma"
import { addDays, dayDate } from "@/lib/reports/period"

import { GET as FILE } from "./[id]/file/route"
import { POST as FOR_MESSAGE } from "./[id]/message-picture/route"
import { DELETE, PATCH } from "./[id]/route"
import { DELETE as UNSTAR, PUT as STAR } from "./[id]/star/route"
import { DELETE as DELETE_FOLDER, PATCH as RENAME_FOLDER } from "./folders/[id]/route"
import { GET as FOLDERS, POST as NEW_FOLDER } from "./folders/route"
import { GET, POST } from "./route"
import { POST as TICKET } from "./uploads/route"

const STORE = "https://teststore1.public.blob.vercel-storage.com"

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))
/** A real 3 by 2 PNG. */
const PNG = (() => {
  const chunk = (type: string, data: Uint8Array) => [0, 0, 0, data.length, ...ascii(type), ...data, 0, 0, 0, 0]
  return new Uint8Array([0x89, ...ascii("PNG"), 13, 10, 26, 10, ...chunk("IHDR", new Uint8Array([0, 0, 0, 3, 0, 0, 0, 2, 8, 2, 0, 0, 0])), ...chunk("IDAT", deflateSync(new Uint8Array(20))), ...chunk("IEND", new Uint8Array())])
})()
/** SOI, an EXIF block, then a baseline frame of 1200 by 600. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 6, 1, 2, 3, 4, 0xff, 0xc4, 0, 3, 0, 0xff, 0xc0, 0, 17, 8, 0x02, 0x58, 0x04, 0xb0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9])
const webp = (kind: string, body: number[]) => new Uint8Array([...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBP"), ...ascii(kind), 0, 0, 0, 0, ...body, 0, 0, 0, 0])

describe("readPicture", () => {
  it("reads the type and size from the file itself", () => {
    expect(readPicture(PNG)).toEqual({ contentType: "image/png", extension: "png", width: 3, height: 2 })
    expect(readPicture(JPEG)).toEqual({ contentType: "image/jpeg", extension: "jpg", width: 1200, height: 600 })
    expect(readPicture(webp("VP8X", [0, 0, 0, 0, 0xaf, 4, 0, 0x57, 2, 0]))).toMatchObject({ contentType: "image/webp", width: 1200, height: 600 })
    expect(readPicture(webp("VP8 ", [0, 0, 0, 0x9d, 1, 0x2a, 0xb0, 4, 0x58, 2]))).toMatchObject({ width: 1200, height: 600 })
    // 1200 - 1 in the low 14 bits, 600 - 1 in the next 14.
    const bits = 1199 | (599 << 14)
    expect(readPicture(webp("VP8L", [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, bits >>> 24, 0]))).toMatchObject({ width: 1200, height: 600 })
  })

  it("refuses what isn't one, or is cut short", () => {
    for (const bytes of [new Uint8Array(), new Uint8Array(ascii("<svg onload=alert(1)>".repeat(5))), new Uint8Array(ascii("GIF89a".padEnd(60, "x"))), PNG.slice(0, 20), JPEG.slice(0, 12), webp("ABCD", [0, 0, 0, 0, 0, 0]), new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, ...Array(40).fill(0)])]) {
      expect(readPicture(bytes)).toBeNull()
    }
  })
})

describe.skipIf(!testDatabaseUrl())("the ops Media Manager", { timeout: 60_000 }, () => {
  const at = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) })
  const send = (body: unknown, method = "POST") => new Request("http://localhost/x", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const plain = () => new Request("http://localhost/x")
  const form = (bytes: Uint8Array<ArrayBuffer>) => {
    const data = new FormData()
    data.set("file", new File([bytes], "flag.png", { type: "image/png" }))
    return new Request("http://localhost/x", { method: "POST", body: data })
  }
  const list = async (query = "") => (await (await GET(new Request(`http://localhost/v1/ops/media?search=${tag}${query}`))).json()) as { items: OpsMediaAssetDto[]; total: number }
  const names = async (query = "") => (await list(query)).items.map((file) => file.name.replace(`${tag} `, ""))
  const folders = async () => ((await (await FOLDERS()).json()) as MediaFolderDto[]).filter((folder) => folder.name.startsWith(tag))

  /** What Cloudinary says it stored. */
  const stored = (over: Record<string, unknown> = {}) => ({ format: "png", bytes: 1000, width: 960, height: 320, ...over })
  /** A file uploaded with a ticket, as the app does it. */
  const upload = async (name = "file", over: Record<string, unknown> = {}, folderId?: number) => {
    const contentType = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", mp4: "video/mp4" }[(over.format as string) ?? "png"] ?? "image/png"
    const ticket = (await (await TICKET(send({ contentType }))).json()) as { uploadId: string; resourceType: string }
    cloud.resource.mockResolvedValueOnce(stored(over))
    return POST(send({ uploadId: ticket.uploadId, resourceType: ticket.resourceType, filename: `${tag} ${name}`, folderId }))
  }
  const add = async (...args: Parameters<typeof upload>) => (await (await upload(...args)).json()) as OpsMediaAssetDto
  /** A picture from before the Media Manager: public, described, and with no private file. */
  const oldPicture = (name = "old") =>
    prisma.opsMediaAsset.create({
      data: { name: `${tag} ${name}`, alt: "The Kenyan flag", url: `${STORE}/ops-pictures/${tag}-${name}.jpg`, content_type: "image/jpeg", size_bytes: 5, width: 1200, height: 600, created_by_email: "ops@admobihq.com" },
    })
  const row = (id: number) => prisma.opsMediaAsset.findUnique({ where: { id } })
  const pick = (id: number, body: object = { alt: "A flag at dawn" }) => FOR_MESSAGE(send(body), at(id))
  const greeting = (key: string, image_url: string | null, over: object = {}) =>
    prisma.holidayGreeting.create({
      data: { holiday_key: `custom_${tag}${key}`, year: 2089, name: `Day ${key}`, date: dayDate(addDays(nairobiDay(new Date()), 30)), channels: ["in_app"], audiences: ["customer"], title: "Hi", body: "Hi", image_url, image_alt: "Before", ...over },
    })
  const destroyed = () => cloud.destroy.mock.calls.map((call) => call[0] as string)

  beforeAll(async () => {
    for (const role of ["campaigns", "announcements", "both", "neither"] as const) {
      const permissions = role === "both" ? ["campaigns", "announcements"] : role === "neither" ? ["support", "finances"] : [role]
      const made = await prisma.opsRole.create({ data: { name: `${tag} ${role}`, permissions } })
      await prisma.opsRoleAssignment.create({ data: { clerk_user_id: `${tag}_${role}`, role_id: made.id } })
    }
  })
  beforeEach(() => {
    vi.clearAllMocks()
    cloud.resource.mockReset()
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_TestStore1_secret")
    vi.stubEnv("CLERK_ORG_ID", "org_test")
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JPEG)))
    as("both")
    put.mockImplementation(async (path: string) => ({ url: `${STORE}/${path}` }))
    del.mockResolvedValue(undefined)
    cloud.destroy.mockResolvedValue({ result: "ok" })
    cloud.upload.mockResolvedValue(stored())
  })
  afterEach(async () => {
    vi.unstubAllGlobals()
    await prisma.holidayGreeting.deleteMany({ where: { holiday_key: { startsWith: `custom_${tag}` } } })
    await prisma.opsMediaAsset.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.opsMediaFolder.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.announcementBroadcast.deleteMany({ where: { title: { startsWith: tag } } })
    await prisma.campaign.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.mediaAsset.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.advertiserOrg.deleteMany({ where: { name: { startsWith: tag } } })
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await prisma.opsRoleAssignment.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.opsRole.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.$disconnect()
  })

  describe("who", () => {
    it("lets in campaigns or announcements, and nobody else, on every route", async () => {
      const file = await add()
      const folder = (await (await NEW_FOLDER(send({ name: `${tag} f` }))).json()) as MediaFolderDto
      const calls = (): (() => Promise<Response>)[] => [
        () => GET(plain()),
        () => TICKET(send({ contentType: "image/png" })),
        () => upload("second"),
        () => FILE(plain(), at(file.id)),
        () => STAR(plain(), at(file.id)),
        () => UNSTAR(plain(), at(file.id)),
        () => pick(file.id),
        () => PATCH(send({ name: `${tag} again` }), at(file.id)),
        () => FOLDERS(),
        () => NEW_FOLDER(send({ name: `${tag} ${who}` })),
        () => RENAME_FOLDER(send({ name: `${tag} f2` }), at(folder.id)),
      ]
      for (const role of ["campaigns", "announcements"] as const) {
        as(role)
        for (const [i, call] of calls().entries()) expect((await call()).status, `${role}, route ${i}`).toBeLessThan(300)
      }
      as("neither")
      const before = await row(file.id)
      put.mockClear()
      for (const [i, call] of [...calls(), () => DELETE(plain(), at(file.id)), () => DELETE_FOLDER(plain(), at(folder.id))].entries()) {
        expect((await call()).status, `route ${i}`).toBe(403)
      }
      expect(await row(file.id)).toEqual(before)
      expect(put).not.toHaveBeenCalled()
      as("campaigns")
      expect((await DELETE(plain(), at(file.id))).status).toBe(200)
      as("announcements")
      expect((await DELETE_FOLDER(plain(), at(folder.id))).status).toBe(200)
      // Making announcements is still its own permission, and so is booking.
      as("campaigns")
      expect((await OLD_UPLOAD(form(PNG))).status).toBe(403)
      as("announcements")
      expect((await BOOKING_ARTWORK(send({ opsMediaId: 1 }), at(1))).status).toBe(403)
    })
  })

  it("refuses when there is no permission to ask for, except an admin", async () => {
    for (const rule of [undefined, null, [], ""]) expect((await requireOpsPermissionAccess(rule as never)).error?.status, String(rule)).toBe(403)
    expect((await requireOpsPermissionAccess("campaigns")).error).toBeUndefined()
    who = `${tag}_admin`
    expect((await requireOpsPermissionAccess(undefined as never)).error).toBeUndefined()
  })

  describe("uploads", () => {
    it("signs them under ops's own prefix, and saves what storage says, not the client", async () => {
      const ticket = (await (await TICKET(send({ contentType: "image/png" }))).json()) as { uploadId: string; fields: Record<string, string> }
      expect(ticket.fields).toMatchObject({ public_id: `ops-media/${ticket.uploadId}`, type: "authenticated", overwrite: "false" })
      expect((await TICKET(send({ contentType: "image/webp" }))).status).toBe(400)
      expect((await TICKET(send({ contentType: "image/png", sizeBytes: MAX_CREATIVE_BYTES + 1 }))).status).toBe(400)

      const answer = await upload("clip", { format: "mp4", width: 960, height: 320, duration: 9.5 })
      expect(answer.status).toBe(201)
      expect(await answer.json()).toMatchObject({ name: `${tag} clip`, resource_type: "video", content_type: "video/mp4", duration_seconds: "9.5", created_by_name: `${tag}_both@admobihq.com`, alt: null, public_url: null, message_only: false, used_in: [] })
      expect(put).not.toHaveBeenCalled()
      expect(AUDIT_ENTITY_TYPES).toEqual(expect.arrayContaining(["ops_media_asset", "ops_media_folder"]))
    })

    it("refuses a wrong type and one that is too big, and removes them from storage", async () => {
      expect((await upload("fake", { format: "svg" })).status).toBe(400)
      expect((await upload("huge", { bytes: MAX_CREATIVE_BYTES + 1 })).status).toBe(400)
      expect(destroyed()).toHaveLength(2)
      expect(destroyed().every((id) => id.startsWith("ops-media/"))).toBe(true)
      expect((await list()).total).toBe(0)
    })

    it("saves one upload once, and leaves no file when the folder is gone or the database fails", async () => {
      const ticket = (await (await TICKET(send({ contentType: "image/png" }))).json()) as { uploadId: string }
      cloud.resource.mockResolvedValue(stored())
      const body = { uploadId: ticket.uploadId, resourceType: "image", filename: `${tag} twice` }
      const both = await Promise.all([POST(send(body)), POST(send(body))])
      expect(both.map((a) => a.status).sort()).toEqual([201, 409])
      expect(destroyed()).toEqual([])

      expect((await upload("nowhere", {}, 999_999_999)).status).toBe(404)
      expect(destroyed()).toHaveLength(1)
      const spy = vi.spyOn(prisma.opsMediaAsset, "create").mockRejectedValueOnce(new Error("no database"))
      expect((await upload("lost")).status).toBe(500)
      spy.mockRestore()
      expect(destroyed()).toHaveLength(2)
      expect(await names()).toEqual(["twice"])
    })

    it("streams a private file, and the public one of an old picture", async () => {
      const file = await add()
      const old = await oldPicture()
      for (const [id, from] of [[file.id, "https://cloud.test/ops-media/"], [old.id, old.url!]] as const) {
        const answer = await FILE(plain(), at(id))
        expect(answer.status).toBe(200)
        expect(answer.headers.get("cache-control")).toMatch(/private/)
        expect(vi.mocked(fetch).mock.lastCall![0]).toEqual(expect.stringContaining(from))
      }
      vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 500 }))
      expect((await FILE(plain(), at(old.id))).status).toBe(502)
    })
  })

  describe("the list", () => {
    it("finds, filters and sorts like an advertiser's", async () => {
      const used = await add("b used", { bytes: 10 })
      await add("a clip", { format: "mp4", bytes: 30 })
      await oldPicture("c old")
      expect(await names()).toEqual(["c old", "a clip", "b used"])
      expect(await names("&sort=name")).toEqual(["a clip", "b used", "c old"])
      expect(await names("&sort=size")).toEqual(["a clip", "b used", "c old"])
      expect(await names("&type=video")).toEqual(["a clip"])
      expect((await (await GET(new Request("http://localhost/x?search=kenyan%20FLAG"))).json() as { items: OpsMediaAssetDto[] }).items.map((f) => f.name)).toContain(`${tag} c old`)
      expect(await list("&pageSize=1&page=2")).toMatchObject({ total: 3, items: [{ name: `${tag} a clip` }] })

      const { url } = (await (await pick(used.id)).json()) as PickedPicture
      await greeting("a", url)
      expect(await names("&usage=used")).toEqual(["b used"])
      expect(await names("&usage=unused")).toEqual(["c old", "a clip"])
    })

    it("keeps stars to the person", async () => {
      const file = await add()
      as("campaigns")
      for (let i = 0; i < 2; i++) expect((await STAR(plain(), at(file.id))).status).toBe(200)
      expect((await list()).items[0]!.starred).toBe(true)
      expect(await names("&starred=true")).toEqual(["file"])
      as("announcements")
      expect((await list()).items[0]!.starred).toBe(false)
      expect((await UNSTAR(plain(), at(file.id))).status).toBe(200)
      expect(await names("&starred=true")).toEqual([])
      as("campaigns")
      expect((await list()).items[0]!.starred).toBe(true)
      expect((await UNSTAR(plain(), at(file.id))).status).toBe(200)
      expect((await list()).items[0]!.starred).toBe(false)
      expect((await STAR(plain(), at(999_999_999))).status).toBe(404)
    })

    it("has nothing of an advertiser's, and gives an advertiser nothing of ours", async () => {
      const org = await prisma.advertiserOrg.create({ data: { name: `${tag} org` } })
      const theirs = await prisma.mediaAsset.create({ data: { org_id: org.id, name: `${tag} theirs`, cloudinary_public_id: `media/${org.id}/${tag}`, content_type: "image/png", size_bytes: 1, width: 960, height: 320 } })
      const ours = await add("ours")
      expect(await names()).toEqual(["ours"])
      const mine = await row(ours.id)
      if (!(await row(theirs.id))) expect((await pick(theirs.id)).status).toBe(404)
      expect(await pictureForMessage(`https://cloud.test/${theirs.cloudinary_public_id}`)).toBeNull()
      if (!(await prisma.mediaAsset.findUnique({ where: { id: ours.id } }))) expect(await getOwnedMediaAsset(org.id, ours.id)).toBeNull()

      // An advertiser who somehow knew the upload id of an ops file: their claim looks under their own prefix.
      cloud.resource.mockImplementation(async (id: string) => {
        if (id === mine!.cloudinary_public_id) return stored()
        throw { http_code: 404 }
      })
      const uploadId = mine!.cloudinary_public_id!.split("/")[1]!
      expect((await claimDirectUpload(org.id, { uploadId, resourceType: "image" })).error?.status).toBe(400)
      const campaign = await booking()
      const answer = await attachDirectUpload({ uploadId, resourceType: "image" }, (await loadOpsBooking(campaign.id))!, { orgId: org.id, userId: "user_1", audit: async () => {} })
      expect(answer.status).toBe(400)
    })
  })

  describe("folders", () => {
    const folder = async (name: string) => (await (await NEW_FOLDER(send({ name: `${tag} ${name}` }))).json()) as MediaFolderDto

    it("have one name each, and keep their files when deleted", async () => {
      const a = await folder("Holidays")
      const b = await folder("Brand")
      expect((await NEW_FOLDER(send({ name: `${tag} Holidays` }))).status).toBe(409)
      expect((await RENAME_FOLDER(send({ name: `${tag} Holidays` }), at(b.id))).status).toBe(409)
      expect((await RENAME_FOLDER(send({ name: `${tag} Logos` }), at(b.id))).status).toBe(200)
      expect((await NEW_FOLDER(send({ name: "  " }))).status).toBe(400)

      const file = await add("inside", { bytes: 70 }, a.id)
      expect(file.folder_id).toBe(a.id)
      expect(await names(`&folder=${a.id}`)).toEqual(["inside"])
      expect(await folders()).toMatchObject([{ name: `${tag} Holidays`, file_count: 1, size_bytes: 70 }, { name: `${tag} Logos`, file_count: 0 }])

      expect((await PATCH(send({ folderId: 999_999_999 }, "PATCH"), at(file.id))).status).toBe(404)
      expect((await row(file.id))!.folder_id).toBe(a.id)
      expect(await (await PATCH(send({ folderId: null }, "PATCH"), at(file.id))).json()).toMatchObject({ folder_id: null })
      await PATCH(send({ folderId: a.id }, "PATCH"), at(file.id))

      expect((await DELETE_FOLDER(plain(), at(a.id))).status).toBe(200)
      expect((await DELETE_FOLDER(plain(), at(a.id))).status).toBe(404)
      expect(await row(file.id)).toMatchObject({ folder_id: null, archived_at: null })
    })
  })

  describe("messages", () => {
    it("get one public copy of a file, however often it is chosen", async () => {
      const file = await add()
      expect((await pick(file.id, {})).status).toBe(400)
      expect(put).not.toHaveBeenCalled()

      const first = (await (await pick(file.id)).json()) as PickedPicture
      expect(first).toEqual({ url: expect.stringMatching(/\/ops-pictures\/.*\.jpg$/), alt: "A flag at dawn", name: `${tag} file` })
      expect(vi.mocked(fetch).mock.lastCall![0]).toMatch(/width=1200&height=600&crop=fill/)
      expect(put).toHaveBeenCalledWith(expect.any(String), expect.anything(), { access: "public", contentType: "image/jpeg" })
      // The words are asked once: they belong to the file from then on.
      expect(await (await pick(file.id, {})).json()).toEqual(first)
      expect(await (await pick(file.id, { alt: "Something else" })).json()).toEqual(first)
      expect(put).toHaveBeenCalledTimes(1)
      expect(await pictureForMessage(first.url)).toEqual({ image_url: first.url, image_alt: "A flag at dawn" })
    })

    it("end with one copy when two people choose at once", async () => {
      const file = await add()
      const answers = await Promise.all([pick(file.id), pick(file.id), pick(file.id)])
      const urls = new Set(await Promise.all(answers.map(async (a) => ((await a.json()) as PickedPicture).url)))
      expect(urls.size).toBe(1)
      expect(put.mock.calls.length - del.mock.calls.length).toBe(1)
      expect(del.mock.calls.flat()).not.toContain([...urls][0])
      expect((await row(file.id))!.url).toBe([...urls][0])
    })

    it("refuse videos and GIFs, and leave nothing behind when storage or the database fails", async () => {
      for (const over of [{ format: "mp4" }, { format: "gif" }]) {
        const answer = await pick((await add("moving", over)).id)
        expect(answer.status).toBe(400)
        expect(((await answer.json()) as { error: string }).error).toMatch(/can't go in messages/)
      }
      const file = await add()
      vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 500 }))
      expect((await pick(file.id)).status).toBe(502)
      vi.mocked(fetch).mockResolvedValueOnce(new Response("not a picture"))
      expect((await pick(file.id)).status).toBe(502)
      expect(put).not.toHaveBeenCalled()
      const spy = vi.spyOn(prisma.opsMediaAsset, "updateMany").mockRejectedValueOnce(new Error("no database"))
      expect((await pick(file.id)).status).toBe(502)
      spy.mockRestore()
      expect(del).toHaveBeenCalledTimes(1)
      expect(await row(file.id)).toMatchObject({ url: null, alt: null })
    })

    it("keep a public copy that may be saved, when only the answer got lost", async () => {
      const update = prisma.opsMediaAsset.updateMany.bind(prisma.opsMediaAsset)
      const lost = async (args: Parameters<typeof update>[0]) => {
        await update(args)
        throw new Error("connection lost")
      }
      const file = await add("saved")
      let spy = vi.spyOn(prisma.opsMediaAsset, "updateMany").mockImplementationOnce(lost as never)
      expect((await pick(file.id)).status).toBe(502)
      spy.mockRestore()
      const { url } = (await row(file.id))!
      expect(url).toBe(`${STORE}/${put.mock.lastCall![0]}`)
      expect(del).not.toHaveBeenCalled()
      expect(await (await pick(file.id)).json()).toMatchObject({ url, alt: "A flag at dawn" })
      expect(put).toHaveBeenCalledTimes(1)

      // Nobody can say if it was saved, so it stays.
      const other = await add("unknown")
      spy = vi.spyOn(prisma.opsMediaAsset, "updateMany").mockImplementationOnce(lost as never)
      const read = vi.spyOn(prisma.opsMediaAsset, "findUnique").mockRejectedValueOnce(new Error("no database"))
      expect((await pick(other.id)).status).toBe(502)
      spy.mockRestore()
      read.mockRestore()
      expect(del).not.toHaveBeenCalled()
    })

    it("still take a picture from before, without a second copy", async () => {
      const old = await oldPicture()
      expect((await list()).items[0]).toMatchObject({ message_only: true, public_url: old.url, alt: "The Kenyan flag" })
      expect(await (await pick(old.id, {})).json()).toEqual({ url: old.url, alt: "The Kenyan flag", name: old.name })
      expect(put).not.toHaveBeenCalled()
      await greeting("old", old.url)
      const picked = (await pictureForMessage(old.url))!
      await prisma.announcementBroadcast.create({ data: { title: `${tag} sent`, body: "Hi", sent_by_clerk_id: "ops_1", sent_by_email: "ops@admobihq.com", audience: "apps", target_apps: ["customer-web"], channels: ["in_app"], status: "sent", ...picked } })
      expect((await list()).items[0]!.used_in).toEqual([{ kind: "greeting", label: "Day old" }, { kind: "announcement", label: `${tag} sent` }])

      expect((await DELETE(plain(), at(old.id))).status).toBe(200)
      expect(destroyed()).toEqual([])
      const feed = (await (await PUBLIC_FEED(new Request("http://localhost/v1/public/announcements?app=customer-web"))).json()) as { items: { title: string }[] }
      expect(feed.items.find((item) => item.title === `${tag} sent`)).toMatchObject({ image_url: old.url, image_alt: "The Kenyan flag" })
    })

    it("give a new description to the coming greetings, not to sent ones", async () => {
      const file = await add()
      const { url } = (await (await pick(file.id)).json()) as PickedPicture
      const coming = await greeting("coming", url)
      const sent = await greeting("sent", url, { status: "sent", date: dayDate(addDays(nairobiDay(new Date()), -30)) })
      expect(await (await PATCH(send({ name: `${tag} new`, alt: "Dusk" }, "PATCH"), at(file.id))).json()).toMatchObject({ name: `${tag} new`, alt: "Dusk", used_in: [{ kind: "greeting", label: "Day coming" }] })
      expect((await prisma.holidayGreeting.findUniqueOrThrow({ where: { id: coming.id } })).image_alt).toBe("Dusk")
      expect((await prisma.holidayGreeting.findUniqueOrThrow({ where: { id: sent.id } })).image_alt).toBe("Before")
      expect((await PATCH(send({ alt: "" }, "PATCH"), at(file.id))).status).toBe(400)
      expect((await PATCH(send({ name: "x" }, "PATCH"), at(999_999_999))).status).toBe(404)
      expect((await PATCH(send({ name: "x" }, "PATCH"), at("abc"))).status).toBe(400)
    })

    it("accept only our own pictures", async () => {
      expect(await pictureForMessage(null)).toEqual({ image_url: null, image_alt: null })
      const old = (await (await OLD_UPLOAD(form(PNG))).json()) as { url: string }
      expect(old.url).toMatch(/\/announcements\/.*\.png$/)
      expect(await pictureForMessage(old.url)).toEqual({ image_url: old.url, image_alt: null })
      for (const other of [
        "https://example.com/announcements/x.png",
        "https://otherstore.public.blob.vercel-storage.com/announcements/x.png",
        "https://res.cloudinary.com/admobi/image/upload/org_12/creative.png",
        `${STORE}/orgs/12/logo.png`,
        `${STORE}/announcements/../orgs/12/logo.png`,
        `${STORE}/announcements/..%2Forgs%2F12%2Flogo.png`,
        `${STORE}/announcements/orgs/12/logo.png`,
        `${STORE}/announcements/`,
        `${STORE}/ops-pictures/never-saved.png`,
        `${STORE.replace("https", "http")}/announcements/x.png`,
        `https://teststore1.public.blob.vercel-storage.com@example.com/announcements/x.png`,
        "not an address",
      ]) expect(await pictureForMessage(other), other).toBeNull()
      vi.stubEnv("BLOB_READ_WRITE_TOKEN", "")
      expect(await pictureForMessage(old.url)).toBeNull()
    })

    it("from older phones are still checked by their own bytes", async () => {
      const huge = new Uint8Array(OPS_PICTURE_MAX_BYTES + 1)
      huge.set(PNG)
      for (const bad of [new Uint8Array(ascii("<html><script>alert(1)</script></html>".repeat(3))), huge]) expect((await OLD_UPLOAD(form(bad))).status).toBe(400)
      expect(put).not.toHaveBeenCalled()
    })
  })

  describe("deleting", () => {
    it("removes the file and its row when no message has it", async () => {
      const file = await add()
      const { cloudinary_public_id } = (await row(file.id))!
      await STAR(plain(), at(file.id))
      expect((await DELETE(plain(), at(file.id))).status).toBe(200)
      expect(await row(file.id)).toBeNull()
      expect(destroyed()).toEqual([cloudinary_public_id])
      for (const answer of [await DELETE(plain(), at(file.id)), await FILE(plain(), at(file.id)), await pick(file.id)]) expect(answer.status).toBe(404)
    })

    it("lets a coming greeting go out with its picture", async () => {
      const file = await add()
      const { cloudinary_public_id } = (await row(file.id))!
      const { url } = (await (await pick(file.id)).json()) as PickedPicture
      const planned = await greeting("coming", url)
      expect((await list()).items[0]!.used_in).toEqual([{ kind: "greeting", label: "Day coming" }])
      expect((await DELETE(plain(), at(file.id))).status).toBe(200)

      expect((await list()).total).toBe(0)
      expect(destroyed()).toEqual([cloudinary_public_id])
      expect(del).not.toHaveBeenCalled()
      expect(await row(file.id)).toMatchObject({ url, alt: "A flag at dawn", archived_by_email: `${tag}_both@admobihq.com`, cloudinary_public_id: null })
      const { image_url, image_alt } = await prisma.holidayGreeting.findUniqueOrThrow({ where: { id: planned.id } })
      expect({ image_url, image_alt }).toEqual({ image_url: url, image_alt: "Before" })
      // What sending, repeating and saving a greeting ask.
      expect(await pictureForMessage(image_url)).toEqual({ image_url: url, image_alt: "A flag at dawn" })
      expect((await DELETE(plain(), at(file.id))).status).toBe(404)
    })
  })

  const booking = async (over: object = {}) => {
    const org = await prisma.advertiserOrg.create({ data: { name: `${tag} customer ${Math.random()}` } })
    return prisma.campaign.create({ data: { org_id: org.id, clerk_user_id: "", name: `${tag} booking`, format: "taxi_top", slot_seconds: 10, booked_by_ops_id: "ops_1", ...over } })
  }

  describe("bookings", () => {
    const copy = (campaignId: number, opsMediaId: number) => BOOKING_ARTWORK(send({ opsMediaId }), at(campaignId))
    const copies = () => prisma.mediaAsset.findMany({ where: { name: { startsWith: tag } }, include: { attachments: true } })

    it("get the customer's own copy, which outlives ours", async () => {
      const file = await add("ad")
      const ours = (await row(file.id))!.cloudinary_public_id!
      const campaign = await booking()
      const answer = await copy(campaign.id, file.id)
      expect(answer.status).toBe(201)

      const [theirs] = await copies()
      expect(theirs).toMatchObject({ org_id: campaign.org_id, name: `${tag} ad`, uploaded_by_label: `${tag}_both@admobihq.com`, created_by_clerk_user_id: null, attachments: [{ campaign_id: campaign.id, slot: "all" }] })
      expect(theirs!.cloudinary_public_id).toMatch(new RegExp(`^media/${campaign.org_id}/`))
      expect(cloud.upload).toHaveBeenCalledWith(expect.stringContaining(ours), expect.objectContaining({ public_id: theirs!.cloudinary_public_id, type: "authenticated" }))
      expect(toMediaAssetDto((await getOwnedMediaAsset(campaign.org_id!, theirs!.id))!).source).toBe("upload")
      expect((await list()).items[0]!.used_in).toEqual([{ kind: "booking", label: `Booking #${campaign.id}` }])
      expect(await names("&usage=used")).toEqual(["ad"])

      expect((await DELETE(plain(), at(file.id))).status).toBe(200)
      expect(destroyed()).toEqual([ours])
      expect(await copies()).toHaveLength(1)
    })

    it("leave no row and no file when the file or the campaign isn't right", async () => {
      const good = await add("good")
      const square = await add("square", { width: 500, height: 500 })
      const long = await add("long", { format: "mp4", duration: 40 })
      const old = await oldPicture()
      const open = await booking()
      const inReview = await booking({ status: "submitted" })
      const full = await booking()
      const filler = await prisma.mediaAsset.create({ data: { org_id: full.org_id, name: `${tag} filler`, cloudinary_public_id: `${tag}-filler`, content_type: "image/png", size_bytes: 1 } })
      for (let i = 0; i < 10; i++) await prisma.campaignCreative.create({ data: { campaign_id: full.id, media_asset_id: filler.id, slot: `s${i}` } })

      for (const [campaign, file, status] of [[open, square, 400], [open, long, 400], [open, old, 400], [full, good, 400], [inReview, good, 409], [open, { id: 999_999_999 }, 404]] as const) {
        expect((await copy(campaign.id, file.id)).status).toBe(status)
      }
      expect(cloud.upload).not.toHaveBeenCalled()
      expect((await copies()).map((c) => c.id)).toEqual([filler.id])
    })

    /** Artwork already on a campaign. */
    const fill = async (campaign: { id: number; org_id: number | null }, count: number) => {
      const filler = await prisma.mediaAsset.create({ data: { org_id: campaign.org_id, name: `${tag} filler`, cloudinary_public_id: `${tag}-${campaign.id}`, content_type: "image/png", size_bytes: 1 } })
      for (let i = 0; i < count; i++) await prisma.campaignCreative.create({ data: { campaign_id: campaign.id, media_asset_id: filler.id, slot: `s${i}` } })
    }
    const onIt = (id: number) => prisma.campaignCreative.findMany({ where: { campaign_id: id, slot: "all" }, include: { media_asset: true } })
    /** Holds every copy until this many are under way, so that all of them have passed the first checks. */
    const together = (count: number) => {
      let waiting = 0
      let go = () => {}
      const all = new Promise<void>((resolve) => (go = resolve))
      cloud.upload.mockImplementation(async () => {
        if (++waiting === count) go()
        await all
        return stored()
      })
    }

    it("give the last free place to one of two people", async () => {
      const files = [await add("one"), await add("two")]
      const campaign = await booking()
      await fill(campaign, MAX_CREATIVES_PER_CAMPAIGN - 1)
      together(2)
      const answers = await Promise.all(files.map((file) => copy(campaign.id, file.id)))
      expect(answers.map((a) => a.status).sort()).toEqual([201, 400])
      expect(await prisma.campaignCreative.count({ where: { campaign_id: campaign.id } })).toBe(MAX_CREATIVES_PER_CAMPAIGN)
      const [kept] = await onIt(campaign.id)
      expect(destroyed()).toHaveLength(1)
      expect(destroyed()).not.toContain(kept!.media_asset.cloudinary_public_id)
      expect(await copies()).toHaveLength(2)
    })

    it("take a file once, and again after it was removed", async () => {
      const file = await add("ad")
      const campaign = await booking()
      await fill(campaign, MAX_CREATIVES_PER_CAMPAIGN - 2)
      together(2)
      expect((await Promise.all([copy(campaign.id, file.id), copy(campaign.id, file.id)])).map((a) => a.status).sort()).toEqual([201, 409])
      expect(destroyed()).toHaveLength(1)
      const [first] = await onIt(campaign.id)
      expect(destroyed()).not.toContain(first!.media_asset.cloudinary_public_id)

      // On another booking, and after it was taken off, it is simply a new copy.
      cloud.upload.mockResolvedValue(stored())
      expect((await copy((await booking()).id, file.id)).status).toBe(201)
      await prisma.campaignCreative.delete({ where: { id: first!.id } })
      expect((await copy(campaign.id, file.id)).status).toBe(201)
      expect(await onIt(campaign.id)).toHaveLength(1)
    })

    it("keep a copy that was saved when only the answer got lost, and don't add it again", async () => {
      const file = await add("ad")
      const campaign = await booking()
      await fill(campaign, MAX_CREATIVES_PER_CAMPAIGN - 1)
      const run = prisma.$transaction.bind(prisma) as (...args: unknown[]) => Promise<unknown>
      const spy = vi.spyOn(prisma, "$transaction").mockImplementationOnce((async (...args: unknown[]) => {
        await run(...args)
        throw new Error("connection lost")
      }) as never)
      await expect(copy(campaign.id, file.id)).rejects.toThrow("connection lost")
      spy.mockRestore()
      expect(destroyed()).toEqual([])
      expect(await onIt(campaign.id)).toHaveLength(1)

      // The booking is full now, and the answer is still that it's there.
      cloud.upload.mockClear()
      const again = await copy(campaign.id, file.id)
      expect(again.status).toBe(409)
      expect(((await again.json()) as { error: string }).error).toBe("That file is already on this campaign")
      expect(cloud.upload).not.toHaveBeenCalled()
      expect(destroyed()).toEqual([])
    })

    it("leave no row and no file when a step fails", async () => {
      const file = await add("ad")
      const campaign = await booking()
      cloud.upload.mockRejectedValueOnce(new Error("storage is down"))
      expect((await copy(campaign.id, file.id)).status).toBe(502)
      expect(destroyed()).toEqual([expect.stringMatching(new RegExp(`^media/${campaign.org_id}/`))])

      // Sent to review while the copy was being made.
      cloud.upload.mockImplementationOnce(async () => {
        await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "submitted" } })
        return stored()
      })
      expect((await copy(campaign.id, file.id)).status).toBe(409)
      expect(destroyed()).toHaveLength(2)

      await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "draft" } })
      const spy = vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("no database"))
      await expect(copy(campaign.id, file.id)).rejects.toThrow("no database")
      spy.mockRestore()
      expect(destroyed()).toHaveLength(3)
      expect(await copies()).toEqual([])
      expect(destroyed().every((id) => id.startsWith("media/"))).toBe(true)
    })
  })
})
