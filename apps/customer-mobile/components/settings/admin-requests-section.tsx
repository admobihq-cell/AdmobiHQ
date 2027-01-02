import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"
import { Card, LoadError, Notice, Text, type, useUi, BlockableButton } from "@workspace/mobile-ui"
import type { AdvertiserAdminRequestDto } from "@workspace/ops-contracts"

import { Field } from "@/components/ui/field"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { listAdminRequests, requestAdminAccess, reviewAdminRequest } from "@/lib/org-client"

export const ADMIN_REQUESTS_KEY = ["customer-org-admin-requests"] as const
/** The API's minimum for a reason. */
const REASON_MIN = 10

function useRefresh() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all(
      [ADMIN_REQUESTS_KEY, ["customer-org"], ["customer-org-members"]].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    )
}

function Review({ request }: { request: AdvertiserAdminRequestDto }) {
  const ui = useUi()
  const getToken = useTokenGetter()
  const refresh = useRefresh()
  const [note, setNote] = useState("")
  const [declining, setDeclining] = useState(false)
  const review = useMutation({
    mutationFn: (decision: "approve" | "deny") =>
      reviewAdminRequest(getToken, request.id, { decision, note: note.trim() || undefined }),
    onSuccess: refresh,
  })
  return (
    <Card>
      <Text style={type.section}>{request.name ?? request.email ?? "A teammate"} wants to be an admin</Text>
      <Text style={type.body}>{request.reason}</Text>
      <Text style={{ ...type.meta, color: ui.muted }}>Admins can manage the team and billing, and submit campaigns.</Text>
      {declining ? (
        <Field label="Why not?" value={note} onChangeText={setNote} multiline hint="They'll see this." />
      ) : null}
      {review.error ? <LoadError message={review.error.message} /> : null}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <BlockableButton
          sends
          size="medium"
          kind="secondary"
          label="Decline"
          disabled={review.isPending || (declining && !note.trim())}
          loading={review.isPending && review.variables === "deny"}
          onPress={() => (declining ? review.mutate("deny") : setDeclining(true))}
          style={{ flex: 1 }}
        />
        <BlockableButton
          sends
          size="medium"
          label={declining ? "Back" : "Make admin"}
          disabled={review.isPending}
          loading={review.isPending && review.variables === "approve"}
          onPress={() => (declining ? setDeclining(false) : review.mutate("approve"))}
          style={{ flex: 1 }}
        />
      </View>
    </Card>
  )
}

function AskForAccess({ requests }: { requests: AdvertiserAdminRequestDto[] }) {
  const ui = useUi()
  const getToken = useTokenGetter()
  const refresh = useRefresh()
  const [reason, setReason] = useState("")
  const ask = useMutation({
    mutationFn: () => requestAdminAccess(getToken, { reason: reason.trim() }),
    onSuccess: async () => {
      setReason("")
      await refresh()
    },
  })
  const pending = requests.find((r) => r.status === "pending")
  const last = requests.find((r) => r.status !== "pending")
  return (
    <>
      {pending ? (
        <Notice tone="review" icon="clock" title="Your admin request is waiting" detail={pending.reason} />
      ) : (
        <Card>
          <Text style={type.section}>Need admin access?</Text>
          <Text style={{ ...type.body, color: ui.muted }}>
            Only admins can invite people or change roles. Say why you need it and an admin will decide.
          </Text>
          <Field
            label="Your reason"
            value={reason}
            onChangeText={setReason}
            multiline
            placeholder="I need to submit campaigns while Jane is away."
            problem={ask.error?.message}
          />
          <BlockableButton
            sends
            label="Ask for admin access"
            disabled={reason.trim().length < REASON_MIN}
            loading={ask.isPending}
            onPress={() => ask.mutate()}
          />
        </Card>
      )}
      {last && !pending ? (
        <Notice
          icon={last.status === "approved" ? "check-circle" : "info"}
          tone={last.status === "approved" ? "good" : "neutral"}
          title={
            last.status === "withdrawn"
              ? "Your last request was withdrawn"
              : `${last.reviewedByName ?? "An admin"} ${last.status === "approved" ? "approved" : "declined"} your last request`
          }
          detail={last.reviewNote ?? last.reason}
        />
      ) : null}
    </>
  )
}

/** Admins see requests to review; everyone else can make one. */
export function AdminRequestsSection({ canReview }: { canReview: boolean }) {
  const getToken = useTokenGetter()
  const query = useQuery({ queryKey: ADMIN_REQUESTS_KEY, queryFn: () => listAdminRequests(getToken), retry: false })
  if (query.isError) return <LoadError message={query.error.message} onRetry={() => void query.refetch()} />
  if (!query.data) return null
  if (!canReview) return <AskForAccess requests={query.data} />
  return (
    <>
      {query.data
        .filter((r) => r.status === "pending")
        .map((r) => (
          <Review key={r.id} request={r} />
        ))}
    </>
  )
}
