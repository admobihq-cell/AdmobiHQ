import { shrinkImage } from "@workspace/ui/lib/shrink-image"
import { noticeRefusal } from "@workspace/ops-contracts/account-gate"
import type {
  AccountStatusDto,
  DataExportHistoryItem,
  DriverDocumentDto,
  DriverDocumentType,
  DriverProfileDto,
  DriverPayoutsDto,
  DriverProfileUpdateInput,
} from "@workspace/ops-contracts"

import { apiPublicUrl } from "@/lib/site-urls"

export type GetToken = () => Promise<string | null>

async function authedFetch(getToken: GetToken, path: string, init?: RequestInit) {
  const token = await getToken()
  const headers = new Headers(init?.headers)
  if (token) headers.set("Authorization", `Bearer ${token}`)

  const res = await fetch(`${apiPublicUrl()}${path}`, { ...init, headers })
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    noticeRefusal(body)
    throw new Error(body?.error ?? `Request failed (${res.status})`)
  }
  return res
}

/** Why the app is closed to them, if it is. */
export async function fetchAccountStatus(getToken: GetToken): Promise<AccountStatusDto> {
  const res = await authedFetch(getToken, "/v1/driver/account-status", { signal: AbortSignal.timeout(15_000) })
  return res.json()
}

export async function fetchDriverProfileClient(getToken: GetToken): Promise<DriverProfileDto> {
  const res = await authedFetch(getToken, "/v1/driver/profile")
  return res.json()
}

export async function patchDriverProfile(
  getToken: GetToken,
  data: DriverProfileUpdateInput,
): Promise<DriverProfileDto> {
  const res = await authedFetch(getToken, "/v1/driver/profile", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  })
  return res.json()
}

/** Kenyan banks Paystack can pay into (name + code), for the payout-details picker. */
export async function fetchPayoutBanks(getToken: GetToken): Promise<{ name: string; code: string }[]> {
  const res = await authedFetch(getToken, "/v1/driver/payout-banks")
  return res.json()
}

/** The signed-in driver's own payouts and totals. */
export async function fetchDriverPayouts(getToken: GetToken): Promise<DriverPayoutsDto> {
  const res = await authedFetch(getToken, "/v1/driver/payouts")
  return res.json()
}

/** The signed-in driver's own past data downloads, newest first. */
export async function fetchDataExportHistory(getToken: GetToken): Promise<DataExportHistoryItem[]> {
  const res = await authedFetch(getToken, "/v1/driver/privacy/exports")
  return res.json()
}

export async function submitDriverProfile(getToken: GetToken): Promise<DriverProfileDto> {
  const res = await authedFetch(getToken, "/v1/driver/profile/submit", { method: "POST" })
  return res.json()
}

export async function uploadDriverDocument(
  getToken: GetToken,
  type: DriverDocumentType,
  file: File,
): Promise<DriverDocumentDto> {
  const form = new FormData()
  form.set("file", await shrinkImage(file))
  form.set("type", type)
  const res = await authedFetch(getToken, "/v1/driver/documents", {
    method: "POST",
    body: form,
  })
  return res.json()
}

export async function deleteDriverDocument(getToken: GetToken, id: number): Promise<void> {
  await authedFetch(getToken, `/v1/driver/documents/${id}`, { method: "DELETE" })
}

/** Fetches a document's bytes through the authenticated proxy — never a raw
 * Cloudinary/Blob URL, since the file route requires a bearer header a plain
 * <img src> can't send. Returns the Blob itself rather than an object URL:
 * object URLs must not be cached (they're revoked on unmount, and a cached
 * revoked URL would silently serve a broken image to another consumer of
 * the same query key), so callers derive their own revocable URL from this
 * cacheable Blob via `URL.createObjectURL`. */
export async function fetchDriverDocumentBlob(getToken: GetToken, id: number): Promise<Blob> {
  const res = await authedFetch(getToken, `/v1/driver/documents/${id}/file`, {
    // A read-only preview fetch should never hang indefinitely — bound it
    // so a stalled request surfaces as a retryable error instead of an
    // infinite skeleton.
    signal: AbortSignal.timeout(15000),
  })
  return res.blob()
}
