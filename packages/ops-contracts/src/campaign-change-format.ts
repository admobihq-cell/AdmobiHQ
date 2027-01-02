import { nairobiDay, type StatusTone } from "./analytics"
import { DEFAULT_SLOT_SECONDS } from "./area-slots"
import { CAMPAIGN_COPY_MODES, type CampaignCopyMode, type LinkedCampaignDto } from "./campaign-copies"
import { flightRange, shortTimestamp } from "./campaign-flight"
import { checkCreativeForFormat, panelForCreative } from "./creative-specs"
import {
  CREATIVE_CHANGE_LABELS,
  OPEN_CREATIVE_CHANGE_STATUSES,
  OPS_CREATIVE_CHANGE_LABELS,
  type CreativeChangeDto,
  type CreativeChangeStatus,
} from "./creative-changes"
import type { CampaignFormat } from "./enums"
import { formatKes } from "./format"
import { moneyOutcomeUnknown } from "./payout-ui"
import { PHASE_LABEL } from "./report-format"
import type { CampaignDto } from "./types"

/** What the web and phone apps say about new artwork on an approved campaign, and about copies of a campaign. */

type Sized = { width: number | null; height: number | null }

/**
 * A quick second press lands on whatever opened under the finger, so a button that sends something ignores presses
 * for this long after its step opened.
 */
export const SECOND_PRESS_MS = 700

// When it goes wrong

/** How far reading things again is, after a request that got no answer. */
export type SendCheck = "checking" | "checked" | "unchecked"

/**
 * Reads again after a lost connection. The request can still be running on the server then, so when what it does isn't
 * there yet this waits a few seconds and reads once more before anyone is told.
 */
export async function readUntilSeen<T>(read: () => Promise<T>, seen: (value: T) => boolean): Promise<T> {
  const first = await read()
  if (seen(first)) return first
  await new Promise((resolve) => setTimeout(resolve, 4_000))
  return read()
}

/** Marks an error from before the request that changes something, such as a failed upload: nothing was sent. */
export function notSent(error: unknown): Error {
  return Object.assign(error instanceof Error ? error : new Error("Something went wrong"), { notSent: true })
}

/** No answer, or one that says nothing: the API saves first and tells people after, so a server error can follow a save. */
export function outcomeUnknown(error: unknown): boolean {
  const { status, notSent } = (error ?? {}) as { status?: number; notSent?: boolean }
  return !notSent && moneyOutcomeUnknown(status ?? null)
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong")

/** `found`: on the campaign as it was last read, the open change after sending, or the one they withdrew. */
export function artworkProblem(error: unknown, action: "send" | "withdraw", check: SendCheck, found: CreativeChangeDto | null): string {
  const { status, name, notSent } = (error ?? {}) as { status?: number; name?: string; notSent?: boolean }
  if (notSent) {
    const noReason = error instanceof TypeError || name === "AbortError" || name === "TimeoutError" || (status !== undefined && status >= 500)
    return noReason ? "The upload didn't finish, so nothing was sent. Check your connection and try again." : messageOf(error)
  }
  if (!outcomeUnknown(error)) return messageOf(error)
  if (check === "checking") return "We lost the connection. We're checking the campaign now."
  if (check === "unchecked") return "We lost the connection and couldn't check the campaign yet. Check again before you try a second time."
  if (action === "send") {
    return found
      ? "We lost the connection for a moment, but your new artwork arrived."
      : "We lost the connection, and we don't see your new artwork yet. You can send it again."
  }
  if (!found) return "We lost the connection for a moment. The new artwork isn't waiting any more."
  switch (found.status) {
    case "loaded":
      return "We lost the connection for a moment. The new artwork is already on the screens, so it can't be withdrawn."
    case "rejected":
      return "We lost the connection for a moment. Our team had already rejected the new artwork, so there is nothing to withdraw."
    case "cancelled":
      // Without a reason they withdrew it themselves.
      return found.review_reason
        ? "We lost the connection for a moment. The new artwork was already closed, so there is nothing to withdraw."
        : "We lost the connection for a moment, but the new artwork is withdrawn."
    default:
      return "We lost the connection, and we don't see it withdrawn yet. You can try again."
  }
}

/** `message` is the app's own wording of the error, used when the API did answer. */
export function opsArtworkProblem(error: unknown, message: string, check: SendCheck): string {
  if (!outcomeUnknown(error)) return message
  if (check === "checking") return "We lost the connection. We're checking the campaign now."
  if (check === "unchecked") return "We lost the connection and couldn't check the campaign yet. Check again before you go on."
  return "We lost the connection, so we checked the campaign again. This is where it stands now."
}

/** `found`: drafts that may be the copy, from `sameNameDrafts`. */
export function copyProblem(error: unknown, mode: CampaignCopyMode, check: SendCheck, found: number): string {
  if (!outcomeUnknown(error)) return messageOf(error)
  // The API hands back the open draft of a linked kind, so a second press can't make two.
  if (mode !== "duplicate") return "We lost the connection, so we don't know if the draft was made. You can try again: if it was made, we'll open it."
  if (check === "checking") return "We lost the connection, so we don't know if the copy was made. We're checking your campaigns now."
  if (check === "unchecked") return "We lost the connection, so we don't know if the copy was made. Check your campaigns before you make another."
  return found > 0
    ? "We lost the connection. You have a draft with the same name. Open it to see if it's the copy."
    : "We lost the connection, and we don't see a copy in your campaigns yet. You can try again."
}

// New artwork

const isOpen = (status: CreativeChangeStatus) => (OPEN_CREATIVE_CHANGE_STATUSES as readonly string[]).includes(status)

export function openChangeOf(campaign: Pick<CampaignDto, "creative_changes">): CreativeChangeDto | null {
  return campaign.creative_changes?.find((c) => isOpen(c.status)) ?? null
}

/** The API checks the same things again. */
export function canReplaceArtwork(
  campaign: Pick<CampaignDto, "status" | "ends_on" | "creative_changes">,
  today: string = nairobiDay(new Date()),
): boolean {
  return campaign.status === "approved" && (campaign.ends_on == null || campaign.ends_on >= today) && !openChangeOf(campaign)
}

/** The shape a new file must have: the panel the old one is made for, or the campaign's format when we can't tell. */
export function panelToReplace(campaign: { format: string }, old: Sized): CampaignFormat {
  return panelForCreative(old) ?? (campaign.format as CampaignFormat)
}

/** The API's own tolerance: files are often a few frames over. */
const LENGTH_SLACK_SECONDS = 0.5

/** Why this file can't be sent, found before a long upload. What can't be measured here is left to the API. */
export function newArtworkProblem(
  campaign: { format: string; slot_seconds: number | null },
  old: Sized,
  file: Sized & { durationSeconds: number | null },
): string | null {
  const panel = panelToReplace(campaign, old)
  if (file.width && file.height) {
    const check = checkCreativeForFormat(panel, file.width, file.height)
    if (!check.ok) return check.message ?? "This file doesn't have the right shape."
  }
  const paid = campaign.slot_seconds ?? DEFAULT_SLOT_SECONDS
  if (panel === "delivery_bike" || file.durationSeconds == null || file.durationSeconds <= paid + LENGTH_SLACK_SECONDS) return null
  return `This video is ${Number(file.durationSeconds.toFixed(1))} seconds long, and this campaign's ads are ${paid} seconds. Use a shorter video.`
}

/** What to read before sending new artwork. */
export function replaceArtworkNotes(campaign: CampaignDto, oldName: string): string[] {
  const linked = Boolean(campaign.continues) || Boolean(campaign.continued_by?.length)
  return [
    `New artwork isn't on the screens until we've approved it and loaded it. Until then, ${staysOn(campaign, oldName)}.`,
    ...(linked ? ["Campaigns linked to this one keep their own artwork."] : []),
  ]
}

/** "Videos up to 10 seconds", or null for bikes, which are paid by the day. */
export function videoLimitNote(campaign: Pick<CampaignDto, "format" | "slot_seconds">, old: Sized): string | null {
  return panelToReplace(campaign, old) === "delivery_bike" ? null : `Videos up to ${campaign.slot_seconds ?? DEFAULT_SLOT_SECONDS} seconds`
}

const staysOn = (campaign: Pick<CampaignDto, "flight_phase">, oldName: string) =>
  campaign.flight_phase === "live" ? `"${oldName}" keeps playing` : `"${oldName}" stays on this campaign`

const ENDED = "The campaign ended before this artwork went on the screens."

export type ArtworkState = {
  change: CreativeChangeDto
  label: string
  tone: StatusTone
  detail: string
  /** Our team's own words. Show them as written. */
  reason: string | null
  /** It can still be withdrawn. */
  open: boolean
}

type WithChanges = Pick<CampaignDto, "status" | "flight_phase" | "creative_changes">

/** Where the latest artwork change stands, for the advertiser. Null when there is nothing to tell. */
export function customerArtworkState(campaign: WithChanges): ArtworkState | null {
  const change = openChangeOf(campaign) ?? campaign.creative_changes?.[0]
  if (!change) return null
  // Being edited again, or withdrawn: only a change we closed along with it is still news.
  if (campaign.status !== "approved" && change.status !== "cancelled") return null
  const base = { change, label: CREATIVE_CHANGE_LABELS[change.status], reason: null, open: false }
  const { old_name: old, new_name: next } = change
  const live = campaign.flight_phase === "live"

  if (isOpen(change.status) && campaign.flight_phase === "completed") {
    return { ...base, label: "Not loaded", tone: "neutral", detail: ENDED }
  }
  switch (change.status) {
    case "pending":
      return { ...base, tone: "warning", open: true, detail: `"${next}" isn't on the screens yet. We're checking it. ${capital(staysOn(campaign, old))} until we've approved and loaded the new one.` }
    case "approved":
      return { ...base, tone: "warning", open: true, detail: `"${next}" is approved, but it isn't on the screens yet. ${capital(staysOn(campaign, old))} until we've loaded the new one.` }
    case "loaded":
      return {
        ...base,
        label: live ? base.label : "Loaded",
        tone: "good",
        detail: `"${next}" replaced "${old}"${change.loaded_at ? ` on ${shortTimestamp(change.loaded_at)}` : ""}.`,
      }
    case "rejected":
      return { ...base, tone: "serious", reason: change.review_reason, detail: `"${next}" won't be used.${live ? ` "${old}" keeps playing.` : ""}` }
    case "cancelled":
      // Without a reason they withdrew it themselves.
      return change.review_reason ? { ...base, tone: "neutral", reason: change.review_reason, detail: `"${next}" wasn't used.` } : null
  }
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export type OpsArtworkState = Omit<ArtworkState, "open"> & { /** What ops can do now. */ step: "review" | "load" | null }

/** Where the latest artwork change stands, for ops. */
export function opsArtworkState(campaign: WithChanges): OpsArtworkState | null {
  const change = openChangeOf(campaign) ?? campaign.creative_changes?.[0]
  if (!change) return null
  const base = { change, label: OPS_CREATIVE_CHANGE_LABELS[change.status], reason: null, step: null }
  const { old_name: old, new_name: next } = change

  if (isOpen(change.status) && (campaign.status !== "approved" || campaign.flight_phase === "completed")) {
    return { ...base, label: "Not loaded", tone: "neutral", detail: campaign.status === "approved" ? ENDED : "The campaign was stopped before this artwork went on the screens." }
  }
  switch (change.status) {
    case "pending":
      return { ...base, tone: "warning", step: "review", detail: `"${next}" would replace "${old}". The old artwork stays on the screens until the new one is approved and loaded.` }
    case "approved":
      return { ...base, tone: "warning", step: "load", detail: `Load "${next}" on the screens in place of "${old}", then mark it as loaded. Until then the old artwork stays on.` }
    case "loaded":
      return { ...base, tone: "good", detail: `"${next}" replaced "${old}"${change.loaded_at ? ` on ${shortTimestamp(change.loaded_at)}` : ""}.` }
    case "rejected":
      return { ...base, tone: "serious", reason: change.review_reason, detail: `"${next}" won't be used. Keep "${old}".` }
    case "cancelled":
      return change.review_reason
        ? { ...base, tone: "neutral", reason: change.review_reason, detail: `"${next}" wasn't used.` }
        : { ...base, tone: "neutral", detail: `The advertiser withdrew "${next}". Keep "${old}" on the screens.` }
  }
}

/** What ops was looking at: the change and what it was waiting for. */
export type ArtworkOnScreen = { changeId: number; name: string; step: OpsArtworkState["step"] }

/**
 * What to tell ops when the artwork on the page moved on under them, so a decision about one file never lands on the
 * next. Null when nothing moved, or nothing they were doing is affected. `stepOpen`: they had a question open.
 */
export function artworkMoved(was: ArtworkOnScreen, now: OpsArtworkState | null, stepOpen: boolean): string | null {
  if (was.step === null) return null
  if (now && now.change.id !== was.changeId) {
    return `"${was.name}" isn't waiting any more. "${now.change.new_name}" was sent after it. Check the new one before you decide.`
  }
  if (!stepOpen || now?.step === was.step) return null
  return `"${was.name}" moved on while you were deciding, so this step closed.`
}

/** Why the Replace step closed by itself on the advertiser's screen. */
export function replaceClosed(campaign: Pick<CampaignDto, "creative_changes">): string {
  return openChangeOf(campaign)
    ? "New artwork is already waiting on this campaign, so the step you had open closed."
    : "Artwork on this campaign can't be replaced any more, so the step you had open closed."
}

/** Why the Withdraw question closed by itself. */
export const withdrawClosed = (name: string) => `"${name}" can't be withdrawn any more, so the question closed.`

/** Asked before ops marks new artwork as loaded, which can't be undone. */
export const LOADED_QUESTION = "Only say yes once the new artwork is playing on the screens. It replaces the old one on this campaign, and the advertiser is told."

// Copies

/** The mode in a `?copy=` link, such as "Run it again" in an email. It only opens the step: it never makes a copy. */
export function requestedCopyMode(value: string | string[] | null | undefined): CampaignCopyMode | null {
  const first = Array.isArray(value) ? value[0] : value
  return CAMPAIGN_COPY_MODES.find((mode) => mode === first) ?? null
}

/** One line under each button on the campaign page. */
export const COPY_HINTS: Record<CampaignCopyMode, string> = {
  duplicate: "Run it again on new dates, with the same settings and artwork.",
  extend: "Keep it going after its last day.",
  add_budget: "Book more plays on the days that are left.",
}

const COPY_STEPS: Record<CampaignCopyMode, { title: string; body: string; confirm: string }> = {
  duplicate: {
    title: "Duplicate this campaign?",
    body: "We'll make a new draft with the same settings and artwork. You pick the dates.",
    confirm: "Make the copy",
  },
  extend: {
    title: "Extend this campaign?",
    body: "We'll make a linked draft that starts the day after this campaign and any linked to it end. You pick the last day. This campaign doesn't change.",
    confirm: "Make the extension",
  },
  add_budget: {
    title: "Add budget to this campaign?",
    body: "We'll make a linked draft for the days that are left, and you set its budget. This campaign keeps its own budget and space. The days you wait are days lost, so send it soon.",
    confirm: "Make the draft",
  },
}

/** The question before a copy is made. `canPay`: the `campaigns:submit` permission. */
export function copyStep(mode: CampaignCopyMode, canPay: boolean): { title: string; body: string[]; confirm: string } {
  const { title, body, confirm } = COPY_STEPS[mode]
  return {
    title,
    body: [
      body,
      canPay
        ? "It's paid for and reviewed like any new campaign. Nothing is charged now."
        : "You can make the draft, but your role can't pay for it. An admin needs to pay and send it for review.",
    ],
    confirm,
  }
}

/** Drafts that may be the copy whose answer was lost: same name, made after the original. Newest first. `before`: the
 * campaigns that were there before it was sent, such as an older copy. */
export function sameNameDrafts<T extends Pick<CampaignDto, "id" | "name" | "status">>(
  campaigns: T[],
  source: Pick<CampaignDto, "id" | "name">,
  before: ReadonlySet<number> = new Set(),
): T[] {
  return campaigns.filter((c) => c.status === "draft" && c.name === source.name && c.id > source.id && !before.has(c.id)).sort((a, b) => b.id - a.id).slice(0, 3)
}

// Linked campaigns

export type LinkedRow = { id: number; name: string; detail: string }

/** The campaign this one came from, and the ones that came from it. */
export function linkedCampaignRows(campaign: Pick<CampaignDto, "continues" | "continued_by">): LinkedRow[] {
  const { continues, continued_by = [] } = campaign
  return [
    ...(continues ? [{ id: continues.id, name: continues.name, detail: continues.mode === "extend" ? "This campaign extends it" : "This campaign adds budget to it" }] : []),
    ...continued_by.map((c) => ({
      id: c.id,
      name: c.name,
      detail: `Linked to this one · ${c.phase === "unscheduled" ? "Not approved yet" : PHASE_LABEL[c.phase]}`,
    })),
  ]
}

/** Shown to ops with the list, because nothing stops a linked campaign when the original stops. */
export const LINKED_KEEP_RUNNING = "Each one is paid for and runs by itself. Stopping this campaign doesn't stop them."

/** For ops: the original was withdrawn or unapproved, and this one goes on. */
export function originalStoppedWarning(
  campaign: Pick<CampaignDto, "status" | "flight_phase" | "continues">,
): { title: string; detail: string } | null {
  const { continues, status, flight_phase } = campaign
  if (!continues || continues.status === "approved") return null
  const running = status === "approved" && flight_phase !== "completed"
  if (!running && status !== "submitted") return null
  return {
    title: continues.status === "cancelled" ? "The original campaign was withdrawn" : "The original campaign isn't approved any more",
    detail: `This one ${continues.mode === "extend" ? "extends" : "adds budget to"} "${continues.name}". ${
      running
        ? "It doesn't stop by itself. Ask the advertiser if it should still run."
        : "Ask the advertiser if they still want it before you approve."
    }`,
  }
}

/** One linked campaign in a report, in a line. Plays and money only when the API sent them. */
export function linkedCampaignFacts(c: LinkedCampaignDto): string {
  return [
    flightRange(c.startsOn, c.endsOn),
    c.playsBooked === null ? null : `${c.playsBooked.toLocaleString("en-KE")} plays booked`,
    c.spentKes === null ? null : `${formatKes(c.spentKes)} spent`,
  ]
    .filter(Boolean)
    .join(" · ")
}

export const LINKED_REPORT_NOTE =
  "Extensions and added budget, over their whole run. Reach isn't added up, because the same people can see more than one of them."
