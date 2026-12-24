import { describe, expect, it } from "vitest"

import {
  findUnknownPlaceholders,
  intentForBlockers,
  orgBroadcastCreateSchema,
  outreachHref,
  parseOutreachParams,
  templateForIntent,
  templateKeyFromName,
  type AnnouncementTemplateDto,
} from "./outreach"
import { broadcastCreateSchema } from "./schemas"

const valid = {
  org_ids: [1],
  member_scope: "owners_admins",
  channels: ["in_app"],
  title: "t",
  body: "b",
  category: "announcement",
}

describe("findUnknownPlaceholders", () => {
  it("allows first_name and org_name, with spaces inside the braces", () => {
    expect(findUnknownPlaceholders("Hi {{first_name}} at {{ org_name }}")).toEqual([])
  })

  it("flags unknown and single-brace tokens in order", () => {
    expect(findUnknownPlaceholders("Hi {{name}} {first_name}")).toEqual(["{{name}}", "{first_name}"])
  })
})

describe("orgBroadcastCreateSchema", () => {
  it("accepts a minimal in-app send", () => {
    expect(orgBroadcastCreateSchema.safeParse(valid).success).toBe(true)
  })

  it.each([
    ["no orgs", { org_ids: [] }],
    ["501 orgs", { org_ids: Array.from({ length: 501 }, (_, i) => i + 1) }],
    ["no channels", { channels: [] }],
    ["email without subject or body", { channels: ["email"] }],
    ["a 66-char title", { title: "x".repeat(66) }],
    ["a 179-char body", { body: "x".repeat(179) }],
    ["an unknown placeholder in the title", { title: "Hi {{name}}" }],
    ["a category the mobile apps do not know", { category: "brand_new" }],
  ])("rejects %s", (_name, patch) => {
    expect(orgBroadcastCreateSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
  })

  it("accepts email when subject and body are given", () => {
    const parsed = orgBroadcastCreateSchema.safeParse({
      ...valid,
      channels: ["in_app", "email"],
      email_subject: "Hello {{first_name}}",
      email_body: "Hi {{first_name}},\n\nBye",
    })
    expect(parsed.success).toBe(true)
  })
})

describe("the existing app broadcast body", () => {
  it("still parses without an audience", () => {
    const parsed = broadcastCreateSchema.parse({ title: "t", body: "b", category: "announcement" })
    expect(parsed.target_apps).toEqual(["customer-mobile"])
  })
})

describe("outreach links", () => {
  it("picks the shared blocker, else general", () => {
    expect(intentForBlockers(["dormant", "dormant"])).toBe("dormant")
    expect(intentForBlockers(["dormant", "spend_down"])).toBe("general")
    expect(intentForBlockers([])).toBe("general")
  })

  it("round-trips org ids and intent, dropping junk", () => {
    expect(outreachHref([1, 2], "dormant")).toBe("/announcements?orgs=1,2&intent=dormant")
    expect(parseOutreachParams({ orgs: "3,x,5", intent: "bogus" })).toEqual({ orgIds: [3, 5], intent: null })
    expect(parseOutreachParams({ orgs: "1", intent: "spend_down" })).toEqual({ orgIds: [1], intent: "spend_down" })
  })
})

describe("templates", () => {
  const t = (intent: string) => ({ intent }) as AnnouncementTemplateDto
  it("opens with the template for the reason, else the general one", () => {
    expect(templateForIntent([t("general"), t("dormant")], "dormant")?.intent).toBe("dormant")
    expect(templateForIntent([t("spend_down"), t("general")], "dormant")?.intent).toBe("general")
    expect(templateForIntent([t("spend_down")], "dormant")).toBeUndefined()
  })
  it("makes a key the API accepts from any name", () => {
    expect(templateKeyFromName("  Low wallet: remind! ")).toBe("low_wallet_remind")
    expect(templateKeyFromName("***")).toBe("template")
  })
})
