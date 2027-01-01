import { beforeEach, describe, expect, it, vi } from "vitest"

const findMany = vi.hoisted(() => vi.fn())
vi.mock("@/lib/prisma", () => ({ prisma: { holidayGreeting: { findMany } } }))

import { withGreetingPicture } from "./inbox-picture"

const BODY = "We wish you a good day."
const date = new Date("2090-12-12T00:00:00Z")
/** The picture of the row people got, when `sent` are the greetings of that day. Each greeting's picture is its key. */
const pictureOf = async (row: { title: string; body?: string }, sent: Record<string, { title: string; body?: string }>) => {
  findMany.mockResolvedValue(Object.entries(sent).map(([key, text]) => ({ date, broadcast: { body: BODY, ...text, image_url: key, image_alt: `The ${key}` } })))
  const [found] = await withGreetingPicture("customer", [{ type: "holiday_greeting", body: BODY, ...row, created_at: new Date("2090-12-12T05:01:00Z") }])
  return found!.image_url
}

describe("withGreetingPicture, with two greetings on one day", () => {
  beforeEach(() => vi.clearAllMocks())

  it("tells overlapping titles apart", async () => {
    const sent = { short: { title: "Happy Jamhuri Day" }, long: { title: "Happy Jamhuri Day from Nairobi" } }
    expect(await pictureOf({ title: "Happy Jamhuri Day from Nairobi" }, sent)).toBe("long")
    expect(await pictureOf({ title: "Happy Jamhuri Day" }, sent)).toBe("short")
    const open = { named: { title: "Happy {{first_name}}" }, exact: { title: "Happy Jamhuri Day" } }
    expect(await pictureOf({ title: "Happy Jamhuri Day" }, open)).toBe("exact")
    expect(await pictureOf({ title: "Happy Amina" }, open)).toBe("named")
  })

  it("knows a title whose name was empty, as it was tidied", async () => {
    const sent = { eid: { title: "{{first_name}}, happy Eid", body: "Hi {{ first_name }} , from all of us at {{org_name}}." }, other: { title: "Happy Mashujaa Day" } }
    expect(await pictureOf({ title: "happy Eid", body: "Hi, from all of us at." }, sent)).toBe("eid")
    expect(await pictureOf({ title: "Amina (A+), happy Eid", body: "Hi Amina (A+), from all of us at Acme." }, sent)).toBe("eid")
  })

  it("tells the same title apart by its message", async () => {
    const sent = { a: { title: "Happy holidays", body: "One" }, b: { title: "Happy holidays", body: "Two" } }
    expect(await pictureOf({ title: "Happy holidays", body: "Two" }, sent)).toBe("b")
  })

  it("shows none rather than a guess", async () => {
    const same = { title: "Happy holidays" }
    expect(await pictureOf(same, { a: same, b: same })).toBeNull()
    expect(await pictureOf({ title: "Something else" }, { a: same, b: { title: "Happy Eid" } })).toBeNull()
  })

  it("needs no comparing when only one went", async () => {
    expect(await pictureOf({ title: "Something else" }, { only: { title: "Happy Eid" } })).toBe("only")
  })
})
