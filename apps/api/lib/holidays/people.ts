import { NOTIFICATION_AUDIENCES, type NotificationAudience, type OutreachChannel } from "@workspace/ops-contracts"

import { restrictedUserIds } from "@/lib/access/restrictions"
import { resolveContacts, type Contact } from "@/lib/notifications/contacts"
import { optedIn } from "@/lib/notifications/wants"
import { prisma } from "@/lib/prisma"

export type GreetingPerson = {
  audience: NotificationAudience
  clerkUserId: string
  firstName?: string
  orgName?: string
  /** Turned off on their other account, which has the same address. Their own choices are read as each message goes. */
  turnedOff: ("push" | "email")[]
}

/** Who has an account now: members of an organization, or approved drivers. */
async function accounts(audience: NotificationAudience, only?: string[]): Promise<Map<string, string | undefined>> {
  const ids = only ? { in: only } : undefined
  if (audience === "driver") {
    const rows = await prisma.driverProfile.findMany({ where: { status: "approved", clerk_user_id: ids }, select: { clerk_user_id: true } })
    return new Map(rows.map((r) => [r.clerk_user_id, undefined]))
  }
  const rows = await prisma.advertiserMember.findMany({
    where: { removed_at: null, org: { deleted_at: null }, clerk_user_id: ids },
    select: { clerk_user_id: true, org: { select: { name: true } } },
  })
  return new Map(rows.map((r) => [r.clerk_user_id, r.org.name.trim() || undefined]))
}

/** Of these, the ones who still have their account. */
export async function stillHere(people: { audience: NotificationAudience; clerkUserId: string | null }[]): Promise<Set<string>> {
  const here = new Set<string>()
  for (const audience of new Set(people.map((p) => p.audience))) {
    const ids = people.flatMap((p) => (p.audience === audience && p.clerkUserId ? p.clerkUserId : []))
    for (const id of (await accounts(audience, ids)).keys()) here.add(`${audience}:${id}`)
  }
  return here
}

/** Asked twice before giving up: a greeting has only its one day. */
async function lookUp(audience: NotificationAudience, ids: string[]): Promise<{ contacts: Map<string, Contact>; failed: Set<string> }> {
  const first = await resolveContacts(audience, ids)
  if (first.failed.size === 0) return first
  const again = await resolveContacts(audience, [...first.failed])
  return { contacts: new Map([...first.contacts, ...again.contacts]), failed: again.failed }
}

/**
 * Everyone who gets the greeting, each once. Advertisers and drivers sign in to separate systems, so someone who is
 * both has two accounts, told apart from two people only by their email address. They get it as an advertiser, unless
 * `started` (who an earlier run of this greeting already took) says it began with their driver account.
 *
 * Nobody banned or suspended, nor anyone in a suspended organization, gets it, on either account. `unchecked` counts
 * people left out because an address couldn't be looked up: they could be greeted twice, or be somebody banned.
 */
export async function greetingPeople(
  audiences: NotificationAudience[],
  channels: OutreachChannel[],
  started: Set<string> = new Set(),
): Promise<{ people: GreetingPerson[]; unchecked: number }> {
  const key = (audience: NotificationAudience, id: string) => `${audience}:${id}`
  const found: { audience: NotificationAudience; id: string; orgName?: string; contact?: Contact; unsure: boolean }[] = []
  const blocked = new Set<string>()
  const failed = { customer: false, driver: false }
  const banned = { customer: 0, driver: 0 }
  const bannedUnknown = { customer: false, driver: false }

  for (const audience of NOTIFICATION_AUDIENCES) {
    const restricted = await restrictedUserIds(audience)
    const all = audiences.includes(audience) ? await accounts(audience) : new Map<string, string | undefined>()
    const { contacts, failed: unknown } = await lookUp(audience, [...new Set([...all.keys(), ...restricted])])
    failed[audience] = unknown.size > 0
    banned[audience] = restricted.size
    bannedUnknown[audience] = [...restricted].some((id) => unknown.has(id))
    for (const id of restricted) {
      const email = addressOf(contacts.get(id))
      if (email) blocked.add(email)
    }
    for (const [id, orgName] of all) {
      if (!restricted.has(id)) found.push({ audience, id, orgName, contact: contacts.get(id), unsure: unknown.has(id) })
    }
  }

  const byAddress = new Map<string, typeof found>()
  const alone: typeof found = []
  let unchecked = 0
  for (const person of found) {
    const email = addressOf(person.contact)
    if (email && blocked.has(email)) continue
    const other = person.audience === "driver" ? "customer" : "driver"
    const maybeBanned = bannedUnknown[other] || (person.unsure && banned[other] > 0)
    const maybeTwice = person.audience === "driver" && audiences.includes("customer") && (person.unsure || failed.customer) && !started.has(key("driver", person.id))
    if (maybeBanned || maybeTwice) unchecked += 1
    else if (email) byAddress.set(email, [...(byAddress.get(email) ?? []), person])
    else alone.push(person)
  }

  const pairs = [...byAddress.values()].map((group) => {
    const keep = group.find((p) => started.has(key(p.audience, p.id))) ?? group.find((p) => p.audience === "customer") ?? group[0]!
    return { keep, others: group.filter((p) => p !== keep) }
  })
  const turnedOff = new Map<string, ("push" | "email")[]>()
  for (const audience of NOTIFICATION_AUDIENCES) {
    const mine = pairs.filter((p) => p.others.some((o) => o.audience === audience))
    if (mine.length === 0) continue
    const ids = mine.flatMap((p) => p.others.flatMap((o) => (o.audience === audience ? o.id : [])))
    for (const channel of ["push", "email"] as const) {
      const wanting = await optedIn(audience, ids, "holiday_greeting", channel)
      for (const { keep, others } of mine) {
        const k = key(keep.audience, keep.id)
        if (others.some((o) => o.audience === audience && !wanting.has(o.id))) turnedOff.set(k, [...(turnedOff.get(k) ?? []), channel])
      }
    }
  }

  const emailOnly = channels.every((channel) => channel === "email")
  // No inbox note to fall back on, so someone without an address or emails gets nothing and isn't counted.
  const reachable = [...pairs.map((p) => p.keep), ...alone].filter((p) => !emailOnly || p.unsure || addressOf(p.contact))
  let people: GreetingPerson[] = reachable.map(({ audience, id, orgName, contact }) => ({
    audience,
    clerkUserId: id,
    firstName: contact?.firstName,
    orgName,
    turnedOff: turnedOff.get(key(audience, id)) ?? [],
  }))
  if (emailOnly) {
    const wanting = new Set<string>()
    for (const audience of audiences) {
      const ids = people.flatMap((p) => (p.audience === audience ? p.clerkUserId : []))
      for (const id of await optedIn(audience, ids, "holiday_greeting", "email")) wanting.add(key(audience, id))
    }
    people = people.filter((p) => !p.turnedOff.includes("email") && wanting.has(key(p.audience, p.clerkUserId)))
  }
  return { people, unchecked }
}

const addressOf = (contact: Contact | undefined) => contact?.email?.trim().toLowerCase() || null
