import { describe, expect, it, vi } from "vitest"

// In-memory support_identities, keyed by contact_email like the unique index.
const rows = new Map<string, { contact_email: string; access_token_hash: string }>()
vi.mock("@/lib/prisma", () => ({
  prisma: {
    supportIdentity: {
      findUnique: vi.fn(async ({ where }) => rows.get(where.contact_email) ?? null),
      findMany: vi.fn(async ({ where }) =>
        (where.contact_email.in as string[]).flatMap((e) => (rows.has(e) ? [rows.get(e)!] : [])),
      ),
      create: vi.fn(async ({ data }) => {
        rows.set(data.contact_email, data)
        return data
      }),
    },
  },
}))
vi.mock("@/lib/customer/customer-auth", () => ({ getCustomerAccess: vi.fn() }))
vi.mock("@/lib/driver/driver-auth", () => ({ getDriverAccess: vi.fn() }))

const { mintIdentityTokenIfAbsent, verifyIdentityToken } = await import("@/lib/support/support")
const { hashAccessToken } = await import("@/lib/support/support-token")

describe("support identity token (#169)", () => {
  it("treats differently-cased emails as one identity, so a second caller gets no token", async () => {
    rows.clear()
    const first = await mintIdentityTokenIfAbsent("Jane@Example.com", "device-a")
    expect(first).toBeTruthy()

    const second = await mintIdentityTokenIfAbsent("jane@example.COM ", "device-b")
    expect(second).toBeNull()

    expect(await verifyIdentityToken("JANE@example.com", first!)).toBe(true)
    expect(await verifyIdentityToken("jane@example.com", "someone-elses-guess")).toBe(false)
  })

  it("still accepts a token minted before emails were lowercased", async () => {
    rows.clear()
    rows.set("Old@Example.com", { contact_email: "Old@Example.com", access_token_hash: hashAccessToken("legacy") })
    expect(await verifyIdentityToken("Old@Example.com", "legacy")).toBe(true)
  })
})
