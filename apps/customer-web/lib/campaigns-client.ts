import { sendToStorage } from "@workspace/ops-api-client"
import type {
  CampaignCopyDto,
  CampaignCopyMode,
  CampaignCreativeDto,
  CampaignCreateInput,
  CampaignDto,
  CampaignUpdateInput,
  CreativeChangeCreateInput,
  CreativeChangeDto,
  MediaUploadTicketDto,
  SlotAvailabilityDto,
} from "@workspace/ops-contracts"

import { noticeRefusal } from "@workspace/ops-contracts/account-gate"

import { apiPublicUrl } from "@/lib/site-urls"

export type GetToken = () => Promise<string | null>

/** A creative POST returns the row plus an advisory note when the artwork is
 * the right shape but below the panel canvas. Not an error — the upload
 * succeeded. */
export type UploadedCreative = CampaignCreativeDto & { warning: string | null }

/**
 * No AbortSignal.timeout here, unlike lib/announcements-client.ts: that file's
 * 4-second budget is right for a small JSON poll and fatal for a 50MB creative
 * over Kenyan mobile data. Uploads finish or the user cancels.
 */
export async function authedFetch(getToken: GetToken, path: string, init?: RequestInit) {
  const token = await getToken()
  const headers = new Headers(init?.headers)
  if (token) headers.set("Authorization", `Bearer ${token}`)

  const res = await fetch(`${apiPublicUrl()}${path}`, { ...init, headers })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as
      | { error?: string; issues?: unknown }
      | null
    noticeRefusal(body)
    const error = new Error(body?.error ?? `Request failed (${res.status})`) as Error & {
      issues?: unknown
      status?: number
      body?: unknown
    }
    error.issues = body?.issues
    error.status = res.status
    // Whole body too: a 402/409 from submit or checkout carries `dueKes` at the top level.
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
  const res = await authedFetch(
    getToken,
    `/v1/customer/campaigns/${id}`,
    jsonInit("PATCH", data),
  )
  return res.json()
}

export async function deleteCampaign(getToken: GetToken, id: number): Promise<void> {
  await authedFetch(getToken, `/v1/customer/campaigns/${id}`, { method: "DELETE" })
}

/** Pull a campaign before it runs; its unspent budget goes back to the balance. */
export async function withdrawCampaign(getToken: GetToken, id: number): Promise<CampaignDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${id}/withdraw`, { method: "POST" })
  return res.json()
}

export async function submitCampaign(getToken: GetToken, id: number): Promise<CampaignDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${id}/submit`, {
    method: "POST",
  })
  return res.json()
}

/** Free space per area, day and time of day. Leaves out what this campaign itself is holding. */
export async function getSlots(
  getToken: GetToken,
  query: { market: string; from: string; to: string; campaignId?: string },
): Promise<SlotAvailabilityDto> {
  const res = await authedFetch(getToken, `/v1/customer/slots?${new URLSearchParams(query)}`)
  return res.json()
}

export type CheckoutStart = { authorizationUrl: string; reference: string; amountKes: number }

/** Opens a Paystack checkout for what the balance doesn't cover. */
export async function checkoutCampaign(getToken: GetToken, id: number): Promise<CheckoutStart> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${id}/checkout`, { method: "POST" })
  return res.json()
}

/** `dueKes` from a 402 (submit) or 409 (checkout) response, if the error carries one. */
export function dueKesOf(error: unknown): number | null {
  const due = (error as { body?: { dueKes?: unknown } } | null)?.body?.dueKes
  return typeof due === "number" ? due : null
}

/** True when submit or checkout was refused because the space went to someone else. */
export function isSpaceRefusal(error: unknown): boolean {
  return Boolean((error as { issues?: { slots?: unknown } } | null)?.issues?.slots)
}

/** Attaches a file already in the Media Library. Same response as an upload,
 * including the advisory `warning`. */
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

export type DirectUpload = {
  uploadId: string
  resourceType: MediaUploadTicketDto["resourceType"]
  filename: string
}

/** Uploads a file to the org's own storage folder; register the result with the API afterwards. */
export async function uploadToStorage(getToken: GetToken, file: File): Promise<DirectUpload> {
  const res = await authedFetch(
    getToken,
    "/v1/customer/media/uploads",
    jsonInit("POST", { contentType: file.type, sizeBytes: file.size }),
  )
  const ticket = (await res.json()) as MediaUploadTicketDto
  return sendToStorage(ticket, file)
}

export async function uploadCreative(
  getToken: GetToken,
  campaignId: number,
  file: File,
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

/** Long enough for the API, which waits its turn to copy or swap, and short enough not to leave someone waiting. */
const ANSWER_MS = 45_000

/** A new draft made from this campaign, or the linked draft of the same kind that is already open. */
export async function copyCampaign(getToken: GetToken, id: number, mode: CampaignCopyMode): Promise<CampaignCopyDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${id}/duplicate`, {
    ...jsonInit("POST", { mode }),
    signal: AbortSignal.timeout(ANSWER_MS),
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
    signal: AbortSignal.timeout(ANSWER_MS),
  })
  return res.json()
}

export async function cancelCreativeChange(getToken: GetToken, campaignId: number, changeId: number): Promise<CreativeChangeDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${campaignId}/creative-changes/${changeId}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(ANSWER_MS),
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

/** Authenticated proxy URL for a creative's bytes. Fetch it with the bearer
 * token and turn the Blob into an object URL — never point an <img src> at
 * Cloudinary, which this URL deliberately is not. */
export function creativeFileUrl(campaignId: number, creativeId: number): string {
  return `${apiPublicUrl()}/v1/customer/campaigns/${campaignId}/creatives/${creativeId}/file`
}

export async function fetchCreativeBlob(
  getToken: GetToken,
  campaignId: number,
  creativeId: number,
): Promise<Blob> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${campaignId}/creatives/${creativeId}/file`)
  return res.blob()
}

/**
 * Fetches a generated PDF with the bearer token and hands it to the browser as
 * a download. The API is a different origin behind auth, so a plain
 * `<a href download>` can't do it — the token has to ride on the request.
 */
export async function downloadCampaignPdf(
  getToken: GetToken,
  path: string,
  filename: string,
): Promise<void> {
  const res = await authedFetch(getToken, path)
  const url = URL.createObjectURL(await res.blob())
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}
