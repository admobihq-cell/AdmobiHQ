"use client"

import { useAuth } from "@clerk/nextjs"
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import type { CheckoutStartDto, CustomerBillingDocumentDto, DocumentDecisionInput } from "@workspace/ops-contracts"
import { assertCheckoutAmount, type DocumentCheck } from "@workspace/ops-contracts/billing-format"

import { ANALYTICS_QUERY_KEY } from "@/lib/analytics-client"
import { authedFetch, jsonInit, type CheckoutStart } from "@/lib/campaigns-client"
import { useResetOnReturn } from "@/lib/use-reset-on-return"

export type PaymentStatusView = {
  status: "pending" | "success" | "failed" | "abandoned" | "amount_mismatch"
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

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong")
const POLL_MS = 3_000
const POLL_FOR_MS = 5 * 60_000

/** Standalone top-up: opens Paystack checkout and leaves the page for it. */
export function useTopUp() {
  const { getToken } = useAuth()
  const topUp = useMutation({
    mutationFn: async (amountKes: number): Promise<CheckoutStart> =>
      (await authedFetch(getToken, "/v1/customer/payments/top-up", jsonInit("POST", { amountKes }))).json(),
    onSuccess: ({ authorizationUrl }) => window.location.assign(authorizationUrl),
    onError: (error) => toast.error(messageOf(error)),
  })
  useResetOnReturn(topUp.reset)
  return topUp
}

/** Polls a payment every 3 s until it settles or fails, for up to 5 minutes. */
export function usePaymentStatus(reference: string | null) {
  const { getToken, isLoaded } = useAuth()
  const queryClient = useQueryClient()
  const [startedAt] = useState(() => Date.now())
  const query = useQuery({
    queryKey: ["customer-payment", reference],
    queryFn: async (): Promise<PaymentStatusView> => {
      const view: PaymentStatusView = await (
        await authedFetch(getToken, `/v1/customer/payments/${encodeURIComponent(reference!)}`)
      ).json()
      // Money moved: balances, ledgers and the campaign itself are stale.
      if (view.status === "success") {
        void queryClient.invalidateQueries({ queryKey: ANALYTICS_QUERY_KEY })
        void queryClient.invalidateQueries({ queryKey: ["customer-campaigns"] })
        void queryClient.invalidateQueries({ queryKey: ["customer-campaign"] })
      }
      return view
    },
    enabled: Boolean(reference) && isLoaded,
    refetchInterval: (query) =>
      query.state.data?.status === "pending" && Date.now() - startedAt < POLL_FOR_MS ? POLL_MS : false,
    retry: 2,
  })
  // Polling stopped with the payment still pending: the webhook or the nightly cron will finish it.
  const gaveUp = query.data?.status === "pending" && query.dataUpdatedAt - startedAt >= POLL_FOR_MS
  // When it was first seen paid: only what is read after that includes the payment.
  const [paidSeenAt, setPaidSeenAt] = useState<number | null>(null)
  if (paidSeenAt === null && query.data?.status === "success") setPaidSeenAt(query.dataUpdatedAt)
  return { ...query, gaveUp, paidSeenAt }
}

/** "Request refund": opens a billing support case for ops. */
export function useRequestRefund() {
  const { getToken } = useAuth()
  return useMutation({
    mutationFn: async (input: { amountKes: number; note?: string }) =>
      (await authedFetch(getToken, "/v1/customer/payments/refund-request", jsonInit("POST", input))).json(),
    onSuccess: () => toast.success("Refund requested. Our team will be in touch."),
    onError: (error) => toast.error(messageOf(error)),
  })
}

const DOCUMENTS_KEY = [...ANALYTICS_QUERY_KEY, "billing-documents"]

/**
 * Pay an invoice or answer a quote. When either goes wrong the documents are read again, because a lost connection
 * doesn't say whether it went through; `check` is how far that is, and nothing can be pressed until it ends.
 */
export function useDocumentActions(id: number) {
  const { getToken } = useAuth()
  const queryClient = useQueryClient()
  const [check, setCheck] = useState<DocumentCheck>("checking")
  const mutationKey = ["document-action", id]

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
    mutationFn: async (saidKes: number): Promise<CheckoutStartDto> => {
      const start: CheckoutStartDto = await (
        await authedFetch(getToken, `/v1/customer/finance/documents/${id}/checkout`, { method: "POST" })
      ).json()
      assertCheckoutAmount(start, saidKes)
      return start
    },
  })
  const answer = useMutation({
    ...shared,
    mutationFn: async (input: DocumentDecisionInput): Promise<CustomerBillingDocumentDto> =>
      (await authedFetch(getToken, `/v1/customer/finance/documents/${id}/decision`, jsonInit("POST", input))).json(),
    onSuccess: (next) => {
      queryClient.setQueryData<CustomerBillingDocumentDto[]>(DOCUMENTS_KEY, (docs) => docs?.map((d) => (d.id === next.id ? next : d)))
      void queryClient.invalidateQueries({ queryKey: DOCUMENTS_KEY })
    },
  })
  useResetOnReturn(pay.reset)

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
      // Read at the press, not at the last render, so a fast second click finds the first.
      if (busy || queryClient.isMutating({ mutationKey })) return
      answer.reset()
      // Given here, not to useMutation: it must not run once the sheet is closed, which says they changed their mind.
      pay.mutate(saidKes, { onSuccess: ({ authorizationUrl }) => window.location.assign(authorizationUrl) })
    },
    answer: (input: DocumentDecisionInput, onDone: () => void) => {
      if (busy || queryClient.isMutating({ mutationKey })) return
      pay.reset()
      answer.mutate(input, { onSuccess: onDone })
    },
  }
}
