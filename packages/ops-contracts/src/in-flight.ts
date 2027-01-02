/**
 * A synchronous "one at a time" latch for buttons that move money (Refund, Record, Send payouts).
 *
 * `disabled={isPending}` is not enough on its own: a mutation's pending flag only changes on the next
 * render, so two quick taps can both reach `mutate`, and refunds carry no idempotency key. Call
 * `tryStart()` first thing in the handler and return if it says no; call `finish()` when the request
 * settles, whichever way it went.
 */
export function createInFlightGuard(): { tryStart: () => boolean; finish: () => void } {
  let busy = false
  return {
    tryStart: () => {
      if (busy) return false
      busy = true
      return true
    },
    finish: () => {
      busy = false
    },
  }
}

/**
 * For a button that replaces the one just tapped: a quick second tap lands on it. Call `opened()` when it appears, and
 * return from its handler when `ignore()` says so. Every ignored tap starts the wait again, so someone who keeps
 * tapping has to pause first.
 */
export function createSecondTapGuard(waitMs: number): { opened: () => void; ignore: () => boolean } {
  let last = 0
  return {
    opened: () => {
      last = Date.now()
    },
    ignore: () => {
      if (Date.now() - last >= waitMs) return false
      last = Date.now()
      return true
    },
  }
}
