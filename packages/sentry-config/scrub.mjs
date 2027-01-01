/**
 * Some links are their own password: whoever has the address of a report, feedback, unsubscribe, booking or invitation
 * link can use it. This takes that part out of everything we send to Sentry. Ids that are only digits stay readable.
 */
/** An address inside another is escaped, and %2F becomes %252F when that happens twice. */
const SLASH = "(?:/|%(?:25)*2F)"
/** One path segment, which may sit inside an escaped address. */
const SEGMENT = "(?:(?!%(?:25)*(?:2F|3F|23|26|22))[^/?#&\\s\"'<>\\\\])+"
const LINK = new RegExp(
  `(${SLASH}(?:report|feedback|unsubscribe|campaign-reports|campaign-feedback|bookings?|invitations(?:${SLASH}(?:accept|decline))?)${SLASH})(${SEGMENT})`,
  "gi",
)
/** Next.js repeats the value of a [token] page in its own query string and in the router state header. */
const NEXT_PARAM = /(nxtPtoken=)[^&\s"']+/g
const NEXT_STATE = /((?:"|%22)token(?:"|%22)(?:,|%2C)(?:"|%22))((?:(?!%22)[^"])+)/gi

/** Ids, route names like [token], our own pages, and file names in a stack trace with their line numbers. */
const isReadable = (segment) =>
  /^(?:\d+|(?:\[|%(?:25)*5B).*|:.*|accept|decline|customers|.+\.(?:[cm]?js|tsx?)(?::\d+)*\)?)$/i.test(segment)

/** @param {string} text */
export function scrubText(text) {
  return text
    .replace(LINK, (all, path, segment) => (isReadable(segment) ? all : `${path}[token]`))
    .replace(NEXT_PARAM, "$1[token]")
    .replace(NEXT_STATE, "$1[token]")
}

/** @param {string} address */
export const hasLinkSecret = (address) => scrubText(address) !== address

/** Headers and parameters that hold the value with nothing around it to recognise. */
const SECRET_KEYS = new Set(["token", "x-now-route-matches"])

function scrubInPlace(value, seen) {
  if (typeof value !== "object" || value === null || seen.has(value)) return
  seen.add(value)
  for (const key of Object.keys(value)) {
    const inner = value[key]
    if (typeof inner === "string") {
      const clean = SECRET_KEYS.has(key) ? "[token]" : scrubText(inner)
      if (clean !== inner) value[key] = clean
    } else if (key !== "sdkProcessingMetadata") scrubInPlace(inner, seen)
  }
}

/**
 * @template T
 * @param {T} payload An event or span on its way out. Changed in place.
 * @returns {T}
 */
export function scrub(payload) {
  scrubInPlace(payload, new Set())
  // The one part of the SDK's own notes that is sent: it holds the page's name, and can be frozen.
  const notes = /** @type {any} */ (payload)?.sdkProcessingMetadata
  const trace = notes?.dynamicSamplingContext
  if (typeof trace?.transaction === "string") notes.dynamicSamplingContext = { ...trace, transaction: scrubText(trace.transaction) }
  return payload
}

/** A copy with its own strings cleaned. What is deeper stays the same object, because it can belong to the app. */
function cleanCopy(value) {
  const copy = { ...value }
  for (const key of Object.keys(copy)) {
    if (typeof copy[key] === "string") copy[key] = SECRET_KEYS.has(key) ? "[token]" : scrubText(copy[key])
  }
  return copy
}

/** An error we can't clean is still worth having, so it goes without the part that always holds the address. */
function scrubEvent(event) {
  try {
    return scrub(event)
  } catch {
    const { request: _, ...rest } = event
    return cleanCopy(rest)
  }
}

/** A logged object is in `data.arguments` itself, not a copy. The event that is sent has copies, and is cleaned in full. */
function scrubBreadcrumb({ data, ...rest }) {
  const breadcrumb = cleanCopy(rest)
  try {
    return data ? { ...breadcrumb, data: cleanCopy(data) } : breadcrumb
  } catch {
    return breadcrumb
  }
}

/** Spread into every `Sentry.init`. The generics keep each hook's own event type. */
export const scrubOptions = {
  /** @template T @param {T} event @returns {T} */
  beforeSend: (event) => /** @type {T} */ (scrubEvent(event)),
  /** @template T @param {T} event @returns {T} */
  beforeSendTransaction: (event) => /** @type {T} */ (scrubEvent(event)),
  /** Browsers send some spans on their own, outside a transaction. @template T @param {T} span @returns {T} */
  beforeSendSpan: (span) => scrub(span),
  /** @template T @param {T} breadcrumb @returns {T} */
  beforeBreadcrumb: (breadcrumb) => /** @type {T} */ (scrubBreadcrumb(breadcrumb)),
}
