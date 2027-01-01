import { File, Paths } from "expo-file-system"
import * as Sharing from "expo-sharing"
import type {
  CampaignCopyDto,
  CampaignCopyMode,
  CampaignCreateInput,
  CampaignCreativeDto,
  CampaignDto,
  CampaignUpdateInput,
  CreativeChangeCreateInput,
  CreativeChangeDto,
  MediaUploadTicketDto,
  SlotAvailabilityDto,
} from "@workspace/ops-contracts"
import { noticeRefusal } from "@workspace/ops-contracts/account-gate"

import { EXPO_PUBLIC_API_URL } from "@/lib/env"

export const API_URL = EXPO_PUBLIC_API_URL ?? "http://localhost:3003"

export type GetToken = () => Promise<string | null>

/** A creative POST returns the row plus an advisory note when the artwork is
 * the right shape but below the panel canvas. Not an error — the upload
 * succeeded. */
export type UploadedCreative = CampaignCreativeDto & { warning: string | null }

/** The picked file, narrowed to the fields the upload needs. Mirrors the part
 * of expo-image-picker's ImagePickerAsset we actually send. */
export type PickedCreative = {
  uri: string
  name: string
  mimeType: string
  /** The picker doesn't always know it; the API checks the stored size anyway. */
  sizeBytes?: number
}

export type CampaignApiError = Error & { issues?: unknown; status?: number; body?: unknown }

/**
 * Deliberately not built on lib/api-client.ts: that module keeps only the
 * server's message, not its status or `issues`. Campaign routes answer with a real explanation ("A reason is
 * required", or `issues.missingFields` naming what a submit still needs), and
 * those strings are what the UI shows the advertiser.
 *
 * No AbortSignal.timeout either, unlike lib/announcements-client.ts: that
 * file's budget is right for a small JSON poll and fatal for a 50MB creative
 * over Kenyan mobile data. Uploads finish or the user cancels.
 */
export async function authedFetch(getToken: GetToken, path: string, init?: RequestInit) {
  const token = await getToken()
  const headers = new Headers(init?.headers)
  if (token) headers.set("Authorization", `Bearer ${token}`)

  const res = await fetch(`${API_URL}${path}`, { ...init, headers })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as
      | { error?: string; issues?: unknown }
      | null
    noticeRefusal(body)
    const error = new Error(
      body?.error ?? `Request failed (${res.status})`,
    ) as CampaignApiError
    error.issues = body?.issues
    error.status = res.status
    // A 402 from submit carries `dueKes` at the top level.
    error.body = body
    throw error
  }
  return res
}

export function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

/** Free space per area, day and time of day. Leaves out what this campaign itself is holding. */
export async function getSlots(
  getToken: GetToken,
  { market, from, to, campaignId }: { market: string; from: string; to: string; campaignId: number | null },
): Promise<SlotAvailabilityDto> {
  const own = campaignId ? `&campaignId=${campaignId}` : ""
  const res = await authedFetch(getToken, `/v1/customer/slots?market=${encodeURIComponent(market)}&from=${from}&to=${to}${own}`)
  return res.json()
}

/** True when submit or checkout was refused because the space went to someone else. */
export function isSpaceRefusal(error: unknown): boolean {
  return Boolean((error as { issues?: { slots?: unknown } } | null)?.issues?.slots)
}

export async function listCampaigns(getToken: GetToken, signal?: AbortSignal): Promise<CampaignDto[]> {
  const res = await authedFetch(getToken, "/v1/customer/campaigns", { signal })
  return res.json()
}

export async function getCampaign(getToken: GetToken, id: number, signal?: AbortSignal): Promise<CampaignDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${id}`, { signal })
  return res.json()
}

export async function createCampaign(
  getToken: GetToken,
  data: CampaignCreateInput,
): Promise<CampaignDto> {
  const res = await authedFetch(getToken, "/v1/customer/campaigns", jsonInit("POST", data))
  return res.json()
}

export async function updateCampaign(
  getToken: GetToken,
  id: number,
  data: CampaignUpdateInput,
): Promise<CampaignDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${id}`, jsonInit("PATCH", data))
  return res.json()
}

export async function deleteCampaign(getToken: GetToken, id: number): Promise<void> {
  await authedFetch(getToken, `/v1/customer/campaigns/${id}`, { method: "DELETE" })
}

/** Pull a campaign before it runs; its unspent budget goes back to the balance. */
export async function withdrawCampaign(getToken: GetToken, id: number): Promise<CampaignDto> {
  return (await authedFetch(getToken, `/v1/customer/campaigns/${id}/withdraw`, { method: "POST" })).json()
}

export async function submitCampaign(getToken: GetToken, id: number): Promise<CampaignDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${id}/submit`, {
    method: "POST",
  })
  return res.json()
}

/** What storage hands back, ready to register with a campaign or the library. */
export type DirectUpload = { uploadId: string; resourceType: MediaUploadTicketDto["resourceType"]; filename: string }

/**
 * The file goes straight to storage with a ticket signed by the API; the caller
 * then registers it: Vercel refuses a function request body over
 * 4.5MB. React Native's FormData takes `{ uri, name, type }` in place of a
 * File — the native layer streams the file off disk from the uri, so a 50MB
 * video never has to sit in JS memory. Content-Type is left unset on purpose:
 * the runtime adds the multipart boundary, and setting it by hand produces a
 * body the server can't parse.
 */
export async function uploadToStorage(getToken: GetToken, file: PickedCreative): Promise<DirectUpload> {
  const ticketRes = await authedFetch(
    getToken,
    "/v1/customer/media/uploads",
    jsonInit("POST", { contentType: file.mimeType, sizeBytes: file.sizeBytes }),
  )
  const ticket = (await ticketRes.json()) as MediaUploadTicketDto

  const form = new FormData()
  for (const [key, value] of Object.entries(ticket.fields)) form.append(key, value)
  form.append("file", {
    uri: file.uri,
    name: file.name,
    type: file.mimeType,
  } as unknown as Blob)
  const stored = await fetch(ticket.uploadUrl, { method: "POST", body: form }).catch(() => null)
  if (!stored?.ok) {
    const body = (await stored?.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new Error(
      body?.error?.message
        ? `Upload failed: ${body.error.message}`
        : "Upload failed — check your connection and try again",
    )
  }
  return { uploadId: ticket.uploadId, resourceType: ticket.resourceType, filename: file.name }
}

export async function uploadCreative(
  getToken: GetToken,
  campaignId: number,
  file: PickedCreative,
  slot = "all",
): Promise<UploadedCreative> {
  const upload = await uploadToStorage(getToken, file)
  const res = await authedFetch(
    getToken,
    `/v1/customer/campaigns/${campaignId}/creatives`,
    jsonInit("POST", { ...upload, slot }),
  )
  return res.json()
}

/** Attaches a file already in the Media Manager. Same response as an upload. */
export async function attachMediaAsset(
  getToken: GetToken,
  campaignId: number,
  mediaAssetId: number,
  slot = "all",
): Promise<UploadedCreative> {
  const res = await authedFetch(
    getToken,
    `/v1/customer/campaigns/${campaignId}/creatives`,
    jsonInit("POST", { mediaAssetId, slot }),
  )
  return res.json()
}

/** React Native has no AbortSignal.timeout(), and Android never gives up on a dead connection. */
export function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms)
  return controller.signal
}

/** Long enough for the API, which waits its turn to copy or swap, and short enough not to leave someone waiting. */
const ANSWER_MS = 45_000

/** A new draft made from this campaign, or the linked draft of the same kind that is already open. */
export async function copyCampaign(getToken: GetToken, id: number, mode: CampaignCopyMode): Promise<CampaignCopyDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${id}/duplicate`, {
    ...jsonInit("POST", { mode }),
    signal: timeoutSignal(ANSWER_MS),
  })
  return res.json()
}

/** Sends new artwork for an approved campaign. Nothing on the campaign changes until ops has loaded it. */
export async function createCreativeChange(
  getToken: GetToken,
  campaignId: number,
  input: CreativeChangeCreateInput,
): Promise<CreativeChangeDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${campaignId}/creative-changes`, {
    ...jsonInit("POST", input),
    signal: timeoutSignal(ANSWER_MS),
  })
  return res.json()
}

export async function cancelCreativeChange(getToken: GetToken, campaignId: number, changeId: number): Promise<CreativeChangeDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${campaignId}/creative-changes/${changeId}`, {
    method: "DELETE",
    signal: timeoutSignal(ANSWER_MS),
  })
  return res.json()
}

export async function deleteCreative(
  getToken: GetToken,
  campaignId: number,
  creativeId: number,
): Promise<void> {
  await authedFetch(
    getToken,
    `/v1/customer/campaigns/${campaignId}/creatives/${creativeId}`,
    { method: "DELETE" },
  )
}

/**
 * Authenticated proxy URL for a creative's bytes — never a Cloudinary URL,
 * which this deliberately is not. React Native's <Image source> accepts
 * `headers`, so a thumbnail can carry the bearer token without downloading
 * the blob by hand.
 */
export function creativeFileUrl(campaignId: number, creativeId: number): string {
  return `${API_URL}/v1/customer/campaigns/${campaignId}/creatives/${creativeId}/file`
}

/**
 * Downloads a PDF or CSV (told apart by the filename) and hands it to the OS
 * share sheet.
 *
 * `File.downloadFileAsync` streams straight to disk with the bearer token on
 * the request, so a multi-page statement never sits in JS memory and no
 * base64 round-trip is needed. There is no "save to Downloads" on iOS —
 * sharing is how a file leaves an app on both platforms, so the share sheet
 * is the destination rather than a silent write the advertiser can't find.
 *
 * A refusal (a 401, or the 409 an unapproved campaign returns) makes the native
 * download throw with technical text, hence the catch. The first-bytes check
 * covers a 200 that isn't the document.
 */
export async function downloadFile(getToken: GetToken, path: string, filename: string): Promise<string> {
  const csv = filename.endsWith(".csv")
  const token = await getToken()
  const target = new File(Paths.cache, filename)
  if (target.exists) target.delete()

  const file = await File.downloadFileAsync(`${API_URL}${path}`, target, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    idempotent: true,
  }).catch(() => {
    throw new Error("We couldn't get that document. It may not be ready yet. Check your connection and try again.")
  })

  const head = String.fromCharCode(...(await file.bytes()).subarray(0, 4))
  if (csv ? head.startsWith("{") : head !== "%PDF") {
    file.delete()
    throw new Error("That document isn't ready yet. Try again in a moment.")
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(
      file.uri,
      csv
        ? { mimeType: "text/csv", UTI: "public.comma-separated-values-text" }
        : { mimeType: "application/pdf", UTI: "com.adobe.pdf" },
    )
  }
  return file.uri
}
