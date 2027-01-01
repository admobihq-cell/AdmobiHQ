import type {
  AdvertiserInvitationDto,
  AdvertiserInvitationPreviewDto,
  AdvertiserInviteInput,
  AdvertiserMemberDto,
  AdvertiserMemberUpdateInput,
  AdvertiserOrgDto,
  AdvertiserOrgMembersDto,
  AdvertiserOrgRenameInput,
  AdvertiserRoleDto,
  ReportSettingsDto,
  ReportSettingsInput,
} from "@workspace/ops-contracts"
import { noticeRefusal } from "@workspace/ops-contracts/account-gate"

import { timeoutSignal } from "@/lib/campaigns-client"
import { EXPO_PUBLIC_API_URL } from "@/lib/env"

const API_URL = EXPO_PUBLIC_API_URL ?? "http://localhost:3003"

export type GetToken = () => Promise<string | null>

/** Mirrors customer-web's OrgApiError — accept-invitation attaches structured
 * conflict details the screen branches on instead of parsing the message. */
export class OrgApiError extends Error {
  status: number
  reason?: string
  currentOrgName?: string
  campaignCount?: number
  supportCaseCount?: number
  soloOrgIsEmpty?: boolean

  constructor(
    message: string,
    status: number,
    extra?: {
      reason?: string
      currentOrgName?: string
      campaignCount?: number
      supportCaseCount?: number
      soloOrgIsEmpty?: boolean
    },
  ) {
    super(message)
    this.status = status
    this.reason = extra?.reason
    this.currentOrgName = extra?.currentOrgName
    this.campaignCount = extra?.campaignCount
    this.supportCaseCount = extra?.supportCaseCount
    this.soloOrgIsEmpty = extra?.soloOrgIsEmpty
  }
}

async function authedFetch(getToken: GetToken, path: string, init?: RequestInit) {
  const token = await getToken()
  const headers = new Headers(init?.headers)
  if (token) headers.set("Authorization", `Bearer ${token}`)

  const res = await fetch(`${API_URL}${path}`, { ...init, headers })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: string
      reason?: string
      currentOrgName?: string
      campaignCount?: number
      supportCaseCount?: number
      soloOrgIsEmpty?: boolean
      clerk_error?: { reason?: string }
    } | null
    // Callers confirm identity first (`useIdentityCheck`); this is a check that ran out meanwhile.
    const needsVerification = body?.clerk_error?.reason === "reverification-error"
    noticeRefusal(body)
    throw new OrgApiError(
      needsVerification
        ? "We couldn't confirm it's you. Try again and enter the new code."
        : (body?.error ?? `Request failed (${res.status})`),
      res.status,
      body ?? undefined,
    )
  }
  return res
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

export async function getOrg(getToken: GetToken): Promise<AdvertiserOrgDto> {
  const res = await authedFetch(getToken, "/v1/customer/org")
  return res.json()
}

export async function renameOrg(
  getToken: GetToken,
  data: AdvertiserOrgRenameInput,
): Promise<AdvertiserOrgDto> {
  const res = await authedFetch(getToken, "/v1/customer/org", jsonInit("PATCH", data))
  return res.json()
}

export async function listOrgMembers(getToken: GetToken): Promise<AdvertiserOrgMembersDto> {
  const res = await authedFetch(getToken, "/v1/customer/org/members")
  return res.json()
}

export async function inviteOrgMember(
  getToken: GetToken,
  data: AdvertiserInviteInput,
): Promise<AdvertiserInvitationDto> {
  const res = await authedFetch(getToken, "/v1/customer/org/members", jsonInit("POST", data))
  return res.json()
}

export async function updateOrgMember(
  getToken: GetToken,
  memberId: number,
  data: AdvertiserMemberUpdateInput,
): Promise<AdvertiserMemberDto> {
  const res = await authedFetch(
    getToken,
    `/v1/customer/org/members/${memberId}`,
    jsonInit("PATCH", data),
  )
  return res.json()
}

export async function removeOrgMember(getToken: GetToken, memberId: number): Promise<void> {
  await authedFetch(getToken, `/v1/customer/org/members/${memberId}`, { method: "DELETE" })
}

export async function revokeOrgInvitation(getToken: GetToken, invitationId: number): Promise<void> {
  await authedFetch(getToken, `/v1/customer/org/invitations/${invitationId}`, {
    method: "DELETE",
  })
}

export async function listOrgRoles(getToken: GetToken): Promise<AdvertiserRoleDto[]> {
  const res = await authedFetch(getToken, "/v1/customer/org/roles")
  return res.json()
}

export async function createOrgRole(
  getToken: GetToken,
  data: import("@workspace/ops-contracts").AdvertiserRoleCreateInput,
): Promise<AdvertiserRoleDto> {
  const res = await authedFetch(getToken, "/v1/customer/org/roles", jsonInit("POST", data))
  return res.json()
}

export async function updateOrgRole(
  getToken: GetToken,
  roleId: number,
  data: import("@workspace/ops-contracts").AdvertiserRoleUpdateInput,
): Promise<AdvertiserRoleDto> {
  const res = await authedFetch(
    getToken,
    `/v1/customer/org/roles/${roleId}`,
    jsonInit("PATCH", data),
  )
  return res.json()
}

export async function deleteOrgRole(getToken: GetToken, roleId: number): Promise<void> {
  await authedFetch(getToken, `/v1/customer/org/roles/${roleId}`, { method: "DELETE" })
}

export async function acceptOrgInvitation(
  getToken: GetToken,
  token: string,
  options?: { leaveSoleOrg?: boolean },
): Promise<{ org: AdvertiserOrgDto }> {
  const res = await authedFetch(
    getToken,
    `/v1/customer/org/invitations/accept/${encodeURIComponent(token)}`,
    jsonInit("POST", options ?? {}),
  )
  return res.json()
}

/** Readable signed-out, so the invitee sees who invited them before choosing. */
export async function getOrgInvitationPreview(
  getToken: GetToken,
  token: string,
): Promise<AdvertiserInvitationPreviewDto> {
  const res = await authedFetch(
    getToken,
    `/v1/customer/org/invitations/accept/${encodeURIComponent(token)}`,
  )
  return res.json()
}

export async function declineOrgInvitation(getToken: GetToken, token: string): Promise<void> {
  await authedFetch(
    getToken,
    `/v1/customer/org/invitations/decline/${encodeURIComponent(token)}`,
    { method: "POST" },
  )
}

export async function listOrgActivity(
  getToken: GetToken,
  options?: { cursor?: string; limit?: number },
): Promise<import("@workspace/ops-contracts").AdvertiserActivityPageDto> {
  const params = new URLSearchParams()
  if (options?.cursor) params.set("cursor", options.cursor)
  if (options?.limit != null) params.set("limit", String(options.limit))
  const qs = params.toString()
  const res = await authedFetch(getToken, `/v1/customer/org/activity${qs ? `?${qs}` : ""}`)
  return res.json()
}

export async function getOrgDeletionStatus(getToken: GetToken): Promise<{
  canDeleteAccount: boolean
  isSoleOwner: boolean
  orgId?: number
  campaignCount: number
  supportCaseCount: number
  orgDeletionBlockedReason?: string | null
}> {
  const res = await authedFetch(getToken, "/v1/customer/org/deletion-status")
  return res.json()
}

export async function transferOrgOwnership(
  getToken: GetToken,
  memberId: number,
): Promise<void> {
  await authedFetch(getToken, "/v1/customer/org/transfer-ownership", jsonInit("POST", { memberId }))
}

export async function deleteOrganization(getToken: GetToken): Promise<void> {
  await authedFetch(getToken, "/v1/customer/org/delete-organization", { method: "POST" })
}

export async function leaveOrganization(getToken: GetToken): Promise<void> {
  await authedFetch(getToken, "/v1/customer/org/leave", { method: "POST" })
}

export async function listAdminRequests(
  getToken: GetToken,
): Promise<import("@workspace/ops-contracts").AdvertiserAdminRequestDto[]> {
  const res = await authedFetch(getToken, "/v1/customer/org/admin-requests")
  return res.json()
}

export async function requestAdminAccess(
  getToken: GetToken,
  data: import("@workspace/ops-contracts").AdvertiserAdminRequestCreateInput,
): Promise<import("@workspace/ops-contracts").AdvertiserAdminRequestDto> {
  const res = await authedFetch(
    getToken,
    "/v1/customer/org/admin-requests",
    jsonInit("POST", data),
  )
  return res.json()
}

export async function reviewAdminRequest(
  getToken: GetToken,
  id: number,
  data: import("@workspace/ops-contracts").AdvertiserAdminRequestReviewInput,
): Promise<import("@workspace/ops-contracts").AdvertiserAdminRequestDto> {
  const res = await authedFetch(
    getToken,
    `/v1/customer/org/admin-requests/${id}`,
    jsonInit("POST", data),
  )
  return res.json()
}

export async function updateOrg(
  getToken: GetToken,
  data: import("@workspace/ops-contracts").AdvertiserOrgUpdateInput,
): Promise<AdvertiserOrgDto> {
  const res = await authedFetch(getToken, "/v1/customer/org", jsonInit("PATCH", data))
  return res.json()
}

/** Who gets the monthly and campaign reports by email. Needs `org:manage`. */
export async function getReportSettings(getToken: GetToken): Promise<ReportSettingsDto> {
  const res = await authedFetch(getToken, "/v1/customer/org/report-settings", { signal: timeoutSignal(20_000) })
  return res.json()
}

export async function saveReportSettings(
  getToken: GetToken,
  data: ReportSettingsInput,
): Promise<ReportSettingsDto> {
  const res = await authedFetch(getToken, "/v1/customer/org/report-settings", {
    ...jsonInit("PUT", data),
    signal: timeoutSignal(20_000),
  })
  return res.json()
}
