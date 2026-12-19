"use client"

import { useCallback } from "react"
import { useAuth, useReverification } from "@clerk/nextjs"

import { apiPublicUrl } from "@/lib/site-urls"

type ReverificationHint = { clerk_error: { type: "forbidden"; reason: "reverification-error" } }

function isReverificationHint(body: unknown): body is ReverificationHint {
  return (body as ReverificationHint | null)?.clerk_error?.reason === "reverification-error"
}

/**
 * Calls a privacy route (data export, account deletion). Those routes refuse
 * unless the user confirmed their identity in the last 10 minutes; when they
 * do, Clerk's useReverification opens its verify dialog (emailed code or
 * password) and retries the request once the user is through.
 * Resolves with the response body; rejects with the API's error message, or
 * with code "reverification_cancelled" when the user closes the dialog.
 */
export function useVerifiedPrivacyRequest(): (path: string, init?: RequestInit) => Promise<Blob> {
  const { getToken } = useAuth()
  const request = useReverification(async (path: string, init?: RequestInit) => {
    // Skip the cache: after verifying, the retry needs a token carrying the fresh verification time.
    const token = await getToken({ skipCache: true })
    const headers = new Headers(init?.headers)
    if (token) headers.set("Authorization", `Bearer ${token}`)
    const res = await fetch(`${apiPublicUrl()}${path}`, { ...init, headers })
    if (res.ok) return { blob: await res.blob() }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    if (isReverificationHint(body)) return body
    throw new Error(body?.error ?? `Request failed (${res.status})`)
  })
  return useCallback(async (path, init) => {
    const result = await request(path, init)
    if (isReverificationHint(result)) throw new Error("Please confirm it's you and try again.")
    return result.blob
  }, [request])
}

export function isVerificationCancelled(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "reverification_cancelled"
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}
