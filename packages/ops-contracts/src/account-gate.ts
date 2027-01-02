import { ACCOUNT_RESTRICTED_CODE, type AccountRestrictionNotice, type AccountStatusDto } from "./account-controls"
import { formatDate } from "./format"

/** How the advertiser and driver apps find out that someone is banned or suspended, and what they say about it. */

const hasEnded = (notice: AccountRestrictionNotice, now: number) => notice.endsAt !== null && Date.parse(notice.endsAt) <= now

/** The notice in a refused answer, or null for every other error: a missing permission is a 403 too. */
export function restrictionIn(body: unknown): AccountRestrictionNotice | null {
  const { code, restriction } = (body ?? {}) as { code?: unknown; restriction?: AccountRestrictionNotice }
  return code === ACCOUNT_RESTRICTED_CODE && restriction ? restriction : null
}

const listeners = new Set<(notice: AccountRestrictionNotice) => void>()

/** Every client calls this with the body of an answer that wasn't OK. */
export function noticeRefusal(body: unknown): void {
  const notice = restrictionIn(body)
  if (notice) for (const tell of listeners) tell(notice)
}

const POLL_MS = 60_000
/** Servers hear of a change within a minute of each other, so one may refuse what another still allows. */
const DISAGREE_MS = 30_000
const FRESH_MS = 30_000
/** The longest wait a timer can hold is about 24 days. */
const MAX_WAIT_MS = 86_400_000

export type AccountWatcher = {
  get: () => AccountRestrictionNotice | null
  subscribe: (onChange: () => void) => () => void
  /** Reads the status again, even if it was just read. */
  check: () => Promise<void>
  /** For when the app comes back to the front: does nothing if the answer is recent. */
  wake: () => void
  stop: () => void
}

/**
 * Keeps track of whether the signed-in person is restricted. Only an answer that says so counts: when the status can't be
 * read nobody is locked out, and what was last known stays. `onLifted` runs once when a restriction is gone.
 */
export function watchAccount({ read, onLifted }: { read: () => Promise<AccountStatusDto>; onLifted: () => void }): AccountWatcher {
  let current: AccountRestrictionNotice | null = null
  let refusal: AccountRestrictionNotice | null = null
  let running: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let readAt = 0
  let stopped = false
  const subscribers = new Set<() => void>()

  const wait = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(() => void check(), Math.min(ms, MAX_WAIT_MS))
  }
  const set = (next: AccountRestrictionNotice | null) => {
    const before = current
    current = next
    if (JSON.stringify(before) !== JSON.stringify(next)) for (const tell of subscribers) tell()
    if (before && !next) onLifted()
  }
  const run = async () => {
    refusal = null
    let answer: AccountRestrictionNotice | null | undefined
    try {
      answer = (await read()).restriction
      readAt = Date.now()
    } catch {
      // No answer says nothing about the account.
    }
    if (stopped) return
    const refused = refusal as AccountRestrictionNotice | null
    // What the server just said counts, whatever this device's clock thinks. The clock decides only when there was no answer.
    const known = current && !hasEnded(current, Date.now()) ? current : null
    set(answer === undefined ? (refused ?? known) : answer)
    clearTimeout(timer)
    if (current) {
      const left = current.endsAt ? Date.parse(current.endsAt) - Date.now() : POLL_MS
      wait(left > 0 ? Math.min(POLL_MS, Math.max(1_000, left)) : POLL_MS)
    }
    else if (refused) wait(DISAGREE_MS)
  }
  function check() {
    running ??= run().finally(() => {
      running = null
    })
    return running
  }
  const onRefused = (notice: AccountRestrictionNotice) => {
    // Screens behind the wall keep asking. The timer already reads the status again.
    if (current && Date.now() - readAt < FRESH_MS) return
    const reading = check()
    // After `check`: starting a read forgets the refusal before it.
    refusal = notice
    void reading
  }
  listeners.add(onRefused)
  void check()

  return {
    get: () => current,
    subscribe: (onChange) => {
      subscribers.add(onChange)
      return () => subscribers.delete(onChange)
    },
    check,
    wake: () => {
      if (Date.now() - readAt >= FRESH_MS) void check()
    },
    stop: () => {
      stopped = true
      clearTimeout(timer)
      listeners.delete(onRefused)
    },
  }
}

/* ---- Words ---- */

export type GateApp = "customer" | "driver"

export type GateCopy = {
  title: string
  /** Who is blocked, and until when. */
  who: string
  /** What goes on, and what they can still do. */
  keeps: string[]
}

export function gateCopy(notice: AccountRestrictionNotice, app: GateApp): GateCopy {
  const org = notice.scope === "org"
  const subject = org ? "your organization" : "your account"
  const until = notice.endsAt ? ` ${org ? "It opens" : "You can use it"} again on ${formatDate(notice.endsAt)}.` : ""
  const who = `Admobi has ${notice.kind === "ban" ? "blocked" : "suspended"} ${subject}.${until}`
  if (app === "driver") {
    return {
      title: "Your account is restricted",
      who,
      keeps: ["SOS always works. Use it if you need help on the road.", "You can still write to support, see your payouts, and download your data or delete your account."],
    }
  }
  if (org) {
    return {
      title: "Your organization is suspended",
      who,
      keeps: [
        "Campaigns that are already running keep running.",
        "Nobody in it can start, change or pay for a campaign, upload files or invite people for now.",
        "You can still see your campaigns and receipts, write to support, ask for a refund, or leave the organization.",
      ],
    }
  }
  return {
    title: "Your account is restricted",
    who,
    keeps: ["Campaigns that are already running keep running.", "You can still write to support, see your receipts, ask for a refund, and download your data or delete your account."],
  }
}

/** Beside a button that's turned off. */
export const blockedReason = (notice: AccountRestrictionNotice): string =>
  `${notice.scope === "org" ? "Your organization" : "Your account"} is ${notice.kind === "ban" ? "blocked" : "suspended"}, so this is turned off for now.`

/** `open`: paths that stay reachable, each with everything below it. */
export const isOpenPath = (pathname: string, open: readonly string[]): boolean =>
  open.some((path) => pathname === path || pathname.startsWith(`${path}/`))
