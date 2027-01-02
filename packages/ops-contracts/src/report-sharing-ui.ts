import type { StatusTone } from "./analytics"
import { outcomeUnknown } from "./campaign-change-format"
import { shortTimestamp } from "./campaign-flight"
import {
  REPORT_KINDS,
  SHARE_LINK_DAYS,
  type ReportKind,
  type ReportSettingsDto,
  type ReportSettingsInput,
  type ReportShareLinkCreatedDto,
  type ReportShareLinkDto,
} from "./report-sharing"

/** Report links and report recipients, as customer-web and customer-mobile show them. */

// Plays

/** Null means that plays weren't counted when it was booked. That isn't 0. */
export const playsText = (plays: number | null): string => (plays === null ? "No count for this campaign" : plays.toLocaleString("en-KE"))

// Share links

/** A report without dates has nothing to show. The API refuses it too. */
export const canShareReport = (c: { status: string; startsOn: string | null; endsOn: string | null }): boolean =>
  c.status === "approved" && c.startsOn !== null && c.endsOn !== null

export const SHARE_INTRO = `Anyone with a link can see this report without signing in. It shows no money. A link works for ${SHARE_LINK_DAYS} days, and you can cancel it before that.`
export const COPY_NOW = "Copy it now. You can't see this address again after you leave this page."
export const CANCEL_QUESTION = {
  title: "Cancel this link?",
  body: "People who have it won't be able to open the report any more. You can't undo this, but you can make a new link.",
  confirm: "Cancel the link",
  keep: "Keep it",
}

export type ShareLinkRow = { id: number; title: string; detail: string; label: string; tone: StatusTone; active: boolean }

/** Working links first, each group newest first as the API sends them. None opens while the organization is suspended. */
export function shareLinkRows(links: readonly ReportShareLinkDto[], now: Date = new Date(), { suspended = false } = {}): ShareLinkRow[] {
  const rows = links.map((l): ShareLinkRow => {
    const title = `Made ${l.createdByName ? `by ${l.createdByName} ` : ""}on ${shortTimestamp(l.createdAt)}`
    if (l.revokedAt) return { id: l.id, title, detail: `Cancelled on ${shortTimestamp(l.revokedAt)}`, label: "Cancelled", tone: "neutral", active: false }
    if (new Date(l.expiresAt) <= now) return { id: l.id, title, detail: `Ended on ${shortTimestamp(l.expiresAt)}`, label: "Ended", tone: "neutral", active: false }
    if (suspended) {
      return { id: l.id, title, detail: `Opens again when the suspension is over. Ends on ${shortTimestamp(l.expiresAt)}`, label: "Paused", tone: "warning", active: true }
    }
    return { id: l.id, title, detail: `Works until ${shortTimestamp(l.expiresAt)}`, label: "Works", tone: "good", active: true }
  })
  return [...rows.filter((r) => r.active), ...rows.filter((r) => !r.active)]
}

export type ReportSharingState = {
  status: "loading" | "error" | "ready"
  links: ReportShareLinkDto[]
  /** The last link made here. Its address exists nowhere else. */
  made: { id: number; url: string } | null
  /** A link is being made. */
  busy: boolean
  cancelling: number | null
  /** We can't tell if a link was made, so no other can be until the list is read. */
  unsure: boolean
  problem: string | null
}

type Api = {
  list: () => Promise<ReportShareLinkDto[]>
  make: () => Promise<ReportShareLinkCreatedDto>
  cancel: (id: number) => Promise<unknown>
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.")

/** The links of one campaign's report. A second press while one is being made does nothing. */
export function createReportSharing(api: Api) {
  let state: ReportSharingState = { status: "loading", links: [], made: null, busy: false, cancelling: null, unsure: false, problem: null }
  const listeners = new Set<() => void>()
  /** What was there before the link we lost the answer about. */
  let before = new Set<number>()
  /** When the list we show was asked for. An answer asked for before that is out of date. */
  let asked = 0
  let shown = 0
  const update = (change: Partial<ReportSharingState>) => {
    state = { ...state, ...change }
    for (const listener of listeners) listener()
  }

  async function readLinks(): Promise<ReportShareLinkDto[]> {
    const mine = ++asked
    const links = await api.list()
    if (mine < shown) return state.links
    shown = mine
    const made = links.find((l) => l.id === state.made?.id)
    update({ links, ...(made && (made.revokedAt || new Date(made.expiresAt) <= new Date()) ? { made: null } : {}) })
    return links
  }

  /** What we just did here is newer than any list still on its way. */
  function changeLinks(links: ReportShareLinkDto[]) {
    shown = ++asked
    update({ links })
  }

  async function lookForLostLink() {
    try {
      const found = (await readLinks()).some((l) => !before.has(l.id))
      update({
        unsure: false,
        problem: found
          ? "We lost the connection. A link was made, but we can't show its address. Cancel it in the list and make another."
          : "We lost the connection, and no link was made. Try again.",
      })
    } catch {
      update({ unsure: true, problem: "We lost the connection, so we don't know if a link was made. Check again before you make another." })
    }
  }

  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    load: async () => {
      update({ status: state.status === "ready" ? "ready" : "loading" })
      try {
        await readLinks()
        update({ status: "ready" })
      } catch {
        if (state.status !== "ready") update({ status: "error" })
      }
    },
    make: async () => {
      if (state.busy || state.unsure || state.status !== "ready") return
      update({ busy: true, problem: null })
      before = new Set(state.links.map((l) => l.id))
      try {
        const { url, ...link } = await api.make()
        changeLinks([link, ...state.links.filter((l) => l.id !== link.id)])
        update({ made: { id: link.id, url } })
      } catch (error) {
        if (outcomeUnknown(error)) await lookForLostLink()
        else update({ problem: messageOf(error) })
      }
      update({ busy: false })
    },
    checkAgain: async () => {
      if (state.busy) return
      update({ busy: true })
      await lookForLostLink()
      update({ busy: false })
    },
    /** True when the link doesn't work any more. */
    cancel: async (id: number): Promise<boolean> => {
      if (state.cancelling !== null) return false
      update({ cancelling: id, problem: null })
      let done = false
      try {
        await api.cancel(id)
        done = true
        changeLinks(state.links.map((l) => (l.id === id ? { ...l, revokedAt: new Date().toISOString() } : l)))
      } catch (error) {
        try {
          done = Boolean((await readLinks()).find((l) => l.id === id)?.revokedAt)
          update({ problem: done ? null : outcomeUnknown(error) ? "The link isn't cancelled, so it still works. Try again." : messageOf(error) })
        } catch {
          update({ problem: outcomeUnknown(error) ? "We lost the connection, so we don't know if the link is cancelled. Try again." : messageOf(error) })
        }
      }
      update({ cancelling: null, ...(done && state.made?.id === id ? { made: null } : {}) })
      return done
    },
    clearProblem: () => {
      if (!state.unsure && state.problem) update({ problem: null })
    },
  }
}
export type ReportSharing = ReturnType<typeof createReportSharing>

// Who gets the reports

export const REPORT_KIND_LABELS: Record<ReportKind, { label: string; about: string }> = {
  monthly: { label: "Monthly report", about: "Early each month, about the month before." },
  campaign: { label: "Campaign report", about: "The day after a campaign ends." },
}
export const RECIPIENTS_INTRO = "We email these to people on your team. Each person can still turn off their own in their notification settings."
export const RECIPIENTS_DEFAULT = "You haven't chosen yet, so the owner and admins get both."

/** What to start from: the saved lists, without people who have left since. `savedAt` goes with them until they're saved. */
export function recipientChoices({ monthly, campaign, savedAt, members }: Omit<ReportSettingsDto, "savedAt"> & Pick<ReportSettingsInput, "savedAt">): ReportSettingsInput {
  const here = new Set(members.map((m) => m.clerkUserId))
  return { monthly: monthly.filter((id) => here.has(id)), campaign: campaign.filter((id) => here.has(id)), savedAt }
}

export function toggleRecipient(choices: ReportSettingsInput, kind: ReportKind, clerkUserId: string): ReportSettingsInput {
  const list = choices[kind]
  return { ...choices, [kind]: list.includes(clerkUserId) ? list.filter((id) => id !== clerkUserId) : [...list, clerkUserId] }
}

export type RecipientsResult =
  | { outcome: "saved"; settings: ReportSettingsDto }
  /** `settings`: as they are now, when they could be read. `changed`: someone saved others first, so show those. */
  | { outcome: "not_saved"; settings: ReportSettingsDto | undefined; message: string; changed?: true }
  | { outcome: "unknown"; message: string }

const sameChoices = (a: ReportSettingsInput, b: ReportSettingsInput) =>
  REPORT_KINDS.every((kind) => a[kind].length === b[kind].length && a[kind].every((id) => b[kind].includes(id)))

/** Saves the lists. When the answer is lost it reads them again, to see if they were saved. `onlyCheck` does just that. */
export async function saveRecipients(
  api: { save: (choices: ReportSettingsInput) => Promise<ReportSettingsDto>; read: () => Promise<ReportSettingsDto> },
  choices: ReportSettingsInput,
  { onlyCheck = false } = {},
): Promise<RecipientsResult> {
  let refusal: unknown = null
  if (!onlyCheck) {
    try {
      return { outcome: "saved", settings: await api.save(choices) }
    } catch (error) {
      if (!outcomeUnknown(error)) refusal = error
    }
  }
  const settings = await api.read().catch(() => undefined)
  const same = settings?.configured && sameChoices(recipientChoices(settings), recipientChoices({ ...settings, ...choices }))
  const conflict = (refusal as { status?: number } | null)?.status === 409
  // Refused because of their own first try, whose answer was lost.
  if (conflict && settings && same) return { outcome: "saved", settings }
  if (refusal) return { outcome: "not_saved", settings, message: `That wasn't saved. ${messageOf(refusal)}`, ...(conflict && settings ? { changed: true } : {}) }
  if (!settings) return { outcome: "unknown", message: "We don't know if that was saved." }
  return same ? { outcome: "saved", settings } : { outcome: "not_saved", settings, message: "That wasn't saved. Try again." }
}

export const memberName = (m: ReportSettingsDto["members"][number]) => m.name ?? m.email ?? "Team member"
export const NO_MONEY_COPY = "Their copy shows no money, because their role can't see billing."
export const nobodyGets = (kind: ReportKind) => `Nobody gets the ${REPORT_KIND_LABELS[kind].label.toLowerCase()}.`
