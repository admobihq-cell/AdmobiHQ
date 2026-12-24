import * as WebBrowser from "expo-web-browser"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { Href, Router } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { AppState } from "react-native"

import { ANALYTICS_QUERY_KEY } from "@/lib/analytics-client"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { authedFetch, jsonInit, type GetToken } from "@/lib/campaigns-client"

export type CheckoutStart = { authorizationUrl: string; reference: string; amountKes: number }
export type PaymentStatus = "pending" | "success" | "failed" | "abandoned" | "amount_mismatch"

const POLL_MS = 3_000
const POLL_FOR_MS = 5 * 60_000

export type PaymentView = {
  status: PaymentStatus
  amountKes: number
  campaignId: number | null
  invoiceId: number | null
  /** Receipt fields; null until Paystack confirms. */
  reference: string
  channel: string | null
  paidAt: string | null
  invoiceNumber: string | null
}

export async function checkoutCampaign(getToken: GetToken, campaignId: number): Promise<CheckoutStart> {
  return (await authedFetch(getToken, `/v1/customer/campaigns/${campaignId}/checkout`, { method: "POST" })).json()
}

export async function startTopUp(getToken: GetToken, amountKes: number): Promise<CheckoutStart> {
  return (await authedFetch(getToken, "/v1/customer/payments/top-up", jsonInit("POST", { amountKes }))).json()
}

/**
 * Puts the waiting screen up, then Paystack's hosted checkout over it in the in-app browser.
 * The waiting screen does the checking, so it doesn't matter how the browser gets closed, or
 * that Android reports it as opened rather than closed.
 */
export async function openCheckout(router: Router, start: CheckoutStart, { replace = false } = {}) {
  const href = `/wallet/payment/${encodeURIComponent(start.reference)}?amount=${start.amountKes}` as Href
  if (replace) router.replace(href)
  else router.push(href)
  await WebBrowser.openBrowserAsync(start.authorizationUrl)
}

/**
 * One payment, checked every 3 s until it settles or 5 minutes pass. The clock restarts when the
 * person comes back to the app, since they may have spent longer than that on Paystack's page.
 */
export function usePayment(reference: string | undefined) {
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const [since, setSince] = useState(() => Date.now())
  const query = useQuery({
    queryKey: ["customer-payment", reference],
    queryFn: async (): Promise<PaymentView> =>
      (await authedFetch(getToken, `/v1/customer/payments/${encodeURIComponent(reference!)}`)).json(),
    enabled: Boolean(reference),
    staleTime: 0,
    refetchInterval: (q) =>
      (q.state.data?.status ?? "pending") === "pending" && Date.now() - since < POLL_FOR_MS ? POLL_MS : false,
  })
  const { refetch } = query

  function checkAgain() {
    setSince(Date.now())
    void refetch()
  }
  const checkAgainRef = useRef(checkAgain)
  useEffect(() => {
    checkAgainRef.current = checkAgain
  })
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") checkAgainRef.current()
    })
    return () => sub.remove()
  }, [])

  // Money moved: balances, ledgers and the campaign itself are stale.
  const paid = query.data?.status === "success"
  useEffect(() => {
    if (!paid) return
    for (const queryKey of [ANALYTICS_QUERY_KEY, ["customer-campaigns"], ["customer-campaign"]]) {
      void queryClient.invalidateQueries({ queryKey })
    }
  }, [paid, queryClient])

  const lastCheck = Math.max(query.dataUpdatedAt, query.errorUpdatedAt)
  const gaveUp = query.data?.status === "pending" && lastCheck - since >= POLL_FOR_MS
  return { ...query, gaveUp, checkAgain }
}

/** Opens a billing support case for ops; the money moves once they approve it. */
export async function requestRefund(getToken: GetToken, input: { amountKes: number; note?: string }): Promise<{ caseId: number }> {
  return (await authedFetch(getToken, "/v1/customer/payments/refund-request", jsonInit("POST", input))).json()
}

/** `dueKes` from a 402 submit response, if the error carries one. */
export function dueKesOf(error: unknown): number | null {
  const due = (error as { body?: { dueKes?: unknown } } | null)?.body?.dueKes
  return typeof due === "number" ? due : null
}

/** `owedKes` from a 402 submit response: how far below zero the balance is (0 when it isn't). */
export function owedKesOf(error: unknown): number {
  const owed = (error as { body?: { owedKes?: unknown } } | null)?.body?.owedKes
  return typeof owed === "number" ? owed : 0
}
