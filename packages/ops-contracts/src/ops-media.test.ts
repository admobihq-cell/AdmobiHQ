import { expect, it, vi } from "vitest"

import { PICTURE_SAVE_LIMIT_MS, opsPictureCreateSchema, opsPictureUpdateSchema, pictureNameFromFile, pictureSaveProblem, removePictureNote, withinPictureLimit } from "./ops-media"

it("asks for a name and a description", () => {
  expect(opsPictureCreateSchema.safeParse({ name: " Flag ", alt: "The Kenyan flag" }).data).toEqual({ name: "Flag", alt: "The Kenyan flag" })
  for (const bad of [{ name: "Flag" }, { name: "Flag", alt: "  " }, { name: "", alt: "The flag" }, { name: "x".repeat(81), alt: "a" }, { name: "x", alt: "a".repeat(201) }]) {
    expect(opsPictureCreateSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
  }
  expect(opsPictureUpdateSchema.safeParse({}).success).toBe(false)
  expect(opsPictureUpdateSchema.safeParse({ url: "https://example.com/x.png" }).success).toBe(false)
})

it("names the coming greetings that use a picture before it is removed", () => {
  expect(removePictureNote({ used_by: [] })).toBe("Nobody can choose it any more. Messages already sent keep showing it.")
  expect(removePictureNote({ used_by: ["Jamhuri Day"] })).toMatch(/^Jamhuri Day uses it and will keep it\. .* that greeting\./)
  expect(removePictureNote({ used_by: ["Diwali", "Jamhuri Day", "Christmas Day"] })).toMatch(/^Diwali, Jamhuri Day and Christmas Day use it/)
})

it("starts the name from the file's", () => {
  expect(pictureNameFromFile("jamhuri_day-2.final.png")).toBe("jamhuri day 2.final")
})

it("gives up on a save after a minute, and ignores an answer that comes later", async () => {
  vi.useFakeTimers()
  try {
    let answer = (_: string) => {}
    const picked = vi.fn()
    const failed = vi.fn()
    const save = withinPictureLimit(new Promise<string>((resolve) => (answer = resolve))).then(picked, failed)
    await vi.advanceTimersByTimeAsync(PICTURE_SAVE_LIMIT_MS - 1)
    expect(failed).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    answer("late")
    await save
    expect(picked).not.toHaveBeenCalled()
    // It may have arrived after all, so it doesn't say that it wasn't saved.
    const said = pictureSaveProblem(failed.mock.calls[0]![0], "x")
    expect(said).toContain("look in the library")
    expect(said).not.toContain("wasn't saved")
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

it("passes an answer or a refusal through, and leaves no timer", async () => {
  vi.useFakeTimers()
  try {
    await expect(withinPictureLimit(Promise.resolve(1))).resolves.toBe(1)
    await expect(withinPictureLimit(Promise.reject(new Error("Too big")))).rejects.toThrow("Too big")
    expect(vi.getTimerCount()).toBe(0)
    expect(pictureSaveProblem(new Error("Too big"), "Too big")).toBe("The picture wasn't saved. Too big")
  } finally {
    vi.useRealTimers()
  }
})
