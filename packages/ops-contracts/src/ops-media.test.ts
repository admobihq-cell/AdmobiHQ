import { expect, it, vi } from "vitest"

import { PICTURE_SAVE_LIMIT_MS, pictureSaveProblem, withinPictureLimit, bookingArtworkCheck, deleteMediaNote, messagePictureProblem, opsMediaUpdateSchema, type OpsMediaUse } from "./ops-media"

it("takes a new name, description or folder, and nothing else", () => {
  expect(opsMediaUpdateSchema.parse({ name: " Flag ", alt: "The Kenyan flag", folderId: null })).toEqual({ name: "Flag", alt: "The Kenyan flag", folderId: null })
  for (const bad of [{}, { name: " " }, { alt: "" }, { alt: "a".repeat(201) }, { folderId: 0 }, { url: "https://example.com/x.png" }]) {
    expect(opsMediaUpdateSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
  }
})

it("says what happens to the greetings, messages and bookings that use a file", () => {
  const note = (...used_in: OpsMediaUse[]) => deleteMediaNote({ used_in })
  expect(note()).toBe("It will be gone for everyone on the team, and this can't be undone.")
  expect(note({ kind: "greeting", label: "Jamhuri Day" })).toMatch(/Jamhuri Day uses it and will keep the picture\. .* that greeting\./)
  const many = note({ kind: "greeting", label: "Diwali" }, { kind: "greeting", label: "Christmas Day" }, { kind: "announcement", label: "Hi" }, { kind: "booking", label: "Booking #4" })
  expect(many).toMatch(/Diwali and Christmas Day use it/)
  expect(many).toMatch(/already sent keep/)
  expect(many).toMatch(/own copy/)
})

it("keeps videos and GIFs out of messages, and message pictures out of bookings", () => {
  expect(messagePictureProblem({ resource_type: "image", content_type: "image/png" })).toBeNull()
  expect(messagePictureProblem({ resource_type: "image", content_type: "image/gif" })).toMatch(/GIF/)
  expect(messagePictureProblem({ resource_type: "video", content_type: "video/mp4" })).toMatch(/Videos/)
  const check = (over: object, campaign: object = {}) =>
    bookingArtworkCheck({ format: "taxi_top", slot_seconds: 10, ...campaign }, { message_only: false, width: 960, height: 320, duration_seconds: null, ...over })
  expect(check({}).level).toBe("ok")
  expect(check({ width: 480, height: 160 }).level).toBe("warn")
  expect(check({ width: 500, height: 500 }).level).toBe("fail")
  expect(check({ message_only: true }).level).toBe("fail")
  // A few frames over is fine, and bikes are paid for by the day.
  expect(check({ duration_seconds: "10.4" }).level).toBe("ok")
  expect(check({ duration_seconds: "12" })).toEqual({ level: "fail", message: "This video is 12 seconds long, and this campaign's ad length is 10. Use a shorter video or a longer ad length." })
  expect(check({ duration_seconds: "12", width: null, height: null }).level).toBe("fail")
  expect(check({ duration_seconds: "40", width: 320, height: 320 }, { format: "both" }).level).toBe("ok")
  expect(check({ duration_seconds: "40", width: 320, height: 320 }, { format: "delivery_bike" }).level).toBe("ok")
})

it("gives up on a save after a minute, and ignores an answer that comes later", async () => {
  vi.useFakeTimers()
  try {
    let answer: (value: string) => void = () => {}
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

it("doesn't say a picture wasn't saved when no answer came back, or the server broke", () => {
  for (const error of [new TypeError("Failed to fetch"), ...[408, 500, 502].map((status) => Object.assign(new Error("no"), { status }))]) {
    const said = pictureSaveProblem(error, "no")
    expect(said).toContain("look in the library")
    expect(said).not.toContain("wasn't saved")
  }
})

it("passes an answer or a refusal through, and leaves no timer", async () => {
  vi.useFakeTimers()
  try {
    await expect(withinPictureLimit(Promise.resolve(1))).resolves.toBe(1)
    await expect(withinPictureLimit(Promise.reject(new Error("Too big")))).rejects.toThrow("Too big")
    expect(vi.getTimerCount()).toBe(0)
    expect(pictureSaveProblem(Object.assign(new Error("Too big"), { status: 413 }), "Too big")).toBe("The picture wasn't saved. Too big")
  } finally {
    vi.useRealTimers()
  }
})
