import * as WebBrowser from "expo-web-browser"
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Href, Router } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { AppState, Linking } from "react-native"
import type { CustomerBillingDocumentDto, DocumentDecisionInput } from "@workspace/ops-contracts"
import { assertCheckoutAmount, type DocumentCheck } from "@workspace/ops-contracts/billing-format"

import { ANALYTICS_QUERY_KEY } from "@/lib/analytics-client"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { authedFetch, jsonInit, timeoutSignal, type GetToken } from "@/lib/campaigns-client"

export type CheckoutStart = { authorizationUrl: string; reference: string; amountKes: number }
export type PaymentStatus = "pending" | "success" | "failed" | "abandoned" | "amount_mismatch"

const POLL_MS = 3_000
/** Nothing is asked again while a check is out, so a lost one may not hold the rest up for long. */
const CHECK_TIMEOUT_MS = 15_000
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
  /** False when the money arrived but the campaign still has to be submitted. Null for a top-up. */
  campaignSubmitted: boolean | null
  /** Set when it paid an invoice ops sent: none of it is balance. */
  billingDocumentId?: number | null
  documentNumber?: string | null
}

export async function checkoutCampaign(getToken: GetToken, campaignId: number): Promise<CheckoutStart> {
  return (await authedFetch(getToken, `/v1/customer/campaigns/${campaignId}/checkout?from=app`, { method: "POST" })).json()
}

export async function startTopUp(getToken: GetToken, amountKes: number): Promise<CheckoutStart> {
  return (await authedFetch(getToken, "/v1/customer/payments/top-up?from=app", jsonInit("POST", { amountKes }))).json()
}

/** Paystack pages opened since launch, so the waiting screen can reopen one. Kept here and not in the
 * link, which anyone could write. */
const checkoutUrls = new Map<string, string>()

export const checkoutUrlFor = (reference: string | undefined) => checkoutUrls.get(reference ?? "")

/**
 * The in-app browser, or the phone's own when that can't open. In the app's own task, so coming back is not
 * a switch between two apps, which Android covers with the launch screen.
 */
export async function openPaystack(url: string) {
  await WebBrowser.openBrowserAsync(url, { createTask: false }).catch(() => Linking.openURL(url).catch(() => {}))
}

/**
 * Puts the waiting screen up, then Paystack's hosted checkout over it in the in-app browser.
 * Paystack ends on a page that opens the app again (`from=app`; see +native-intent). The waiting
 * screen does the checking, so it doesn't matter how the browser gets closed, or
 * that Android reports it as opened rather than closed.
 */
export async function openCheckout(router: Router, start: CheckoutStart, { replace = false, invoice }: { replace?: boolean; /** Its number. */ invoice?: string } = {}) {
  const paying = invoice ? `&invoice=${encodeURIComponent(invoice)}` : ""
  const href = `/wallet/payment/${encodeURIComponent(start.reference)}?amount=${start.amountKes}${paying}` as Href
  if (replace) router.replace(href)
  else router.push(href)
  checkoutUrls.set(start.reference, start.authorizationUrl)
  // iOS drops a browser opened over a sheet that is still closing, so let it finish.
  await new Promise((resolve) => setTimeout(resolve, 350))
  await openPaystack(start.authorizationUrl)
}

export const isNotFound = (error: unknown) => (error as { status?: number } | null)?.status === 404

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
      (await authedFetch(getToken, `/v1/customer/payments/${encodeURIComponent(reference!)}`, { signal: timeoutSignal(CHECK_TIMEOUT_MS) })).json(),
    enabled: Boolean(reference),
    staleTime: 0,
    refetchInterval: (q) =>
      // 404: there is no such payment, or this person can't see it. Asking again won't change that.
      !isNotFound(q.state.error) && (q.state.data?.status ?? "pending") === "pending" && Date.now() - since < POLL_FOR_MS ? POLL_MS : false,
  })
  const { refetch } = query

  function checkAgain() {
    setSince(Date.now())
    // Android puts the app to sleep behind Paystack's page, and the answer to a check made just before never arrives.
    // Before the first answer, refetch would only wait for that one.
    void queryClient.cancelQueries({ queryKey: ["customer-payment", reference] }).then(() => refetch())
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

  // When it was first seen paid: only what is read after that includes the payment.
  const [paidSeenAt, setPaidSeenAt] = useState<number | null>(null)
  if (paidSeenAt === null && paid) setPaidSeenAt(query.dataUpdatedAt)

  const lastCheck = Math.max(query.dataUpdatedAt, query.errorUpdatedAt)
  const gaveUp = query.data?.status === "pending" && lastCheck - since >= POLL_FOR_MS
  return { ...query, gaveUp, checkAgain, paidSeenAt }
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

const DOCUMENTS_KEY = [...ANALYTICS_QUERY_KEY, "billing-documents"]

/**
 * Pay an invoice or answer a quote: the twin of customer-web's hook. When either goes wrong the documents are read
 * again, because a lost connection doesn't say whether it went through; `check` is how far that is, and nothing can
 * be pressed until it ends.
 */
export function useDocumentActions(doc: Pick<CustomerBillingDocumentDto, "id">, onCheckout: (start: CheckoutStart) => void) {
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const [check, setCheck] = useState<DocumentCheck>("checking")
  const mutationKey = ["document-action", doc.id]

  const shared = {
    mutationKey,
    // Offline it fails now. Waiting for a connection would open a payment page minutes after the press.
    networkMode: "always" as const,
    onMutate: () => setCheck("checking"),
    onError: () =>
      void queryClient.refetchQueries({ queryKey: DOCUMENTS_KEY }, { throwOnError: true }).then(
        // Offline the read is put off, and ends here without one.
        () => setCheck(queryClient.getQueryState(DOCUMENTS_KEY)?.fetchStatus === "idle" ? "checked" : "unchecked"),
        () => setCheck("unchecked"),
      ),
  }
  const pay = useMutation({
    ...shared,
    mutationFn: async (saidKes: number): Promise<CheckoutStart> => {
      const start: CheckoutStart = await (
        await authedFetch(getToken, `/v1/customer/finance/documents/${doc.id}/checkout?from=app`, { method: "POST" })
      ).json()
      assertCheckoutAmount(start, saidKes)
      return start
    },
  })
  const answer = useMutation({
    ...shared,
    mutationFn: async (input: DocumentDecisionInput): Promise<CustomerBillingDocumentDto> =>
      (await authedFetch(getToken, `/v1/customer/finance/documents/${doc.id}/decision`, jsonInit("POST", input))).json(),
    onSuccess: (next) => {
      queryClient.setQueryData<CustomerBillingDocumentDto[]>(DOCUMENTS_KEY, (docs) => docs?.map((d) => (d.id === next.id ? next : d)))
      void queryClient.invalidateQueries({ queryKey: DOCUMENTS_KEY })
    },
  })

  const error = pay.error ?? answer.error
  // Counted across the app, so closing and reopening the sheet doesn't free the button.
  const running = useIsMutating({ mutationKey }) > 0
  const busy = running || pay.isSuccess || (error !== null && check === "checking")
  return {
    error,
    check,
    busy,
    paying: pay.isPending || pay.isSuccess,
    answering: answer.isPending,
    /** `saidKes` is the amount on the button. */
    pay: (saidKes: number) => {
      // Read at the press, not at the last render, so a fast second tap finds the first.
      if (busy || queryClient.isMutating({ mutationKey })) return
      answer.reset()
      // Given here, not to useMutation: it must not run once the sheet is closed, which says they changed their mind.
      pay.mutate(saidKes, { onSuccess: onCheckout })
    },
    answer: (input: DocumentDecisionInput, onDone: () => void) => {
      if (busy || queryClient.isMutating({ mutationKey })) return
      pay.reset()
      answer.mutate(input, { onSuccess: onDone })
    },
  }
}
