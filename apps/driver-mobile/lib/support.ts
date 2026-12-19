import AsyncStorage from "@react-native-async-storage/async-storage"
import * as SecureStore from "expo-secure-store"

import { EXPO_PUBLIC_API_URL } from "@/lib/env"

const API_URL = EXPO_PUBLIC_API_URL ?? "http://localhost:3003"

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

export type SupportIdentity = { name: string; email: string; token?: string }

async function postJson<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`Request to ${path} failed with status ${res.status}`)
  return (await res.json()) as T
}

async function getJson<T>(path: string, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { headers })
  if (!res.ok) throw new Error(`Request to ${path} failed with status ${res.status}`)
  return (await res.json()) as T
}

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

// Merges rather than overwrites: a case created from a device that already
// has a stored identity token won't get a fresh one from the API (see
// mintIdentityTokenIfAbsent), so a naive overwrite here would wipe it out.
async function saveIdentity(identity: SupportIdentity) {
  const existing = await getStoredIdentity()
  const merged: SupportIdentity = { ...identity, token: identity.token ?? existing?.token }
  await SecureStore.setItemAsync(IDENTITY_KEY, JSON.stringify(merged))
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
  },
  token?: string | null,
): Promise<SupportCase & { accessToken: string }> {
  const res = await postJson<{
    success: true
    data: SupportCase & { accessToken: string; identityToken?: string }
  }>(
    "/v1/public/support",
    { ...input, channel: "driver-mobile" },
    token ? { Authorization: `Bearer ${token}` } : undefined,
  )

  await saveCaseToken(res.data.id, res.data.accessToken)
  await saveIdentity({
    name: input.contact_name,
    email: input.contact_email,
    token: res.data.identityToken,
  })

  return res.data
}

export async function getSupportCase(
  caseId: number,
): Promise<(SupportCase & { messages: SupportMessage[] }) | null> {
  const token = await getStoredCaseToken(caseId)
  if (!token) return null
  return getJson(`/v1/public/support/${caseId}`, { Authorization: `Bearer ${token}` })
}

export async function replyToSupportCase(caseId: number, body: string): Promise<SupportMessage> {
  const token = await getStoredCaseToken(caseId)
  if (!token) throw new Error("Missing access token for this case")

  const res = await postJson<{ success: true; data: SupportMessage }>(
    `/v1/public/support/${caseId}/messages`,
    { body },
    { Authorization: `Bearer ${token}` },
  )
  return res.data
}

export async function listMySupportCases(token?: string | null): Promise<SupportCase[]> {
  if (token) {
    const res = await getJson<{ items: SupportCase[] }>("/v1/public/support", {
      Authorization: `Bearer ${token}`,
    })
    return res.items
  }

  const identity = await getStoredIdentity()
  if (!identity?.token) return []

  const res = await getJson<{ items: SupportCase[] }>(
    `/v1/public/support?email=${encodeURIComponent(identity.email)}`,
    { Authorization: `Bearer ${identity.token}` },
  )
  return res.items
}
