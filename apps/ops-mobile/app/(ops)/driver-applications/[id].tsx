import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Card, CardHeader, Divided, IconButton, InfoRow, Notice, Pill, Row, Screen, Text, radii, type as typeScale, useUi, type Tone, SecretRow } from "@workspace/mobile-ui"
import { formatDateTime, formatRelativeTime } from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { Linking, Pressable, View } from "react-native"

import { Avatar, initialsOf } from "@/components/app/header-actions"
import { PhotoViewer, PrivateImage, type OpenPhoto } from "@/components/app/private-image"
import { SectionLabel } from "@/components/app/section-label"
import { SkeletonDetailRecord } from "@/components/app/skeleton"
import { ReviewActions, canDecide, type ReviewInput } from "@/components/review/review-actions"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useCan, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"

const DOCUMENT_LABELS: Record<string, string> = {
  national_id: "National ID",
  profile_photo: "Profile photo",
  kra_pin_certificate: "KRA PIN certificate",
  payout_proof: "Payout proof",
}

const STATUS: Record<string, { label: string; tone: Tone }> = {
  submitted: { label: "In review", tone: "review" },
  approved: { label: "Approved", tone: "good" },
  rejected: { label: "Rejected", tone: "bad" },
  changes_requested: { label: "Needs changes", tone: "review" },
}

const QUICK_REASONS = [
  { label: "ID photo unclear", text: "We can't read your ID photo. Please take it again in good light with all four corners showing." },
  { label: "Names don't match", text: "The name on your ID doesn't match the name on your payout account. Please correct it." },
  { label: "KRA PIN certificate", text: "Please upload your KRA PIN certificate again. The one we have can't be read." },
]

export default function DriverApplicationDetailScreen() {
  usePageHeader("Review")
  const ui = useUi()
  const { id: rawId } = useLocalSearchParams<{ id: string }>()
  const id = Number.parseInt(rawId ?? "", 10)
  const client = useOpsClient()
  const router = useRouter()
  const isAdmin = useCan()("admin")
  const queryClient = useQueryClient()
  const [open, setOpen] = useState<OpenPhoto | null>(null)

  const detail = useQuery({
    queryKey: ["driver-applications", "detail", id],
    queryFn: () => client.driverApplications.get(id),
    enabled: Number.isFinite(id) && id > 0,
  })
  const review = useMutation<unknown, Error, ReviewInput>({
    mutationFn: (input) => client.driverApplications.review(id, input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["driver-applications"] }),
  })

  const data = detail.data
  if (detail.isPending && Number.isFinite(id)) return <SkeletonDetailRecord sections={[5]} actions={1} />
  if (!data) {
    return (
      <Screen>
        <ApiErrorBanner message={detail.error ? formatOpsError(detail.error, API_URL) : "Application not found."} onRetry={() => void detail.refetch()} />
      </Screen>
    )
  }

  const name = data.full_name ?? "Driver application"
  const status = STATUS[data.status] ?? { label: sentence(data.status), tone: "neutral" as const }
  const byBank = data.payout_method === "bank"
  const payoutTo = byBank ? data.payout_bank_account : data.payout_method === "mpesa" ? data.payout_mpesa_msisdn : null
  const payoutLabel = byBank ? `Payout, ${data.payout_bank_name ?? "bank"}` : data.payout_method === "mpesa" ? "Payout, M-Pesa" : "Payout"

  return (
    <Screen
      refreshing={detail.isRefetching}
      onRefresh={() => void detail.refetch()}
      footer={canDecide(data.status) ? (
        <ReviewActions
          status={data.status}
          name={name}
          reader="driver"
          approving="The driver is told straight away."
          quickReasons={QUICK_REASONS}
          review={review}
        />
      ) : undefined}
    >
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Avatar initials={initialsOf(name)} size={48} soft />
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <Text style={typeScale.section} accessibilityRole="header">
            {name}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Pill label={status.label} tone={status.tone} />
            {data.submitted_at ? <Text style={{ ...typeScale.meta, color: ui.muted }}>Sent {formatRelativeTime(data.submitted_at)}</Text> : null}
          </View>
        </View>
        {data.phone ? <IconButton icon="phone" label={`Call ${data.phone}`} onPress={() => void Linking.openURL(`tel:${data.phone}`)} /> : null}
      </View>

      {/* Banning, suspending and holding payouts are on the person's page, for admins. */}
      {isAdmin && data.clerk_user_id ? (
        <Card flush>
          <Row icon="shield" title="Account and access" detail="Ban, suspend, hold payouts, notes" onPress={() => router.push(`/(ops)/users/drivers/${data.clerk_user_id}` as never)} />
        </Card>
      ) : null}

      {data.rejection_reason ? <Notice tone="review" icon="message-square" title="Last note to the driver" detail={data.rejection_reason} /> : null}

      <Card flush>
        <CardHeader title="Details" />
        <Divided>
          <InfoRow label="Phone" value={data.phone ?? "Not given"} />
          <InfoRow label="City" value={data.city ? sentence(data.city) : "Not given"} />
          {data.national_id_number ? <SecretRow label="National ID" value={data.national_id_number} /> : <InfoRow label="National ID" value="Not given" />}
          {data.kra_pin ? <SecretRow label="KRA PIN" value={data.kra_pin} /> : <InfoRow label="KRA PIN" value="Not given" />}
          {payoutTo ? <SecretRow label={payoutLabel} value={payoutTo} /> : <InfoRow label={payoutLabel} value="Not given" />}
        </Divided>
      </Card>

      <Card flush>
        <CardHeader title="Timeline" />
        <Divided>
          <InfoRow label="Created" value={formatDateTime(data.created_at)} />
          <InfoRow label="Submitted" value={data.submitted_at ? formatDateTime(data.submitted_at) : "Not yet"} />
          <InfoRow label="Reviewed" value={data.reviewed_at ? formatDateTime(data.reviewed_at) : "Not yet"} />
          <InfoRow label="Last updated" value={formatDateTime(data.updated_at)} />
        </Divided>
      </Card>

      <SectionLabel title="Documents" />
      {data.documents.length === 0 ? (
        <Text style={{ ...typeScale.body, color: ui.muted }}>No documents uploaded yet.</Text>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 }}>
          {data.documents.map((doc) => {
            const label = DOCUMENT_LABELS[doc.type] ?? sentence(doc.type)
            const uri = client.driverApplications.documentFileUrl(id, doc.id)
            return (
              <Pressable key={doc.id} onPress={() => setOpen({ uri, label })} accessibilityRole="imagebutton" accessibilityLabel={`${label}. Open full size`} style={{ width: "48.5%", gap: 6 }}>
                <PrivateImage uri={uri} label={label} style={{ height: 124, borderRadius: radii.button, borderWidth: 1, borderColor: ui.border, backgroundColor: ui.fill }} />
                <Text style={typeScale.label}>{label}</Text>
              </Pressable>
            )
          })}
        </View>
      )}
      <PhotoViewer photo={open} onClose={() => setOpen(null)} />
    </Screen>
  )
}
