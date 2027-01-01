import { expect, it } from "vitest"

import { opsPictureCreateSchema, opsPictureUpdateSchema, pictureNameFromFile, removePictureNote } from "./ops-media"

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
