"use client"

import { publicApiFetch } from "@workspace/ops-api-client"

const CASE_TOKENS_KEY = "admobi.driver.supportCaseTokens"
const IDENTITY_KEY = "admobi.driver.supportIdentity"

export type SupportCase = {
  id: number
  subject: string
  category: string
  status: string
  priority: string
  channel: string
  contact_name: string
  contact_email: string
  created_at: string
  updated_at: string
}

export type SupportMessage = {
  id: number
  author_type: "customer" | "ops"
  body: string
  created_at: string
}

/** Remembered only to prefill the next request form. */
export type SupportIdentity = { name: string; email: string }

// Every localStorage access below is guarded: Safari private-browsing mode
// (and full/blocked storage generally) throws synchronously on read or
// write, and an uncaught throw here would take down whatever screen called
// it. Degrading to "nothing stored" is the safe fallback — worst case, the
// driver re-enters their info.

function getCaseTokens(): Record<number, string> {
  try {
    const raw = window.localStorage.getItem(CASE_TOKENS_KEY)
    return raw ? (JSON.parse(raw) as Record<number, string>) : {}
  } catch {
    return {}
  }
}

function saveCaseToken(caseId: number, token: string) {
  try {
    const tokens = getCaseTokens()
    tokens[caseId] = token
    window.localStorage.setItem(CASE_TOKENS_KEY, JSON.stringify(tokens))
  } catch {
    // Token still works for this session via the value already in hand
    // upstream — it just won't persist across reloads.
  }
}

export function getStoredCaseToken(caseId: number): string | null {
  return getCaseTokens()[caseId] ?? null
}

export function getStoredIdentity(): SupportIdentity | null {
  try {
    const raw = window.localStorage.getItem(IDENTITY_KEY)
    return raw ? (JSON.parse(raw) as SupportIdentity) : null
  } catch {
    return null
  }
}

function saveIdentity(identity: SupportIdentity) {
  try {
    window.localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity))
  } catch {
    // Same tradeoff as saveCaseToken above.
  }
}

export async function createSupportCase(input: {
  contact_name: string
  contact_email: string
  contact_phone?: string
  anonymous_device_id: string
  category: string
  subject: string
  message: string
}, accountToken?: string | null): Promise<SupportCase & { accessToken: string }> {
  // The account token links the case to the signed-in driver, so it is listed
  // by listMySupportCasesForAccount on any device, not just this browser.
  const res = await publicApiFetch<{
    data: SupportCase & { accessToken: string }
  }>("/support", {
    method: "POST",
    headers: accountToken ? { Authorization: `Bearer ${accountToken}` } : undefined,
    body: JSON.stringify({ ...input, channel: "driver-web" }),
  })
  if (!res.ok) throw new Error(res.message)

  saveCaseToken(res.data.data.id, res.data.data.accessToken)
  saveIdentity({ name: input.contact_name, email: input.contact_email })

  return res.data.data
}

/** The per-case token only exists on the device that opened the case. A
 * signed-in caller falls back to their account token, which the API accepts
 * for any case the list endpoint would return to them. */
export async function getSupportCase(
  caseId: number,
  accountToken?: string | null,
): Promise<(SupportCase & { messages: SupportMessage[] }) | null> {
  const token = getStoredCaseToken(caseId) ?? accountToken
  if (!token) return null

  const res = await publicApiFetch<SupportCase & { messages: SupportMessage[] }>(
    `/support/${caseId}`,
    { headers: { Authorization: `Bearer ${token}` } },
  )
  // Only a missing case is "not found"; anything else is an error the screen can retry.
  if (!res.ok) {
    if (res.status === 404) return null
    throw new Error(res.message)
  }
  return res.data
}

export async function replyToSupportCase(
  caseId: number,
  body: string,
  accountToken?: string | null,
): Promise<SupportMessage> {
  const token = getStoredCaseToken(caseId) ?? accountToken
  if (!token) throw new Error("Missing access token for this case")

  const res = await publicApiFetch<{ data: SupportMessage }>(`/support/${caseId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ body }),
  })
  if (!res.ok) throw new Error(res.message)
  return res.data.data
}

export async function listMySupportCasesForAccount(token: string): Promise<SupportCase[]> {
  const res = await publicApiFetch<{ items: SupportCase[] }>("/support", {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw new Error(res.message)
  return res.data.items
}
