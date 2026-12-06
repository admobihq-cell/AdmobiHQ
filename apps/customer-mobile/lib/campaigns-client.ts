import { File, Paths } from "expo-file-system"
import * as Sharing from "expo-sharing"
import type {
  CampaignCreateInput,
  CampaignCreativeDto,
  CampaignDto,
  CampaignUpdateInput,
  MediaUploadTicketDto,
} from "@workspace/ops-contracts"

import { EXPO_PUBLIC_API_URL } from "@/lib/env"

const API_URL = EXPO_PUBLIC_API_URL ?? "http://localhost:3003"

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
 * Deliberately not built on lib/api-client.ts: that module throws
 * `Request to /path failed with status 400`, which discards the server's
 * message. Campaign routes answer with a real explanation ("A reason is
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

export async function listCampaigns(getToken: GetToken): Promise<CampaignDto[]> {
  const res = await authedFetch(getToken, "/v1/customer/campaigns")
  return res.json()
}

export async function getCampaign(getToken: GetToken, id: number): Promise<CampaignDto> {
  const res = await authedFetch(getToken, `/v1/customer/campaigns/${id}`)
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

/**
 * The file goes straight to storage with a ticket signed by the API, then is
 * registered with the campaign: Vercel refuses a function request body over
 * 4.5MB. React Native's FormData takes `{ uri, name, type }` in place of a
 * File — the native layer streams the file off disk from the uri, so a 50MB
 * video never has to sit in JS memory. Content-Type is left unset on purpose:
 * the runtime adds the multipart boundary, and setting it by hand produces a
 * body the server can't parse.
 */
export async function uploadCreative(
  getToken: GetToken,
  campaignId: number,
  file: PickedCreative,
  slot = "all",
): Promise<UploadedCreative> {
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

  const res = await authedFetch(
    getToken,
    `/v1/customer/campaigns/${campaignId}/creatives`,
    jsonInit("POST", {
      uploadId: ticket.uploadId,
      resourceType: ticket.resourceType,
      filename: file.name,
      slot,
    }),
  )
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
 * Downloads a generated PDF and hands it to the OS share sheet.
 *
 * `File.downloadFileAsync` streams straight to disk with the bearer token on
 * the request, so a multi-page statement never sits in JS memory and no
 * base64 round-trip is needed. There is no "save to Downloads" on iOS —
 * sharing is how a file leaves an app on both platforms, so the share sheet
 * is the destination rather than a silent write the advertiser can't find.
 *
 * The magic-number check matters: a download helper writes whatever the
 * server sent, so a 401 or the 409 an unapproved campaign returns would
 * otherwise be saved as a "PDF" that is really a JSON error body.
 */
export async function downloadCampaignPdf(
  getToken: GetToken,
  path: string,
  filename: string,
): Promise<string> {
  const token = await getToken()
  const target = new File(Paths.cache, filename)
  if (target.exists) target.delete()

  const file = await File.downloadFileAsync(`${API_URL}${path}`, target, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    idempotent: true,
  })

  const head = (await file.bytes()).subarray(0, 4)
  const isPdf = head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46
  if (!isPdf) {
    file.delete()
    throw new Error("That document isn't ready yet. Try again in a moment.")
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" })
  }
  return file.uri
}
