import { expect, it, vi } from "vitest"

const customers = vi.hoisted(() => vi.fn())
const drivers = vi.hoisted(() => vi.fn())
vi.mock("@/lib/customer/customer-clerk", () => ({ customerClerkClient: { users: { getUserList: customers } } }))
vi.mock("@/lib/driver/driver-clerk", () => ({ driverClerkClient: { users: { getUserList: drivers } } }))

import { resolveContacts } from "./contacts"

it("tells a failed lookup apart from a deleted account, and keeps the batches that worked", async () => {
  const user = (id: string) => ({ id, firstName: "Amina", primaryEmailAddressId: "b", emailAddresses: [{ id: "a", emailAddress: "old@x.co" }, { id: "b", emailAddress: "new@x.co" }] })
  drivers.mockResolvedValueOnce({ data: [user("u0")] }).mockRejectedValueOnce(new Error("Clerk is down"))
  const { contacts, failed } = await resolveContacts("driver", Array.from({ length: 101 }, (_, i) => `u${i}`))
  expect(contacts).toEqual(new Map([["u0", { firstName: "Amina", email: "new@x.co" }]]))
  expect(failed).toEqual(new Set(["u100"]))
  expect(customers).not.toHaveBeenCalled()
})
