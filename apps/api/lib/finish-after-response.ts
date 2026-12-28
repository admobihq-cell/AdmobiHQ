import { after } from "next/server"

/**
 * Work that has started and that the response doesn't wait for. A bare `void promise` can be
 * frozen part-way on Vercel once the response is sent; `after` keeps the function alive for it.
 */
export function finishAfterResponse(work: Promise<unknown>): void {
  try {
    after(work)
  } catch {
    // No request scope (tests, scripts): the promise simply runs on.
  }
}
