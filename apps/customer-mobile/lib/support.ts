import AsyncStorage from "@react-native-async-storage/async-storage"
import * as SecureStore from "expo-secure-store"

import type { SupportLink, SupportLinkType } from "@workspace/ops-contracts"

import { getJson, postJson } from "@/lib/api-client"

const CASE_TOKENS_KEY = "admobi.customer.supportCaseTokens"
const IDENTITY_KEY = "admobi.customer.supportIdentity"

export type SupportCase = {
  related?: Omit<SupportLink, "hint"> | null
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

// Tokens live in SecureStore: AsyncStorage is included in Android backups (#203).
// Installs from before that kept them in AsyncStorage, so the first read moves them over.
async function readSecure(key: string): Promise<string | null> {
  const value = await SecureStore.getItemAsync(key)
  if (value != null) return value
  const legacy = await AsyncStorage.getItem(key)
  if (legacy == null) return null
  await SecureStore.setItemAsync(key, legacy)
  await AsyncStorage.removeItem(key)
  return legacy
}

async function getCaseTokens(): Promise<Record<number, string>> {
  const raw = await readSecure(CASE_TOKENS_KEY)
  return raw ? (JSON.parse(raw) as Record<number, string>) : {}
}

async function saveCaseToken(caseId: number, token: string) {
  const tokens = await getCaseTokens()
  tokens[caseId] = token
  await SecureStore.setItemAsync(CASE_TOKENS_KEY, JSON.stringify(tokens))
}

export async function getStoredCaseToken(caseId: number): Promise<string | null> {
  const tokens = await getCaseTokens()
  return tokens[caseId] ?? null
}

export async function getStoredIdentity(): Promise<SupportIdentity | null> {
  const raw = await readSecure(IDENTITY_KEY)
  return raw ? (JSON.parse(raw) as SupportIdentity) : null
}

async function saveIdentity(identity: SupportIdentity) {
  await SecureStore.setItemAsync(IDENTITY_KEY, JSON.stringify(identity))
}

export async function createSupportCase(
  input: {
    contact_name: string
    contact_email: string
    contact_phone?: string
    anonymous_device_id: string
    category: string
    subject: string
    message: string
    related?: { type: SupportLinkType; id: number }
  },
  token?: string | null,
): Promise<SupportCase & { accessToken: string }> {
  const res = await postJson<{
    success: true
    data: SupportCase & { accessToken: string }
  }>(
    "/v1/public/support",
    { ...input, channel: "customer-mobile" },
    token ? { Authorization: `Bearer ${token}` } : undefined,
  )

  await saveCaseToken(res.data.id, res.data.accessToken)
  await saveIdentity({ name: input.contact_name, email: input.contact_email })

  return res.data
}

/** The per-case token only exists on the phone that opened the case. Otherwise the account's own
 * token works for any case the list shows, such as one opened on the web. */
export async function getSupportCase(
  caseId: number,
  accountToken?: string | null,
): Promise<(SupportCase & { messages: SupportMessage[] }) | null> {
  const token = (await getStoredCaseToken(caseId)) ?? accountToken
  if (!token) return null
  return getJson(`/v1/public/support/${caseId}`, { Authorization: `Bearer ${token}` })
}

export async function replyToSupportCase(
  caseId: number,
  body: string,
  accountToken?: string | null,
): Promise<SupportMessage> {
  const token = (await getStoredCaseToken(caseId)) ?? accountToken
  if (!token) throw new Error("Missing access token for this case")

  const res = await postJson<{ success: true; data: SupportMessage }>(
    `/v1/public/support/${caseId}/messages`,
    { body },
    { Authorization: `Bearer ${token}` },
  )
  return res.data
}

/** What the advertiser can tag a request with, for this topic. */
export async function listSupportLinks(category: string, token: string | null): Promise<SupportLink[]> {
  if (!token) return []
  const res = await getJson<{ items: SupportLink[] }>(
    `/v1/customer/support-links?category=${encodeURIComponent(category)}`,
    { Authorization: `Bearer ${token}` },
  )
  return res.items
}

/** Cases are listed by account only; support is behind sign-in. */
export async function listMySupportCases(token?: string | null): Promise<SupportCase[]> {
  if (!token) return []
  const res = await getJson<{ items: SupportCase[] }>("/v1/public/support", {
    Authorization: `Bearer ${token}`,
  })
  return res.items
}
