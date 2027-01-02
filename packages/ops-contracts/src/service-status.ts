/**
 * Whether the phone apps can reach our API. `offline`: nothing answers, so it may be the phone's own connection.
 * `down`: something answered for the API and it wasn't the API working.
 */
export type ServiceState = "up" | "offline" | "down"

/** One failed request proves nothing, so a failure only asks for a check, and the check decides. */
const CHECK_TIMEOUT_MS = 10_000
/** A request cancelled sooner was dropped by the screen, someone typing on in a search. Later than this, it timed out. */
const TIMED_OUT_MS = 5_000
const WAITS_MS = [5_000, 10_000, 20_000, 40_000, 60_000, 120_000]

export const retryWait = (attempt: number, random = Math.random()) =>
  Math.round(WAITS_MS[Math.min(attempt, WAITS_MS.length - 1)]! * (0.85 + random * 0.3))

/**
 * What an answer says about the API. Our own errors are always JSON, including a 402 for a short balance. When the host
 * itself refuses (a suspended account is a plain-text 402) or the code crashes, they aren't.
 */
export function readAnswer(res: Pick<Response, "ok" | "status" | "headers">): "up" | "suspect" | null {
  if (res.headers.has("x-vercel-error")) return "suspect"
  const json = res.headers.get("content-type")?.includes("json") ?? false
  if (res.ok) return "up"
  // A 502 or 503 in JSON is our API saying that something else didn't answer, such as Paystack.
  if (res.status >= 500) return json && res.status !== 500 ? null : "suspect"
  if (!json) return res.status === 402 ? "suspect" : null
  return res.status === 401 || res.status === 429 ? null : "up"
}

let state: ServiceState = "up"
const listeners = new Set<() => void>()
export const serviceState = () => state
export function onServiceState(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
function setState(next: ServiceState) {
  if (state === next) return
  state = next
  for (const listener of listeners) listener()
}

type Watch = { check: () => void; now: () => void; answered: () => void }
let watch: Watch | null = null

/** A request failed in a way that could mean the API is out. Checks at once, unless a check is already on its way. */
export const suspectService = () => watch?.check()
/** Somebody is waiting: check now rather than at the next turn. */
export const checkServiceNow = () => watch?.now()

/**
 * Keeps checking, further and further apart, for as long as the API is out. `onBack` loads again what failed meanwhile.
 * One per app, from `ServiceWatcher` in mobile-ui.
 */
export function watchService({ healthUrl, onBack }: { healthUrl: string; onBack: () => Promise<unknown> }): { pause: () => void; resume: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let attempt = 0
  let again = false
  let paused = false
  let stopped = false

  const schedule = () => {
    clearTimeout(timer)
    timer = undefined
    if (stopped || paused) return
    timer = setTimeout(() => void run(), retryWait(attempt++))
  }

  async function run() {
    if (running || stopped) return
    clearTimeout(timer)
    timer = undefined
    running = true
    again = false
    const found = await readHealth(healthUrl)
    if (stopped) return
    // A phone that also loses its signal doesn't mean the API is back.
    if (!(found === "offline" && state === "down")) setState(found)
    if (found === "up") await onBack().catch(() => {})
    running = false
    // Something still fails although the API answers: try that again too, but ever less often.
    if (found !== "up" || again) schedule()
    else attempt = 0
  }

  const self: Watch = {
    check: () => {
      if (running) again = true
      else if (!timer && !paused) void run()
    },
    now: () => {
      paused = false
      attempt = 0
      void run()
    },
    answered: () => {
      if (state === "up") return
      setState("up")
      if (!running) void run()
    },
  }
  watch = self
  return {
    pause: () => {
      paused = true
      clearTimeout(timer)
      timer = undefined
    },
    /** Back on screen: whoever opens the app wants to know now. */
    resume: () => {
      paused = false
      if (state !== "up") self.now()
    },
    stop: () => {
      stopped = true
      clearTimeout(timer)
      if (watch === self) watch = null
      setState("up")
    },
  }
}

// shortcut: /v1/health doesn't read the database, so a database outage alone shows as failed cards without the banner.
// Have that route check the database when this matters.
async function readHealth(url: string): Promise<ServiceState> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" })
    if (readAnswer(res) === "suspect" || res.status >= 500) return "down"
    // A sign-in page for public Wi-Fi answers everything with a web page.
    return res.headers.get("content-type")?.includes("json") ? "up" : "offline"
  } catch {
    return "offline"
  } finally {
    clearTimeout(timer)
  }
}

/** `fetch` for our API from the phone apps. It behaves the same, and notices when the API seems to be out. */
export async function watchedFetch(url: string, init?: RequestInit): Promise<Response> {
  const startedAt = Date.now()
  try {
    const res = await fetch(url, init)
    const said = readAnswer(res)
    if (said === "suspect") suspectService()
    // Public answers can come from a cache in front of an API that is out.
    else if (said === "up" && !url.includes("/v1/public/")) watch?.answered()
    return res
  } catch (error) {
    if (!init?.signal?.aborted || Date.now() - startedAt >= TIMED_OUT_MS) suspectService()
    throw error
  }
}

/** When the API gave no reason of its own. */
export const noReasonGiven = (status: number) =>
  status === 402 || status >= 500 ? "Admobi isn't answering right now. Try again in a few minutes." : `Request failed (${status})`
