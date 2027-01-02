import { createHash } from "node:crypto"

import type { User } from "@clerk/backend"
import type { AccountNote, AccountRestriction, Prisma } from "@prisma/client"
import { NextResponse } from "next/server"
import {
  isRestrictionActive,
  orgConfirmName,
  orgDisplayName,
  RESTRICTION_LABELS,
  SIGN_IN_SERVICE_DOWN_CODE,
  suspensionEndsAt,
  type AccountHistoryDto,
  type AccountNoteCreateInput,
  type AccountNoteDto,
  type AccountNoteKind,
  type AccountRestrictionDto,
  type AccountSubject,
  type AccountTimelineItemDto,
  type PlatformUserType,
  type RestrictionCreateInput,
  type RestrictionKind,
  type RestrictionLiftInput,
  type RestrictionResultDto,
} from "@workspace/ops-contracts"

import { sendWarning } from "@/lib/access/account-messages"
import { forgetRestrictions } from "@/lib/access/restrictions"
import { jsonError } from "@/lib/api-utils"
import { customerClerkClient } from "@/lib/customer/customer-clerk"
import { driverClerkClient } from "@/lib/driver/driver-clerk"
import { lockOrg } from "@/lib/payments/funding"
import { toPlatformUserDto } from "@/lib/platform-users"
import { prisma } from "@/lib/prisma"
import { forgetLiveOrgId } from "@/lib/realtime"

/** Long enough for a few rounds with Clerk, short enough that ops isn't left waiting. The block is already saved. */
const SIGN_OUT_MS = 10_000
const SIGN_OUT_ROUNDS = 5
const TIMELINE_ACTIVITY = 50
const TX = { maxWait: 10_000, timeout: 20_000 }

export type Actor = { userId: string; email: string }
type PersonType = "customer" | "driver"

/** An answer for ops in plain words. `controlled` turns it into the response. */
export class ControlError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Lets a screen tell this refusal from others with the same status. */
    readonly code?: string,
  ) {
    super(message)
  }
}

export async function controlled(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof ControlError) return error.code ? NextResponse.json({ error: error.message, code: error.code }, { status: error.status }) : jsonError(error.message, error.status)
    throw error
  }
}

export const isUserType = (type: string): type is PlatformUserType => type === "customers" || type === "drivers"

const SIGN_IN_DOWN = "We couldn't reach the sign-in service. Nothing was changed. Please try again."

const WHO: Record<AccountSubject, string> = { customer: "advertiser", driver: "driver", org: "organization" }
const clerkFor = (type: PersonType) => (type === "driver" ? driverClerkClient : customerClerkClient)

/** Null when Clerk has no such person. Nothing is changed when Clerk can't be reached. */
export async function findPerson(type: PersonType, id: string): Promise<User | null> {
  try {
    return await clerkFor(type).users.getUser(id)
  } catch (error) {
    if ((error as { status?: number }).status === 404) return null
    console.error(`[account-controls] couldn't read ${type} from Clerk:`, error)
    throw new ControlError(SIGN_IN_DOWN, 502, SIGN_IN_SERVICE_DOWN_CODE)
  }
}

export async function getPerson(type: PersonType, id: string): Promise<User> {
  const user = await findPerson(type, id)
  if (!user) throw new ControlError("Person not found", 404)
  return user
}

export const personEmail = (user: User): string | null => user.primaryEmailAddress?.emailAddress ?? null

export async function getOrg(id: number) {
  const org = await prisma.advertiserOrg.findUnique({ where: { id }, select: { id: true, name: true, deleted_at: true, created_at: true } })
  if (!org) throw new ControlError("Organization not found", 404)
  return org
}

/** What ops typed has to be the name or the email of who they are acting on, so a wrong row can't be confirmed by habit. */
export function checkConfirm(typed: string | undefined, accepted: (string | null | undefined)[]): void {
  const clean = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase()
  if (!typed || !accepted.some((text) => text && clean(text) === clean(typed))) {
    throw new ControlError("That doesn't match the name. Type it exactly to confirm.", 400)
  }
}

/** The numbers and email we hold for someone ourselves. Our sign-in asks for no phone, so Clerk rarely has one. */
async function storedContact(type: PersonType, id: string): Promise<{ email: string | null; phone: string | null; name: string | null }> {
  if (type === "driver") {
    const profile = await prisma.driverProfile.findUnique({ where: { clerk_user_id: id }, select: { phone: true, full_name: true } })
    return { email: null, phone: profile?.phone ?? null, name: profile?.full_name ?? null }
  }
  const customer = await prisma.customer.findUnique({ where: { clerk_user_id: id }, select: { email: true, phone: true, name: true } })
  return { email: customer?.email ?? null, phone: customer?.phone ?? null, name: customer?.name ?? null }
}

/** Every number we know for them, ours first. A ban keeps the first; a lookup tries them all. */
export async function phoneHashes(type: PersonType, user: User): Promise<string[]> {
  const { phone } = await storedContact(type, user.id)
  return [...new Set([phone, user.primaryPhoneNumber?.phoneNumber].flatMap((p) => phoneHash(p) ?? []))]
}

/** `name` is what ops sees on the page, which falls back to part of the email. */
const personNames = (user: User) => [toPlatformUserDto(user).name, user.fullName, user.username, personEmail(user), user.primaryPhoneNumber?.phoneNumber, user.id]

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")
export const emailHash = (email: string | null | undefined) => (email?.trim() ? sha256(email.trim().toLowerCase()) : null)
/** 0712…, 712…, +254 712…, +254 0712… and 00254 712… are one number. Standing bans hold these hashes, so never change
 * what an ordinary number becomes. Null for what can't be a number, or everyone who typed "0000000000" would match. */
export function phoneHash(phone: string | null | undefined): string | null {
  const digits = phone?.replace(/\D/g, "").replace(/^(?:(?:00)?254)?0?(?=[17]\d{8}$)/, "254")
  return digits && /^(?!(\d)\1*$)\d{8,15}$/.test(digits) ? sha256(digits) : null
}

export const toRestrictionDto = (r: AccountRestriction): AccountRestrictionDto => ({
  id: r.id,
  kind: r.kind as RestrictionKind,
  reason: r.reason,
  publicMessage: r.public_message,
  endsAt: r.ends_at?.toISOString() ?? null,
  active: isRestrictionActive(r),
  createdByEmail: r.created_by_email,
  createdAt: r.created_at.toISOString(),
  liftedAt: r.lifted_at?.toISOString() ?? null,
  liftedByEmail: r.lifted_by_email,
})

const toNoteDto = (n: AccountNote): AccountNoteDto => ({
  id: n.id,
  kind: n.kind as AccountNoteKind,
  body: n.body,
  authorEmail: n.author_email,
  createdAt: n.created_at.toISOString(),
})

/** Written with the change it describes, so neither exists without the other. Never put the private reason in the
 * summary: every ops member with the audit log can read it. */
export function auditControl(
  tx: Prisma.TransactionClient,
  actor: Actor,
  event: { action: "create" | "update"; entity_type: "account_restriction" | "account_note" | "platform_user" | "advertiser_member" | "advertiser_invitation" | "advertiser_org"; entity_id: string | number; org_id?: number; summary: string; metadata?: Prisma.InputJsonValue },
) {
  return tx.auditEvent.create({
    data: { ...event, entity_id: String(event.entity_id), app: "api", actor_type: "ops_user", actor_user_id: actor.userId, actor_email: actor.email },
  })
}

type Target = { subject: AccountSubject; id: string; label: string; email_hash?: string | null; phone_hash?: string | null }

async function place(target: Target, input: RestrictionCreateInput, actor: Actor): Promise<AccountRestriction> {
  const where = { subject_type: target.subject, subject_id: target.id, kind: input.kind, lifted_at: null }
  try {
    const row = await prisma.$transaction(async (tx) => {
      // Payments and bookings hold this lock while they look for a suspension, so one of the two always sees the other.
      if (target.subject === "org") {
        await lockOrg(tx, Number(target.id))
        // It may have been deleted while we waited.
        const org = await tx.advertiserOrg.findUnique({ where: { id: Number(target.id) }, select: { deleted_at: true } })
        if (!org || org.deleted_at) throw new ControlError("This organization was deleted.", 409)
      }
      const current = await tx.accountRestriction.findFirst({ where })
      if (current && isRestrictionActive(current)) throw alreadyPlaced(input.kind)
      // It ended by itself, but still holds the place of the one active row.
      if (current) await tx.accountRestriction.update({ where: { id: current.id }, data: { lifted_at: current.ends_at } })
      const created = await tx.accountRestriction.create({
        data: {
          subject_type: target.subject,
          subject_id: target.id,
          kind: input.kind,
          reason: input.reason.trim(),
          public_message: input.kind === "payout_hold" ? null : input.publicMessage.trim(),
          ends_at: input.kind === "suspend" && input.endsOn ? suspensionEndsAt(input.endsOn) : null,
          ...(input.kind === "ban" ? { email_hash: target.email_hash, phone_hash: target.phone_hash } : {}),
          created_by_clerk_id: actor.userId,
          created_by_email: actor.email,
        },
      })
      const until = input.kind === "suspend" && input.endsOn ? ` until ${input.endsOn}` : ""
      await auditControl(tx, actor, {
        action: "create",
        entity_type: "account_restriction",
        entity_id: created.id,
        ...(target.subject === "org" ? { org_id: Number(target.id) } : {}),
        summary: `${RESTRICTION_LABELS[input.kind]}: ${WHO[target.subject]} ${target.label}${until}`,
        metadata: { subject_type: target.subject, subject_id: target.id, kind: input.kind },
      })
      return created
    }, TX)
    return row
  } catch (error) {
    // Two people pressed it at once.
    if ((error as { code?: string }).code === "P2002") throw alreadyPlaced(input.kind)
    throw error
  } finally {
    forgetRestrictions()
  }
}

const alreadyPlaced = (kind: RestrictionKind) =>
  new ControlError({ ban: "They are already banned.", suspend: "Already suspended. Lift that first to change it.", payout_hold: "Their payouts are already on hold." }[kind], 409)

export async function restrictPerson(type: PersonType, id: string, input: RestrictionCreateInput, actor: Actor): Promise<RestrictionResultDto> {
  if (input.kind === "payout_hold") {
    // Money only, so it doesn't wait for Clerk.
    const profile = await prisma.driverProfile.findUnique({ where: { clerk_user_id: id }, select: { full_name: true } })
    if (!profile) throw new ControlError("Driver not found", 404)
    return { restriction: toRestrictionDto(await place({ subject: type, id, label: profile.full_name ?? id }, input, actor)), signedOut: null }
  }
  const refuseSelf = (emails: string[]) => {
    if (id === actor.userId || emails.some((e) => e.toLowerCase() === actor.email.toLowerCase())) throw new ControlError("You can't ban or suspend yourself.", 400)
  }
  let target: Target
  try {
    const user = await getPerson(type, id)
    refuseSelf(user.emailAddresses.map((e) => e.emailAddress))
    checkConfirm(input.confirm, personNames(user))
    const email = personEmail(user)
    target = { subject: type, id, label: user.fullName ?? email ?? id, email_hash: emailHash(email), phone_hash: (await phoneHashes(type, user))[0] }
  } catch (error) {
    // Clerk is down. A ban shouldn't wait for it, so typing the user id is enough, and we go by what we hold ourselves.
    if (!(error instanceof ControlError && error.code === SIGN_IN_SERVICE_DOWN_CODE && input.kind === "ban")) throw error
    if (input.confirm.trim() !== id) throw new ControlError(`${SIGN_IN_DOWN} If the ban can't wait, type their user id instead of their name.`, 502, SIGN_IN_SERVICE_DOWN_CODE)
    const { email, phone, name } = await storedContact(type, id)
    refuseSelf(email ? [email] : [])
    target = { subject: type, id, label: name ?? id, email_hash: emailHash(email), phone_hash: phoneHash(phone) }
  }
  const row = await place(target, input, actor)
  // The ban is saved by now, so a failed read here means "still signed in", not an error.
  const keepSignedIn = await openSos(type, id).catch((error: unknown) => {
    console.error("[account-controls] couldn't check for an open SOS:", error)
    return true
  })
  return { restriction: toRestrictionDto(row), signedOut: keepSignedIn ? false : await signOut(type, id) }
}

export async function suspendOrg(id: number, input: RestrictionCreateInput, actor: Actor): Promise<RestrictionResultDto> {
  const org = await getOrg(id)
  if (org.deleted_at) throw new ControlError("This organization was deleted.", 409)
  checkConfirm("confirm" in input ? input.confirm : undefined, [orgConfirmName(org)])
  return { restriction: toRestrictionDto(await place({ subject: "org", id: String(id), label: `${org.name} (#${id})` }, input, actor)), signedOut: null }
}

/** The restriction to lift, if it is this person's or organization's. Its kind decides who may lift it. */
export async function findRestriction(subject: AccountSubject, subjectId: string, restrictionId: number | null): Promise<AccountRestriction> {
  const row = restrictionId == null ? null : await prisma.accountRestriction.findFirst({ where: { id: restrictionId, subject_type: subject, subject_id: subjectId } })
  if (!row) throw new ControlError("Restriction not found", 404)
  return row
}

/** What is in force, newest first. It doesn't ask Clerk, so it also answers for someone who deleted their account. */
export async function standingRestrictions(subject: AccountSubject, subjectId: string): Promise<AccountRestrictionDto[]> {
  const rows = await prisma.accountRestriction.findMany({ where: { subject_type: subject, subject_id: subjectId, lifted_at: null }, orderBy: { id: "desc" } })
  return rows.map(toRestrictionDto).filter((r) => r.active)
}

export async function liftRestriction(row: AccountRestriction, input: RestrictionLiftInput, actor: Actor): Promise<AccountRestrictionDto> {
  const subject = row.subject_type as AccountSubject
  let label = row.subject_id
  if (subject === "org") {
    const org = await getOrg(Number(row.subject_id))
    checkConfirm(input.confirm, [orgConfirmName(org)])
    label = `${org.name} (#${org.id})`
  } else if (row.kind !== "payout_hold") {
    // Someone who deleted their account has no name left to type.
    const user = await findPerson(subject, row.subject_id)
    checkConfirm(input.confirm, user ? personNames(user) : [row.subject_id])
    label = user ? (user.fullName ?? personEmail(user) ?? row.subject_id) : row.subject_id
  } else {
    label = (await prisma.driverProfile.findUnique({ where: { clerk_user_id: row.subject_id }, select: { full_name: true } }))?.full_name ?? label
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const lifted = await tx.accountRestriction.updateMany({
        where: { id: row.id, lifted_at: null, OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }] },
        // The privacy policy promises that the email and phone we recognise a banned person by go with the ban.
        data: { lifted_at: new Date(), lifted_by_email: actor.email, email_hash: null, phone_hash: null },
      })
      if (lifted.count === 0) throw new ControlError("This has already ended.", 409)
      await auditControl(tx, actor, {
        action: "update",
        entity_type: "account_restriction",
        entity_id: row.id,
        ...(subject === "org" ? { org_id: Number(row.subject_id) } : {}),
        summary: `Lifted "${RESTRICTION_LABELS[row.kind as RestrictionKind]}": ${WHO[subject]} ${label}`,
        metadata: { subject_type: subject, subject_id: row.subject_id, kind: row.kind },
      })
      return toRestrictionDto(await tx.accountRestriction.findUniqueOrThrow({ where: { id: row.id } }))
    }, TX)
  } finally {
    forgetRestrictions()
  }
}

/** Someone asking for help must be able to read the answer, so a driver in an emergency stays signed in. */
async function openSos(type: PersonType, userId: string): Promise<boolean> {
  return type === "driver" && (await prisma.safetyIncident.count({ where: { driver_clerk_user_id: userId, status: { notIn: ["resolved", "cancelled"] } } })) > 0
}

/** Ends every session and forgets their phones. False when Clerk couldn't be told, or not all of it. Never throws:
 * the block it follows is saved, and holds without it. */
async function signOut(type: PersonType, userId: string): Promise<boolean> {
  const tokens = { where: { clerk_user_id: userId } }
  const local = async () => {
    await (type === "driver" ? prisma.driverPushToken.deleteMany(tokens) : prisma.customerPushToken.deleteMany(tokens))
    if (type === "customer") await forgetLiveOrgId(userId)
  }
  await local().catch((error: unknown) => console.error("[account-controls] couldn't forget their phones:", error))

  const { sessions } = clerkFor(type)
  const deadline = Date.now() + SIGN_OUT_MS
  const end = async () => {
    for (let round = 0; round < SIGN_OUT_ROUNDS && Date.now() < deadline; round++) {
      const { data } = await sessions.getSessionList({ userId, status: "active", limit: 100 })
      if (data.length === 0) return true
      // One that ended by itself meanwhile answers with an error. The next round shows what is really left.
      await Promise.allSettled(data.map((session) => sessions.revokeSession(session.id)))
    }
    return false
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const tooLong = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), SIGN_OUT_MS)
  })
  try {
    return await Promise.race([end(), tooLong])
  } catch (error) {
    console.error(`[account-controls] couldn't sign out ${type} ${userId}:`, error)
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function signOutEverywhere(type: PersonType, id: string, actor: Actor): Promise<boolean> {
  const user = await getPerson(type, id)
  if (await openSos(type, id)) throw new ControlError("They have an open SOS. Close it first, so they can still read our replies.", 409)
  const done = await signOut(type, id)
  await prisma.$transaction((tx) =>
    auditControl(tx, actor, {
      action: "update",
      entity_type: "platform_user",
      entity_id: id,
      summary: `${done ? "Signed out everywhere" : "Tried to sign out everywhere, but not every session ended"}: ${WHO[type]} ${user.fullName ?? personEmail(user) ?? id}`,
    }),
  )
  return done
}

/** The same words from the same person within two minutes are a double click: one note, one message. */
const SAME_NOTE_MS = 2 * 60_000

async function addNote(target: Target, input: AccountNoteCreateInput, actor: Actor): Promise<AccountNoteDto> {
  const { note, repeated } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-note:${target.subject}:${target.id}`}, 0))`
    const before = await tx.accountNote.findFirst({
      where: { subject_type: target.subject, subject_id: target.id, kind: input.kind, body: input.body, author_clerk_id: actor.userId, created_at: { gt: new Date(Date.now() - SAME_NOTE_MS) } },
      orderBy: { id: "desc" },
    })
    if (before) return { note: before, repeated: true }
    const created = await tx.accountNote.create({
      data: { subject_type: target.subject, subject_id: target.id, kind: input.kind, body: input.body, author_clerk_id: actor.userId, author_email: actor.email },
    })
    await auditControl(tx, actor, {
      action: "create",
      entity_type: "account_note",
      entity_id: created.id,
      ...(target.subject === "org" ? { org_id: Number(target.id) } : {}),
      summary: `${input.kind === "warning" ? "Sent a warning to" : "Added a note on"} ${WHO[target.subject]} ${target.label}`,
      metadata: { subject_type: target.subject, subject_id: target.id, kind: input.kind },
    })
    return { note: created, repeated: false }
  }, TX)
  if (note.kind === "warning" && !repeated) sendWarning(target.subject, target.id, note)
  return toNoteDto(note)
}

export async function noteOnPerson(type: PersonType, id: string, input: AccountNoteCreateInput, actor: Actor): Promise<AccountNoteDto> {
  const user = await getPerson(type, id)
  return addNote({ subject: type, id, label: user.fullName ?? personEmail(user) ?? id }, input, actor)
}

export async function noteOnOrg(id: number, input: AccountNoteCreateInput, actor: Actor): Promise<AccountNoteDto> {
  const org = await getOrg(id)
  if (input.kind === "warning" && org.deleted_at) throw new ControlError("This organization was deleted, so there is nobody to warn.", 409)
  return addNote({ subject: "org", id: String(id), label: `${orgDisplayName(org)} (#${id})` }, input, actor)
}

/** Restrictions, notes and one timeline. `activity` says which audit rows are theirs; restrictions and notes have their own lines. */
export async function accountHistory(subject: AccountSubject, id: string, joinedAt: Date, activity: Prisma.AuditEventWhereInput): Promise<AccountHistoryDto> {
  const mine = { where: { subject_type: subject, subject_id: id }, orderBy: [{ created_at: "desc" as const }, { id: "desc" as const }] }
  const [restrictions, notes, events] = await Promise.all([
    prisma.accountRestriction.findMany(mine),
    prisma.accountNote.findMany(mine),
    prisma.auditEvent.findMany({
      where: { AND: [activity, { entity_type: { notIn: ["account_restriction", "account_note"] } }] },
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
      take: TIMELINE_ACTIVITY,
      select: { id: true, summary: true, actor_email: true, created_at: true },
    }),
  ])
  const timeline: AccountTimelineItemDto[] = [
    { id: "joined", kind: "joined", title: subject === "org" ? "Organization created" : "Joined Admobi", detail: null, actorEmail: null, at: joinedAt.toISOString() },
    ...restrictions.flatMap((r): AccountTimelineItemDto[] => {
      const label = RESTRICTION_LABELS[r.kind as RestrictionKind] ?? r.kind
      const over = r.lifted_at ?? (isRestrictionActive(r) ? null : r.ends_at)
      return [
        { id: `restriction-${r.id}`, kind: "restricted", title: label, detail: r.reason, actorEmail: r.created_by_email, at: r.created_at.toISOString() },
        ...(over
          ? [{ id: `lifted-${r.id}`, kind: "lifted" as const, title: r.lifted_by_email ? `Lifted: ${label}` : `Ended by itself: ${label}`, detail: null, actorEmail: r.lifted_by_email, at: over.toISOString() }]
          : []),
      ]
    }),
    ...notes.map((n) => ({
      id: `note-${n.id}`,
      kind: n.kind as AccountNoteKind,
      title: n.kind === "warning" ? "Warning sent" : "Note",
      detail: n.body,
      actorEmail: n.author_email,
      at: n.created_at.toISOString(),
    })),
    ...events.map((e) => ({ id: `event-${e.id}`, kind: "activity" as const, title: e.summary, detail: null, actorEmail: e.actor_email, at: e.created_at.toISOString() })),
  ]
  timeline.sort((a, b) => b.at.localeCompare(a.at))
  return { restrictions: restrictions.map(toRestrictionDto), notes: notes.map(toNoteDto), timeline }
}

const STRENGTH: RestrictionKind[] = ["payout_hold", "suspend", "ban"]

/** The strongest restriction on each of these people, for lists. */
export async function restrictionKinds(type: PersonType, ids: string[]): Promise<Map<string, RestrictionKind>> {
  const rows = await prisma.accountRestriction.findMany({
    where: { subject_type: type, subject_id: { in: ids }, lifted_at: null, OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }] },
    select: { subject_id: true, kind: true },
  })
  const found = new Map<string, RestrictionKind>()
  for (const { subject_id, kind } of rows as { subject_id: string; kind: RestrictionKind }[]) {
    if (STRENGTH.indexOf(kind) > STRENGTH.indexOf(found.get(subject_id)!)) found.set(subject_id, kind)
  }
  return found
}
