import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Card, CardHeader, Divided, Icon, IconButton, InfoRow, Notice, Pill, Row, Screen, Text, radii, type as typeScale, useUi, type Tone } from "@workspace/mobile-ui"
import {
  bookingRows,
  campaignFundingLabel,
  checkCreativeForFormat,
  describeCampaignObjectives,
  formatBytes,
  formatDate,
  formatDateTime,
  formatRelativeTime,
  specsForFormat,
  type CampaignCreativeDto,
  type CampaignFeedbackDto,
  type CampaignFormat,
} from "@workspace/ops-contracts"
import { LINKED_KEEP_RUNNING, linkedCampaignRows, originalStoppedWarning } from "@workspace/ops-contracts/campaign-change-format"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { Linking, Pressable, ScrollView, View } from "react-native"

import { BookingCard } from "@/components/bookings/booking-card"
import { PhotoViewer, PrivateImage, type OpenPhoto } from "@/components/app/private-image"
import { SkeletonReview } from "@/components/app/skeleton"
import { ArtworkChangeCard } from "@/components/review/artwork-change-card"
import { ReviewActions, canDecide, type ReviewInput } from "@/components/review/review-actions"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { ORG_SUSPENDED_APPROVE, ORG_SUSPENDED_UNAPPROVE } from "@workspace/ops-contracts/account-control-ui"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"

const FORMAT_LABELS: Record<string, string> = {
  taxi_top: "Taxi-top LED",
  delivery_bike: "Delivery bike",
  both: "Taxi-top LED and delivery bike",
}

const STATUS: Record<string, { label: string; tone: Tone }> = {
  submitted: { label: "In review", tone: "review" },
  approved: { label: "Approved", tone: "good" },
  rejected: { label: "Rejected", tone: "bad" },
  changes_requested: { label: "Needs changes", tone: "review" },
}

const QUICK_REASONS = [
  { label: "Logo missing", text: "The logo is missing or cut off. Please resend the artwork with the full logo visible." },
  { label: "Text too small", text: "The text is too small to read from the road. Please make it larger." },
  { label: "Offer unclear", text: "The offer isn't clear. Please say what it is and how to get it." },
]

/** Dimensions against the panel's spec, with the same checker the upload was held to. */
function artworkSpec(creative: CampaignCreativeDto, format: CampaignFormat): { label: string; tone: Tone } {
  if (!creative.width || !creative.height) return { label: "Size unknown", tone: "bad" }
  const { level } = checkCreativeForFormat(format, creative.width, creative.height)
  const size = `${creative.width} × ${creative.height}`
  if (level === "fail") {
    const expected = specsForFormat(format)
      .map((spec) => spec.aspectLabel)
      .join(" or ")
    return { label: `${size} · needs ${expected}`, tone: "bad" }
  }
  return level === "warn" ? { label: `${size} · smaller than the screen`, tone: "review" } : { label: `${size} · fits the screen`, tone: "good" }
}

const artworkFile = (creative: CampaignCreativeDto) =>
  [
    creative.original_filename,
    formatBytes(creative.size_bytes),
    creative.duration_seconds ? `${Number(creative.duration_seconds).toFixed(1)}s` : null,
    creative.slot === "all" ? null : sentence(creative.slot),
  ]
    .filter(Boolean)
    .join(" · ")

export default function CampaignDetailScreen() {
  usePageHeader("Review")
  const { id: rawId } = useLocalSearchParams<{ id: string }>()
  const id = Number.parseInt(rawId ?? "", 10)
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()

  const detail = useQuery({
    queryKey: ["campaigns", "detail", id],
    queryFn: () => client.campaigns.get(id),
    enabled: Number.isFinite(id) && id > 0,
  })
  const review = useMutation<unknown, Error, ReviewInput>({
    mutationFn: (input) => client.campaigns.review(id, input),
    // Also when it failed: someone else may have decided first.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
  })

  const data = detail.data
  if (detail.isPending && Number.isFinite(id)) return <SkeletonReview />
  if (!data) {
    return (
      <Screen>
        <ApiErrorBanner message={detail.error ? formatOpsError(detail.error, API_URL) : "Campaign not found."} onRetry={() => void detail.refetch()} />
      </Screen>
    )
  }

  const status = STATUS[data.status] ?? { label: sentence(data.status), tone: "neutral" as const }
  const linked = linkedCampaignRows(data)
  const originalStopped = originalStoppedWarning(data)
  const sameArtwork = data.same_artwork_as
  const company = data.company_name ?? data.contact_name ?? "Advertiser"
  return (
    <Screen
      refreshing={detail.isRefetching}
      onRefresh={() => void detail.refetch()}
      footer={canDecide(data.status) ? (
        <ReviewActions
          status={data.status}
          name={`${data.name} · ${company}`}
          reader="advertiser"
          approving={data.funded_at ? "The advertiser is told straight away." : "The advertiser is told straight away. They haven't paid for this campaign yet."}
          quickReasons={QUICK_REASONS}
          review={review}
          noApproval={data.org_suspended ? ORG_SUSPENDED_APPROVE : undefined}
          unapproveWarning={data.org_suspended ? ORG_SUSPENDED_UNAPPROVE : undefined}
        />
      ) : undefined}
    >
      <Artwork campaignId={id} creatives={data.creatives} format={data.format as CampaignFormat} />

      <View style={{ gap: 6 }}>
        <Text style={typeScale.section} accessibilityRole="header">
          {data.name}
        </Text>
        <Submitted company={company} at={data.submitted_at} by={data.created_by_name} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Pill label={status.label} tone={status.tone} />
          <Pill label={campaignFundingLabel(data.funded_at, data.budget_kes)} tone={data.funded_at ? "good" : "neutral"} />
        </View>
      </View>

      {data.org_suspended && canDecide(data.status) ? (
        <Notice tone="review" icon="slash" title={data.status === "approved" ? ORG_SUSPENDED_UNAPPROVE : ORG_SUSPENDED_APPROVE} />
      ) : null}
      {originalStopped ? <Notice tone="review" icon="alert-triangle" title={originalStopped.title} detail={originalStopped.detail} /> : null}

      <ArtworkChangeCard campaign={data} />

      {data.review_reason ? <Notice tone="review" icon="message-square" title="Last note to the advertiser" detail={data.review_reason} /> : null}

      {data.booked_by_ops ? <BookingCard campaign={data} /> : null}

      <Card flush>
        <Divided>
          <InfoRow label="Markets" value={data.market ? sentence(data.market) : "Not given"} />
          {data.corridors ? <InfoRow label="Routes" value={data.corridors} /> : null}
          <InfoRow label="Format" value={FORMAT_LABELS[data.format] ?? sentence(data.format)} />
          <InfoRow label="Objectives" value={describeCampaignObjectives(data.objective)} />
          <InfoRow label="Dates" value={data.starts_on && data.ends_on ? `${formatDate(data.starts_on)} – ${formatDate(data.ends_on)}` : "Not chosen"} />
          {bookingRows(data).map(([label, value]) => (
            <InfoRow key={label} label={label} value={value} />
          ))}
          <InfoRow label="Budget" tone="money" value={data.budget_kes ? `KES ${Number(data.budget_kes).toLocaleString("en-KE")}` : "Not given"} />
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

      {data.feedback?.length ? (
        <Card flush>
          <CardHeader title="Advertiser feedback" />
          <Divided>
            {data.feedback.map((answer) => (
              <Feedback key={answer.id} answer={answer} />
            ))}
          </Divided>
        </Card>
      ) : null}

      {linked.length > 0 || sameArtwork ? (
        <Card flush>
          {linked.length > 0 ? (
            <>
              <CardHeader title="Linked campaigns" />
              <LinkedNote />
            </>
          ) : null}
          <Divided>
            {linked.map((row) => (
              <Row key={row.id} title={row.name} detail={row.detail} onPress={() => router.push(`/(ops)/campaigns/${row.id}` as never)} />
            ))}
            {sameArtwork ? (
              <Row
                icon="image"
                title="Same artwork as another campaign"
                detail={sameArtwork.name}
                onPress={() => router.push(`/(ops)/campaigns/${sameArtwork.id}` as never)}
              />
            ) : null}
          </Divided>
        </Card>
      ) : null}

      {data.notes ? (
        <Card>
          <Brief text={data.notes} />
        </Card>
      ) : null}

      <Card flush>
        <CardHeader title="Contact" action={data.org_id ? { label: "See advertiser", onPress: () => router.push(`/(ops)/advertiser-orgs/${data.org_id}` as never) } : undefined} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingTop: 4, paddingBottom: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={typeScale.row}>{data.contact_name ?? "No name given"}</Text>
            <ContactLine text={[data.contact_email, data.contact_phone].filter(Boolean).join(" · ") || "No email or phone"} />
          </View>
          {data.contact_email ? <IconButton icon="mail" label={`Email ${data.contact_email}`} onPress={() => void Linking.openURL(`mailto:${data.contact_email}`)} /> : null}
          {data.contact_phone ? <IconButton icon="phone" label={`Call ${data.contact_phone}`} onPress={() => void Linking.openURL(`tel:${data.contact_phone}`)} /> : null}
        </View>
      </Card>
    </Screen>
  )
}

function Submitted({ company, at, by }: { company: string; at: string | null; by: string | null }) {
  const ui = useUi()
  return (
    <Text style={{ ...typeScale.meta, color: ui.muted }}>
      {company}
      {at ? ` · submitted ${formatRelativeTime(at)}` : ""}
      {by && by !== company ? ` by ${by}` : ""}
    </Text>
  )
}

function Feedback({ answer }: { answer: CampaignFeedbackDto }) {
  const ui = useUi()
  return (
    <View style={{ gap: 2, paddingHorizontal: 14, paddingVertical: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <Text style={typeScale.row}>{answer.score} out of 5</Text>
        <Text style={{ ...typeScale.meta, color: ui.muted }}>{formatDate(answer.submitted_at)}</Text>
      </View>
      {answer.comment ? (
        <Text style={typeScale.body} selectable>
          {answer.comment}
        </Text>
      ) : null}
    </View>
  )
}

function LinkedNote() {
  const ui = useUi()
  return <Text style={{ ...typeScale.meta, color: ui.muted, paddingHorizontal: 14, paddingBottom: 4 }}>{LINKED_KEEP_RUNNING}</Text>
}

function Brief({ text }: { text: string }) {
  const ui = useUi()
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ ...typeScale.meta, fontWeight: "600", color: ui.muted }}>Advertiser&rsquo;s brief</Text>
      <Text style={typeScale.body} selectable>
        {text}
      </Text>
    </View>
  )
}

function ContactLine({ text }: { text: string }) {
  const ui = useUi()
  return (
    <Text style={{ ...typeScale.meta, color: ui.muted }} selectable>
      {text}
    </Text>
  )
}

/** The chosen piece large, the rest as thumbnails under it, and whether it fits the screens it's for. */
function Artwork({ campaignId, creatives, format }: { campaignId: number; creatives: CampaignCreativeDto[]; format: CampaignFormat }) {
  const ui = useUi()
  const client = useOpsClient()
  const [index, setIndex] = useState(0)
  const [open, setOpen] = useState<OpenPhoto | null>(null)
  const shown = creatives[Math.min(index, creatives.length - 1)]
  const frame = { height: 188, borderRadius: radii.card, borderWidth: 1, borderColor: ui.border, backgroundColor: ui.fill, overflow: "hidden" } as const

  if (!shown) {
    return (
      <View style={{ ...frame, alignItems: "center", justifyContent: "center", gap: 8 }}>
        <Icon name="image" size={24} color={ui.muted} />
        <Text style={{ ...typeScale.label, color: ui.muted }}>No artwork uploaded</Text>
      </View>
    )
  }
  const spec = artworkSpec(shown, format)
  const uri = client.campaigns.creativeFileUrl(campaignId, shown.id)
  const label = `Artwork ${creatives.indexOf(shown) + 1} of ${creatives.length}`
  return (
    <View style={{ gap: 8 }}>
      {shown.resource_type === "video" ? (
        <Pressable
          onPress={() => setOpen({ uri, label, video: true })}
          accessibilityRole="button"
          accessibilityLabel={`${label}. Play video`}
          style={{ ...frame, alignItems: "center", justifyContent: "center", gap: 8 }}
        >
          <Icon name="play-circle" size={32} color={ui.muted} />
          <Text style={{ ...typeScale.label, color: ui.muted }}>Play video</Text>
        </Pressable>
      ) : (
        <Pressable onPress={() => setOpen({ uri, label })} accessibilityRole="imagebutton" accessibilityLabel={`${label}. Open full size`} style={frame}>
          <PrivateImage uri={uri} label={label} contentFit="contain" style={{ flex: 1 }} />
        </Pressable>
      )}
      {creatives.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {creatives.map((creative, i) => (
            <Pressable
              key={creative.id}
              onPress={() => setIndex(i)}
              accessibilityRole="button"
              accessibilityState={{ selected: creative === shown }}
              accessibilityLabel={`Show artwork ${i + 1}${creative.resource_type === "video" ? ", a video" : ""}`}
              style={{
                width: 56,
                height: 56,
                borderRadius: radii.compact,
                borderWidth: creative === shown ? 2 : 1,
                borderColor: creative === shown ? ui.ink : ui.border,
                backgroundColor: ui.fill,
                overflow: "hidden",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {creative.resource_type === "video" ? (
                <Icon name="play" size={18} />
              ) : (
                <PrivateImage uri={client.campaigns.creativeFileUrl(campaignId, creative.id)} label="" style={{ width: "100%", height: "100%" }} />
              )}
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <Pill label={spec.label} tone={spec.tone} />
      <Text style={{ ...typeScale.meta, color: ui.muted }}>{artworkFile(shown)}</Text>
      <PhotoViewer photo={open} onClose={() => setOpen(null)} />
    </View>
  )
}
