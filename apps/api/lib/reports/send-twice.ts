import type { Notice, SendSummary } from "@/lib/notifications/send-once"

/** Stop sending here: jobs are cut off at 300 seconds. What is left goes on the next run. */
export const SEND_FOR_MS = 240_000

/**
 * `sendNotices`, then once more for whatever failed. Loads the email code only when there is something to send, as
 * loading it holds up the process.
 */
export async function sendTwice(
  notices: Notice[],
  options: { stopAt: number; recheck: (chunk: Notice[]) => Promise<Notice[]> },
): Promise<SendSummary> {
  const none: SendSummary = { inbox: 0, push: 0, email: 0, skipped: 0, failed: 0, notReached: 0, emailsHeldNoUnsubscribeSecret: 0 }
  if (notices.length === 0) return none
  const { sendNotices } = await import("@/lib/notifications/send-once")
  const first = await sendNotices(notices, options)
  // Out of time: trying again would only count everyone as not reached.
  if (first.failed === 0 || Date.now() >= options.stopAt) return first
  const again = await sendNotices(notices, options)
  const fixed = again.inbox + again.push + again.email + again.skipped
  return {
    inbox: first.inbox + again.inbox,
    push: first.push + again.push,
    email: first.email + again.email,
    skipped: first.skipped + again.skipped,
    // One that just failed for the last time isn't tried again, so `again` doesn't count it.
    failed: Math.max(again.failed, first.failed - fixed, 0),
    notReached: first.notReached,
    emailsHeldNoUnsubscribeSecret: first.emailsHeldNoUnsubscribeSecret,
  }
}

/** "1 email", "2 emails" */
export const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** For `failedSteps`, which is what makes the job tell the team. */
export const lostMessages = (sent: SendSummary): string[] => [
  ...(sent.failed > 0 ? [`${counted(sent.failed, "message")} failed to send`] : []),
  ...(sent.notReached > 0 ? [`${counted(sent.notReached, "message")} not reached in time`] : []),
  ...(sent.emailsHeldNoUnsubscribeSecret > 0 ? [`${counted(sent.emailsHeldNoUnsubscribeSecret, "email")} held back (UNSUBSCRIBE_SECRET isn't set)`] : []),
]

/**
 * Keeps what was made for the current group (a campaign or an organization) and forgets the last one, so PDFs don't
 * pile up. Emails go one at a time, in order. A failure is never kept, or a retry would fail the same way.
 */
export function keepForGroup<T>() {
  let current = ""
  const made = new Map<string, Promise<T>>()
  return (group: string, version: string, make: () => Promise<T>): Promise<T> => {
    if (group !== current) {
      current = group
      made.clear()
    }
    const known = made.get(version)
    if (known) return known
    const fresh = make()
    made.set(version, fresh)
    fresh.catch(() => {
      if (made.get(version) === fresh) made.delete(version)
    })
    return fresh
  }
}
