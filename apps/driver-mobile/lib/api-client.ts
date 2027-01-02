import { noticeRefusal } from "@workspace/ops-contracts/account-gate"
import { noReasonGiven, watchedFetch } from "@workspace/ops-contracts/service-status"

import { EXPO_PUBLIC_API_URL } from "@/lib/env"

const API_URL = EXPO_PUBLIC_API_URL ?? "http://localhost:3003"

/** Android never gives up on a dead connection, and React Native has no AbortSignal.timeout(). */
function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  return watchedFetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
}

// Right after the app is foregrounded (cold start or resume from background),
// Android's radio/Wi-Fi is often still reconnecting — fetch throws a plain
// "Network request failed" (no response, nothing to retry on) in that window.
// One short-delay retry rides out that gap without masking real HTTP errors,
// which reject with a normal response and skip this path entirely.
//
// Only for requests that are safe to repeat: the first attempt may have reached
// the server and lost its answer, so repeating a support message posts it twice.
async function send(path: string, init: RequestInit, retry: boolean): Promise<Response> {
  const attempt = () => fetchWithTimeout(`${API_URL}${path}`, init)
  let res: Response
  try {
    res = await attempt().catch(async (error) => {
      if (!retry) throw error
      await new Promise((resolve) => setTimeout(resolve, 1000))
      return attempt()
    })
  } catch {
    throw new Error("We couldn't reach Admobi. Check your connection and try again.")
  }
  if (!res.ok) {
    // Screens show this message, so prefer the server's own explanation.
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null
    noticeRefusal(body)
    throw new Error(typeof body?.error === "string" ? body.error : res.status === 402 || res.status >= 500 ? noReasonGiven(res.status) : "Something went wrong. Please try again.")
  }
  return res
}

export async function postJson<T>(
  path: string,
  body: unknown,
  headers?: Record<string, string>,
  { retry = false } = {},
): Promise<T> {
  const res = await send(
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    },
    retry,
  )
  return (await res.json()) as T
}

export async function getJson<T>(path: string, headers?: Record<string, string>): Promise<T> {
  const res = await send(path, { headers }, true)
  return (await res.json()) as T
}

export async function patchJson<T>(
  path: string,
  body: unknown,
  headers?: Record<string, string>,
): Promise<T> {
  // Every PATCH here marks something read or saves one setting, so sending it twice changes nothing.
  const res = await send(
    path,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    },
    true,
  )
  return (await res.json()) as T
}
