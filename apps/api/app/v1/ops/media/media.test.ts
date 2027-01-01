import { deflateSync } from "node:zlib"

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AUDIT_ENTITY_TYPES, nairobiDay, OPS_PICTURE_MAX_BYTES, type OpsPictureDto } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

const access = vi.hoisted(() => vi.fn())
const audit = vi.hoisted(() => vi.fn())
const put = vi.hoisted(() => vi.fn())
const del = vi.hoisted(() => vi.fn())
vi.mock("@/lib/api-utils", async () => ({ ...(await vi.importActual<object>("@/lib/api-utils")), requireOpsPermissionAccess: access }))
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: audit }))
// Nothing is ever uploaded for real.
vi.mock("@vercel/blob", () => ({ put, del }))

import { POST as OLD_UPLOAD } from "@/app/v1/notifications/broadcast-image/route"
import { GET as PUBLIC_FEED } from "@/app/v1/public/announcements/route"
import { pictureForMessage } from "@/lib/ops-media/pictures"
import { readPicture } from "@/lib/ops-media/read-picture"
import { prisma } from "@/lib/prisma"
import { addDays, dayDate } from "@/lib/reports/period"

import { DELETE, PATCH } from "./[id]/route"
import { GET, POST } from "./route"

const tag = `pic${Date.now()}`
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

describe.skipIf(!testDatabaseUrl())("the ops picture library", { timeout: 60_000 }, () => {
  const form = (bytes: Uint8Array<ArrayBuffer>, fields: Record<string, string> = { name: `${tag} flag`, alt: "The Kenyan flag" }, type = "image/png", fileName = "flag.png") => {
    const data = new FormData()
    data.set("file", new File([bytes], fileName, { type }))
    for (const [key, value] of Object.entries(fields)) data.set(key, value)
    return new Request("http://localhost/v1/ops/media", { method: "POST", body: data })
  }
  const at = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) })
  const patch = (body: unknown) => new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) })
  const list = async (query = `?search=${tag}`) => (await (await GET(new Request(`http://localhost/v1/ops/media${query}`))).json()) as { items: OpsPictureDto[]; total: number }
  const add = async (fields?: Record<string, string>) => (await (await POST(form(PNG, fields))).json()) as OpsPictureDto

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_TestStore1_secret")
    access.mockResolvedValue({ access: { userId: "ops_1", email: "ops@admobihq.com" } })
    put.mockImplementation(async (path: string) => ({ url: `${STORE}/${path}` }))
    del.mockResolvedValue(undefined)
  })
  afterEach(async () => {
    await prisma.holidayGreeting.deleteMany({ where: { holiday_key: { startsWith: `custom_${tag}` } } })
    await prisma.opsMediaAsset.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.announcementBroadcast.deleteMany({ where: { title: tag } })
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await prisma.$disconnect()
  })

  it("asks for the announcements permission on every route, and stores nothing without it", async () => {
    const picture = await add()
    vi.clearAllMocks()
    access.mockResolvedValue({ error: new Response(null, { status: 403 }) })
    const answers = [await GET(new Request("http://localhost/v1/ops/media")), await POST(form(PNG)), await PATCH(patch({ name: "No" }), at(picture.id)), await DELETE(patch({}), at(picture.id)), await OLD_UPLOAD(form(PNG))]
    expect(answers.map((a) => a.status)).toEqual([403, 403, 403, 403, 403])
    expect(access.mock.calls).toEqual(Array(5).fill(["announcements"]))
    expect(put).not.toHaveBeenCalled()
    expect(await prisma.opsMediaAsset.findUnique({ where: { id: picture.id } })).toMatchObject({ name: picture.name, archived_at: null })
  })

  it("saves a picture by what its bytes say, whatever the name and type claim", async () => {
    const answer = await POST(form(JPEG, undefined, "image/png", "flag.exe"))
    expect(answer.status).toBe(201)
    expect(await answer.json()).toMatchObject({ name: `${tag} flag`, alt: "The Kenyan flag", width: 1200, height: 600, size_bytes: JPEG.length, created_by_email: "ops@admobihq.com", used_by: [] })
    expect(put).toHaveBeenCalledWith(expect.stringMatching(/^ops-pictures\/.*\.jpg$/), expect.anything(), { access: "public", contentType: "image/jpeg" })
    expect(audit.mock.calls[0]![1]).toMatchObject({ action: "create", entity_type: "ops_media_asset" })
    expect(AUDIT_ENTITY_TYPES).toContain("ops_media_asset")
  })

  it("refuses a file that isn't really a picture, one that is too big and one without a description", async () => {
    const fake = new Uint8Array(ascii("<html><script>alert(1)</script></html>".repeat(3)))
    const huge = new Uint8Array(OPS_PICTURE_MAX_BYTES + 1)
    huge.set(PNG)
    expect((await POST(form(fake))).status).toBe(400)
    expect((await OLD_UPLOAD(form(fake))).status).toBe(400)
    expect((await POST(form(huge))).status).toBe(400)
    expect((await POST(form(PNG, { name: tag }))).status).toBe(400)
    expect((await POST(form(PNG, { name: tag, alt: "  " }))).status).toBe(400)
    expect(put).not.toHaveBeenCalled()
  })

  it("leaves no file behind when the entry can't be saved, and says so when the upload fails", async () => {
    const spy = vi.spyOn(prisma.opsMediaAsset, "create").mockRejectedValueOnce(new Error("no database"))
    expect((await POST(form(PNG))).status).toBe(500)
    expect(del).toHaveBeenCalledWith(expect.stringContaining("/ops-pictures/"))
    spy.mockRestore()
    put.mockRejectedValueOnce(new Error("store is down"))
    expect((await POST(form(PNG))).status).toBe(500)
    expect((await list()).total).toBe(0)
  })

  it("finds by name or description, newest first, in pages", async () => {
    await add({ name: `${tag} one`, alt: "Matatus at dusk" })
    await add({ name: `${tag} two`, alt: `Lanterns ${tag}` })
    expect((await list()).items.map((p) => p.name)).toEqual([`${tag} two`, `${tag} one`])
    expect((await list("?search=matatus%20AT")).items.map((p) => p.name)).toContain(`${tag} one`)
    expect(await list(`?search=${tag}&pageSize=1&page=2`)).toMatchObject({ total: 2, items: [{ name: `${tag} one` }] })
  })

  it("renames one, and gives a new description to the coming greetings that use it", async () => {
    const picture = await add()
    const greeting = await prisma.holidayGreeting.create({
      data: { holiday_key: `custom_${tag}`, year: 2089, name: "Our day", date: dayDate(addDays(nairobiDay(new Date()), 30)), channels: ["in_app"], audiences: ["customer"], title: "Hi", body: "Hi", image_url: picture.url, image_alt: picture.alt },
    })
    expect(await (await PATCH(patch({ name: `${tag} new`, alt: "A flag at dawn" }), at(picture.id))).json()).toMatchObject({ name: `${tag} new`, alt: "A flag at dawn", used_by: ["Our day"] })
    expect((await prisma.holidayGreeting.findUniqueOrThrow({ where: { id: greeting.id } })).image_alt).toBe("A flag at dawn")
    expect((await PATCH(patch({ alt: "" }), at(picture.id))).status).toBe(400)
    expect((await PATCH(patch({ name: "x" }), at(999_999_999))).status).toBe(404)
    expect((await PATCH(patch({ name: "x" }), at("abc"))).status).toBe(400)
  })

  it("names the coming greetings that use one, and removing only hides it", async () => {
    const picture = await add()
    const today = nairobiDay(new Date())
    const greeting = { year: 2089, channels: ["in_app"], audiences: ["customer"], title: "Hi", body: "Hi", image_url: picture.url }
    await prisma.holidayGreeting.createMany({
      data: [
        { ...greeting, holiday_key: `custom_${tag}a`, name: "Coming", date: dayDate(addDays(today, 30)) },
        { ...greeting, holiday_key: `custom_${tag}b`, name: "Sent", date: dayDate(addDays(today, -30)), status: "sent" },
        { ...greeting, holiday_key: `custom_${tag}c`, name: "Other picture", date: dayDate(addDays(today, 30)), image_url: null },
      ],
    })
    const picked = (await pictureForMessage(picture.url))!
    await prisma.announcementBroadcast.create({ data: { title: tag, body: "Hi", sent_by_clerk_id: "ops_1", sent_by_email: "ops@admobihq.com", audience: "apps", target_apps: ["customer-web"], channels: ["in_app"], status: "sent", ...picked } })
    expect((await list()).items[0]!.used_by).toEqual(["Coming"])
    expect((await DELETE(patch({}), at(picture.id))).status).toBe(200)
    expect((await list()).total).toBe(0)
    expect(del).not.toHaveBeenCalled()
    expect(await prisma.opsMediaAsset.findUnique({ where: { id: picture.id } })).toMatchObject({ archived_by_email: "ops@admobihq.com" })
    expect((await DELETE(patch({}), at(picture.id))).status).toBe(404)
    expect((await PATCH(patch({ name: "x" }), at(picture.id))).status).toBe(404)
    const feed = (await (await PUBLIC_FEED(new Request("http://localhost/v1/public/announcements?app=customer-web"))).json()) as { items: { title: string }[] }
    expect(feed.items.find((item) => item.title === tag)).toMatchObject({ image_url: picture.url, image_alt: "The Kenyan flag" })
    // A greeting that has it, and a message sent again, keep theirs.
    expect(await pictureForMessage(picture.url)).toEqual({ image_url: picture.url, image_alt: "The Kenyan flag" })
  })

  it("lets a message carry only our own pictures", async () => {
    const picture = await add()
    expect(await pictureForMessage(null)).toEqual({ image_url: null, image_alt: null })
    expect(await pictureForMessage(picture.url)).toEqual({ image_url: picture.url, image_alt: "The Kenyan flag" })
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
})
