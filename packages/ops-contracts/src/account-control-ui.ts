import {
  isRestrictionActive,
  SIGN_IN_SERVICE_DOWN_CODE,
  type AccountHistoryDto,
  type AccountNoteCreateInput,
  type AccountRestrictionDto,
  type AccountSubject,
  type RestrictionKind,
} from "./account-controls"
import { outcomeUnknown } from "./campaign-change-format"
import { formatDate } from "./format"

/** What ops web and the ops phone app say about bans, suspensions and payout holds, and how they send them. */

/* ---- Sending ---- */

const bodyOf = (error: unknown) => (error as { body?: { error?: unknown; code?: unknown } } | null)?.body

/** Nothing was changed: the API couldn't reach Clerk. A ban still goes through with the user id typed instead of the name. */
export const isSignInServiceDown = (error: unknown): boolean => bodyOf(error)?.code === SIGN_IN_SERVICE_DOWN_CODE

/** Our API answers 502 only when a service it needs refused before anything was saved, and says so. A gateway's 502 says nothing. */
const isLost = (error: unknown) => outcomeUnknown(error) && !((error as { status?: number }).status === 502 && typeof bodyOf(error)?.error === "string")

const AGAIN_MS = 4_000

/** `done`: it happened. `refused`: it didn't, and `error` says why. `unseen`: no answer, and it isn't there. `unknown`: we couldn't look. */
export type ControlOutcome<T> =
  | { state: "done"; value: T | null }
  | { state: "refused"; error: unknown }
  | { state: "unseen" }
  | { state: "unknown" }

/**
 * Sends once. When no answer comes back it reads the page again to see whether it happened, because the request may
 * have been saved, or may still be running. `value` is null when only the page says it's done.
 */
export async function sendControl<T, P>({
  send,
  read,
  seen,
  onChecking,
}: {
  send: () => Promise<T>
  read: () => Promise<P>
  seen: (page: P) => boolean
  onChecking?: () => void
}): Promise<ControlOutcome<T>> {
  try {
    return { state: "done", value: await send() }
  } catch (error) {
    if (!isLost(error)) return { state: "refused", error }
  }
  onChecking?.()
  return lookAgain(read, seen)
}

/** For "Check again", and after a lost answer. */
export async function lookAgain<P>(read: () => Promise<P>, seen: (page: P) => boolean): Promise<ControlOutcome<never>> {
  try {
    if (seen(await read())) return { state: "done", value: null }
    await new Promise((resolve) => setTimeout(resolve, AGAIN_MS))
    return seen(await read()) ? { state: "done", value: null } : { state: "unseen" }
  } catch {
    return { state: "unknown" }
  }
}

export const CHECKING = "We lost the connection. We're checking whether it went through."

const UNSEEN = "We lost the connection, and we don't see the change yet. You can try again: it can't be saved twice."
/** For notes and warnings. The API drops the same words only when they come again within two minutes. */
export const NOTE_UNSEEN =
  "We lost the connection, and we don't see it here yet. You can try again right away. If more than two minutes have passed, open this page again and look first, or it may be saved or sent a second time."

/** `message`: the app's own wording of a refusal. Null when it's done. */
export function controlProblem(outcome: ControlOutcome<unknown>, message: (error: unknown) => string, unseen = UNSEEN): string | null {
  if (outcome.state === "done") return null
  if (outcome.state === "refused") return message(outcome.error)
  if (outcome.state === "unseen") return unseen
  return "We lost the connection and couldn't check whether it went through. Check again before you go on."
}

type Restrictions = Pick<AccountHistoryDto, "restrictions">

export const activeOf = (page: Restrictions): AccountRestrictionDto[] => page.restrictions.filter((r) => r.active)

/** The ban or suspension in force. A payout hold stands beside either. */
export const blockOf = (page: Restrictions): AccountRestrictionDto | null => activeOf(page).find((r) => r.kind !== "payout_hold") ?? null

export const holdOf = (page: Restrictions): AccountRestrictionDto | null => activeOf(page).find((r) => r.kind === "payout_hold") ?? null

/** There is one of this kind that wasn't on the page `before`. */
export const sawRestriction = (before: Restrictions, kind: RestrictionKind) => (page: Restrictions) =>
  activeOf(page).some((r) => r.kind === kind && !before.restrictions.some((old) => old.id === r.id))

export const sawLift = (id: number) => (page: Restrictions) => !activeOf(page).some((r) => r.id === id)

export const sawNote = (before: Pick<AccountHistoryDto, "notes">, note: AccountNoteCreateInput) => (page: Pick<AccountHistoryDto, "notes">) =>
  page.notes.some((n) => n.kind === note.kind && n.body === note.body.trim() && !before.notes.some((old) => old.id === n.id))

/* ---- Confirming ---- */

const plain = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase()

/** The same rule as the API: capital letters and extra spaces don't matter. `id` counts only while Clerk is down. */
export const confirmMatches = (typed: string, name: string, id?: string | null): boolean =>
  typed.trim() !== "" && (plain(typed) === plain(name) || (!!id && typed.trim() === id))

/* ---- Words ---- */

export const PRIVATE_REASON = { label: "Reason, for staff only", hint: "They never see this." }
export const PUBLIC_MESSAGE = { label: "Message they will read", hint: "Shown in their app, word for word." }

export const ACTION_LABELS: Record<RestrictionKind, string> = { ban: "Ban", suspend: "Suspend", payout_hold: "Hold payouts" }
export const LIFT_LABELS: Record<RestrictionKind, string> = { ban: "Lift ban", suspend: "Lift suspension", payout_hold: "Release payouts" }

/** What an action does, and what goes on regardless. Read before anyone confirms. */
export function restrictionFacts(subject: AccountSubject, kind: RestrictionKind): { happens: string; keeps: string } {
  if (kind === "payout_hold") {
    return {
      happens: "No payout is sent to this driver until someone releases them. They aren't told, so contact them if they should know.",
      keeps: "They can still sign in and drive, and what they're owed still adds up.",
    }
  }
  if (subject === "org") {
    return {
      happens:
        "Nobody in the organization can start, change or pay for a campaign, upload files or invite people, and its campaigns in review can't be approved. They see your message in the app; no email is sent. It reaches every screen within a minute.",
      keeps: "Running campaigns keep running. Members can still read everything, write to support, ask for a refund, see receipts, download or delete their data, and leave.",
    }
  }
  const back = kind === "suspend" ? " It ends by itself on the day you choose." : ""
  if (subject === "driver") {
    return {
      happens: `They are signed out, and see only your message when they sign in again. No email is sent. It reaches every screen within a minute.${back} A driver with an open SOS stays signed in.`,
      keeps: "SOS always works. So do support, payout history, downloading their data and deleting their account. Payouts still go out: hold them separately if they shouldn't.",
    }
  }
  return {
    happens: `They are signed out, and see only your message when they sign in again. No email is sent. It reaches every screen within a minute.${back}`,
    keeps: "Support, receipts, refunds, downloading their data and deleting their account still work. Their organization and its running campaigns go on as before.",
  }
}

/** `deleted`: they have no sign-in account any more. */
export function liftFacts(subject: AccountSubject, kind: RestrictionKind, deleted = false): string {
  if (deleted) return kind === "ban" ? "They deleted their account, so this doesn't bring it back. If they sign up again, we no longer point out that they were banned." : "They deleted their account, so this doesn't bring it back."
  if (kind === "payout_hold") return "Payouts can be sent to this driver again. Nothing is sent by itself."
  return subject === "org"
    ? "The organization can work again within a minute. Campaigns in review can be approved again."
    : "They can use the app again within a minute, without signing up again."
}

/** "Suspended until 5 Jan 2027" */
export function restrictionLine(r: Pick<AccountRestrictionDto, "kind" | "endsAt">): string {
  if (r.kind === "ban") return "Banned"
  if (r.kind === "payout_hold") return "Payouts on hold"
  return r.endsAt ? `Suspended until ${formatDate(r.endsAt)}` : "Suspended until someone lifts it"
}

/** One already over, by its own end or by someone. */
export function pastRestrictionLine(r: AccountRestrictionDto): string {
  if (r.liftedAt) return `Lifted ${formatDate(r.liftedAt)}${r.liftedByEmail ? ` by ${r.liftedByEmail}` : ""}`
  return r.endsAt && !isRestrictionActive({ lifted_at: r.liftedAt, ends_at: r.endsAt }) ? `Ended ${formatDate(r.endsAt)}` : ""
}

export const stillSignedIn = (subject: AccountSubject) => ({
  title: "Blocked, still signed in",
  body: `The block works, but they may still be signed in somewhere. Their open app shows your message within a minute.${subject === "driver" ? " A driver with an open SOS stays signed in on purpose, to read our replies." : ""}`,
})

export const SIGN_IN_DOWN_HELP = "We can't reach the sign-in service, so we can't check names. Nothing was changed. If the ban can't wait, type the user id instead of the name."

/** On a campaign of a suspended organization. */
export const ORG_SUSPENDED_APPROVE = "This organization is suspended, so its campaigns can't be approved. Lift the suspension first."
export const ORG_SUSPENDED_APPROVE_ARTWORK = "This organization is suspended, so new artwork can't be approved. Reject it, or lift the suspension first."
export const ORG_SUSPENDED_UNAPPROVE = "This organization is suspended. If you undo the approval, you can't approve it again until the suspension is lifted."
