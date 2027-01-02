import { suspectService, watchedFetch } from "./service-status"

/**
 * `fetch` for the phone apps, which gives up. Android never does on a dead connection, so a button would turn forever, and
 * React Native has no AbortSignal.timeout(). Not for sending files: those go straight to storage and take as long as they take.
 */
export async function fetchInTime(url: string, init: RequestInit = {}, ms = 45_000): Promise<Response> {
  const controller = new AbortController()
  const stop = () => controller.abort()
  const timer = setTimeout(stop, ms)
  if (init.signal?.aborted) stop()
  init.signal?.addEventListener("abort", stop)
  try {
    return await watchedFetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    // Stopped by whoever asked, so there is nobody to tell.
    if (init.signal?.aborted) throw error
    throw new Error("We couldn't reach Admobi. Check your connection and try again.", { cause: error })
  } finally {
    clearTimeout(timer)
    init.signal?.removeEventListener("abort", stop)
  }
}

/**
 * `fetchInTime` as the signed-in person. Their pass lasts a minute, so on a slow connection it can run out on the way. A
 * request refused for that did nothing, so it is safe to send once more with a new pass.
 */
export async function fetchSignedIn(
  getToken: (options?: { skipCache?: boolean }) => Promise<string | null>,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const send = (token: string | null) => {
    const headers = new Headers(init?.headers)
    if (token) headers.set("Authorization", `Bearer ${token}`)
    return fetchInTime(url, { ...init, headers })
  }
  const token = await getToken().catch((error: unknown) => {
    // Signing in needs a connection too, so this can be the first thing to fail without one.
    suspectService()
    throw error
  })
  const res = await send(token)
  if (res.status !== 401) return res
  const fresh = await getToken({ skipCache: true })
  return fresh ? send(fresh) : res
}
