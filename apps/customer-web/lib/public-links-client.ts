import { formatApiErrorResponse, publicApiFetch, publicApiUrl } from "@workspace/ops-api-client"

/** `token` comes from the page's address, already escaped. Asking for JSON matters: a browser's plain GET is sent to the page instead. */
export async function publicLinkFetch<T>(resource: string, body?: unknown): Promise<T> {
  const res = await publicApiFetch<T>(resource, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
  })
  if (!res.ok) throw Object.assign(new Error(res.message), { status: res.status })
  return res.data
}

export const statusOf = (error: unknown): number | undefined => (error as { status?: number } | null)?.status

/** Read through script, so a link that has just stopped working gives a plain message and not a page of JSON. */
export async function downloadPublicPdf(resource: string, filename: string): Promise<void> {
  const res = await fetch(publicApiUrl(resource), { signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw Object.assign(new Error(formatApiErrorResponse(await res.json().catch(() => undefined), res.status)), { status: res.status })
  const url = URL.createObjectURL(await res.blob())
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}
