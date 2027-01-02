import { useAuth } from "@clerk/expo"
import { useQuery } from "@tanstack/react-query"
import type {
  DriverPayoutsDto,
  DriverDocumentDto,
  DriverDocumentType,
  DriverPayoutDetailsInput,
  DriverProfileDto,
  DriverProfileUpdateInput,
} from "@workspace/ops-contracts"
import { noticeRefusal } from "@workspace/ops-contracts/account-gate"
import { fetchSignedIn } from "@workspace/ops-contracts/fetch-in-time"
import { noReasonGiven } from "@workspace/ops-contracts/service-status"

import { DESIGN_PREVIEW, PREVIEW_PROFILE, SKIP_SIGN_IN, previewPayouts } from "@/lib/design-preview"
import { EXPO_PUBLIC_API_URL } from "@/lib/env"

export const API_URL = EXPO_PUBLIC_API_URL ?? "http://localhost:3003"

type GetToken = () => Promise<string | null>

export async function authedFetch(getToken: GetToken, path: string, init?: RequestInit) {
  const res = await fetchSignedIn(getToken, `${API_URL}${path}`, init)
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    noticeRefusal(body)
    throw Object.assign(new Error(body?.error ?? noReasonGiven(res.status)), { status: res.status })
  }
  return res
}

export async function fetchDriverProfile(getToken: GetToken): Promise<DriverProfileDto> {
  if (DESIGN_PREVIEW) return PREVIEW_PROFILE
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

/** An approved driver's new payout destination. Needs the token from `useIdentityCheck`. */
export async function changePayoutDetails(getToken: GetToken, data: DriverPayoutDetailsInput): Promise<DriverProfileDto> {
  const res = await authedFetch(getToken, "/v1/driver/payout-details", {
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
  if (DESIGN_PREVIEW) return previewPayouts(DESIGN_PREVIEW)
  const res = await authedFetch(getToken, "/v1/driver/payouts")
  return res.json()
}

export async function submitDriverProfile(getToken: GetToken): Promise<DriverProfileDto> {
  const res = await authedFetch(getToken, "/v1/driver/profile/submit", { method: "POST" })
  return res.json()
}

/** RN's FormData accepts { uri, name, type } file parts directly — not a
 * real Blob, which is why this takes that shape rather than a File/Blob. */
export async function uploadDriverDocument(
  getToken: GetToken,
  type: DriverDocumentType,
  file: { uri: string; name: string; type: string },
): Promise<DriverDocumentDto> {
  const form = new FormData()
  form.append("file", file as unknown as Blob)
  form.append("type", type)
  const res = await authedFetch(getToken, "/v1/driver/documents", {
    method: "POST",
    body: form,
  })
  return res.json()
}

export const DRIVER_PROFILE_KEY = ["driver-profile"]

/** The driver's own profile and verification status: one request shared by every screen that asks. */
export function useDriverProfile() {
  const { getToken, userId } = useAuth()
  const query = useQuery({
    queryKey: DRIVER_PROFILE_KEY,
    queryFn: () => fetchDriverProfile(getToken),
    enabled: Boolean(userId) || SKIP_SIGN_IN,
    // Holds ID, KRA PIN and payout numbers, so it never goes into the saved copy on the phone.
    meta: { persist: false },
    // `withProfileGate` swaps the screen for its placeholder while this loads, and the screen asks again as it opens:
    // after a failure that went round for ever. The app asks again itself once our API is back.
    retryOnMount: false,
  })
  return {
    profile: query.data ?? null,
    loading: query.isPending,
    /** Nothing to show: the first load failed. */
    error: query.isError && !query.data,
    refreshing: query.isRefetching,
    refetch: query.refetch,
    getToken,
  }
}

/** The application can only be edited in these. Once approved, payout details have their own screen and check. */
const EDITABLE = new Set(["draft", "changes_requested", "rejected"])
export const canEditProfile = (profile: Pick<DriverProfileDto, "status">) => EDITABLE.has(profile.status)

/** Which profile-setup route a driver should land on next, given their
 * current profile — mirrors the required-field checks in
 * apps/api/lib/driver/driver-profile-dto.ts's missingProfileFields/Documents.
 * Three steps: profile (personal info + ID + photo), tax & payout, review. */
export function nextProfileSetupStep(profile: DriverProfileDto): string {
  const hasPersonalInfo =
    profile.full_name && profile.phone && profile.city && profile.national_id_number
  const hasPhoto = profile.documents.some((d) => d.type === "profile_photo")
  const hasNationalId = profile.documents.some((d) => d.type === "national_id")

  if (!hasPersonalInfo || !hasNationalId || !hasPhoto) {
    return "/profile-setup/profile"
  }
  if (!profile.kra_pin || !profile.payout_method) return "/profile-setup/tax-payout"
  return "/profile-setup/review"
}
