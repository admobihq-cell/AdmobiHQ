import { NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"

import {
  ACCOUNT_RESTRICTED_CODE,
  isRestrictionActive,
  type AccountRestrictedError as AccountRestrictedBody,
  type AccountRestrictionNotice,
  type AccountSubject,
  type NotificationAudience,
} from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

/** How long another server instance can take to notice a new block. */
const CACHE_MS = 60_000
const DEFAULT_MESSAGE = "Your account is restricted. Contact support if you think this is a mistake."

type Db = Prisma.TransactionClient

const readActive = (db: Db = prisma) =>
  db.accountRestriction.findMany({
    where: { lifted_at: null, OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }] },
    select: { subject_type: true, subject_id: true, kind: true, public_message: true, ends_at: true, lifted_at: true },
  })
type Row = Awaited<ReturnType<typeof readActive>>[number]

// ponytail: every active restriction in one list, so a request costs no query. Look up per person if it reaches thousands.
let cache: { rows: Promise<Row[]>; expiresAt: number } | null = null

/** For decisions about money and bookings. Given a transaction it reads there and leaves the cache alone. */
const freshRows = async (db?: Db) => (db ? (await readActive(db)).filter((row) => isRestrictionActive(row)) : activeRows({ fresh: true }))

/** Checked again on each read, so a suspension ends on time even from the cache. */
async function activeRows({ fresh }: { fresh: boolean }): Promise<Row[]> {
  if (fresh || !cache || cache.expiresAt <= Date.now()) {
    const mine = { rows: readActive(), expiresAt: Date.now() + CACHE_MS }
    cache = mine
    mine.rows.catch(() => {
      if (cache === mine) cache = null
    })
  }
  return (await cache.rows).filter((row) => isRestrictionActive(row))
}

/** Call after placing or lifting a restriction, so this instance applies it at once. */
export function forgetRestrictions(): void {
  cache = null
}

const blocks = (row: Row) => row.kind === "ban" || row.kind === "suspend"

function noticeFor(rows: Row[], type: AccountSubject, id: string): AccountRestrictionNotice | null {
  const end = (row: Row) => row.ends_at?.getTime() ?? Infinity
  // The one that ends last is the one that decides when they are back.
  const mine = rows
    .filter((row) => blocks(row) && row.subject_type === type && row.subject_id === id)
    .sort((a, b) => (end(a) === end(b) ? 0 : end(b) - end(a)))
  const row = mine.find((r) => r.kind === "ban") ?? mine[0]
  if (!row) return null
  return {
    scope: type === "org" ? "org" : "person",
    kind: row.kind as "ban" | "suspend",
    message: row.public_message ?? DEFAULT_MESSAGE,
    endsAt: row.ends_at?.toISOString() ?? null,
  }
}

/**
 * The ban or suspension on this person (Clerk user id) or organization, or null. Up to a minute old, so it suits
 * every request. A payout hold never shows here. Throws if the database can't be read.
 */
export async function restrictionFor(type: AccountSubject, id: string | number): Promise<AccountRestrictionNotice | null> {
  return noticeFor(await activeRows({ fresh: false }), type, String(id))
}

export class AccountRestrictedError extends Error {
  constructor(readonly restriction: AccountRestrictionNotice) {
    super(restriction.message)
  }
}

/** The 403 the apps recognise. */
export function restrictedResponse({ restriction }: AccountRestrictedError) {
  const body: AccountRestrictedBody = { error: restriction.message, code: ACCOUNT_RESTRICTED_CODE, restriction }
  return NextResponse.json(body, { status: 403 })
}

/** What a route allows a restricted person. Without it, a guard refuses them. */
export type AllowRestricted = {
  /**
   * `restricted`: also someone banned or suspended, and the restriction isn't even looked up, so it works when that
   * read fails. For SOS, support, receipts, refund requests, export and deletion.
   * `suspended_org`: a member of a suspended organization, but not someone who is restricted themselves. For reading,
   * and for anything that starts no campaign and no payment.
   */
  allow?: "restricted" | "suspended_org"
}

/** For the sign-in guards: throws the 403 the apps recognise. If the database can't be read it is a 503, never a 401:
 * an app signs people out on that. */
export async function refuseRestricted(...subjects: [type: AccountSubject, id: string | number][]): Promise<void> {
  let restriction: AccountRestrictionNotice | null = null
  try {
    for (const [type, id] of subjects) restriction ??= await restrictionFor(type, id)
  } catch (error) {
    console.error("[restrictions] couldn't read restrictions:", error)
    throw NextResponse.json({ error: "We couldn't check your account just now. Please try again." }, { status: 503 })
  }
  if (restriction) throw restrictedResponse(new AccountRestrictedError(restriction))
}

/** Throws AccountRestrictedError if the organization is suspended. Always reads the database: it guards bookings
 * and money. Inside a transaction pass it as `db`: on Vercel there is one connection, so a second query outside it would hang. */
export async function assertOrgMayAct(orgId: number | null | undefined, db?: Db): Promise<void> {
  if (orgId == null) return
  const restriction = await restrictionNow("org", orgId, db)
  if (restriction) throw new AccountRestrictedError(restriction)
}

/** The same for a person (Clerk user id). */
export async function assertPersonMayAct(type: "customer" | "driver", userId: string | null | undefined, db?: Db): Promise<void> {
  if (!userId) return
  const restriction = await restrictionNow(type, userId, db)
  if (restriction) throw new AccountRestrictedError(restriction)
}

/** Ids of every organization suspended now, for jobs that go through many. Always reads the database. */
export async function suspendedOrgIds(): Promise<number[]> {
  return (await activeRows({ fresh: true })).flatMap((r) => (r.subject_type === "org" && blocks(r) ? Number(r.subject_id) : []))
}

/** Like restrictionFor, but always reads the database. Inside a transaction pass it as `db`. */
export async function restrictionNow(type: AccountSubject, id: string | number, db?: Db): Promise<AccountRestrictionNotice | null> {
  return noticeFor(await freshRows(db), type, String(id))
}

/** Which of these drivers (Clerk user ids, not profile ids) have payouts on hold. Always reads the database; inside a transaction pass it as `db`. */
export async function payoutsHeld(driverUserIds: string[], db?: Db): Promise<Set<string>> {
  const asked = new Set(driverUserIds)
  const rows = await freshRows(db)
  return new Set(rows.flatMap((r) => (r.kind === "payout_hold" && r.subject_type === "driver" && asked.has(r.subject_id) ? r.subject_id : [])))
}

/** Which of these advertisers (Clerk user ids) are banned. Always reads the database; inside a transaction pass it as `db`. */
export async function bannedUserIds(userIds: string[], db?: Db): Promise<Set<string>> {
  const asked = new Set(userIds)
  return new Set((await freshRows(db)).flatMap((r) => (r.kind === "ban" && r.subject_type === "customer" && asked.has(r.subject_id) ? r.subject_id : [])))
}

/** Everyone banned or suspended, plus the members of suspended organizations. They get no optional messages. Always reads the database. */
export async function restrictedUserIds(audience: NotificationAudience): Promise<Set<string>> {
  const rows = (await activeRows({ fresh: true })).filter(blocks)
  const ids = new Set(rows.flatMap((r) => (r.subject_type === audience ? r.subject_id : [])))
  const orgIds = audience === "customer" ? rows.flatMap((r) => (r.subject_type === "org" ? Number(r.subject_id) : [])) : []
  if (orgIds.length > 0) {
    const members = await prisma.advertiserMember.findMany({
      where: { org_id: { in: orgIds }, removed_at: null },
      select: { clerk_user_id: true },
    })
    for (const member of members) ids.add(member.clerk_user_id)
  }
  return ids
}
