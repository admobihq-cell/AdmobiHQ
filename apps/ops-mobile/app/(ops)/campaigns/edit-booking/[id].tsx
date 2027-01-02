import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, LoadError, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { bookingBriefFrom, readBookingBrief, readBookingContact, type BookingUpdateInput, type CampaignDto, type OpsBookingDto } from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { SkeletonFormRecord } from "@/components/app/skeleton"
import { BriefFields, ContactFields } from "@/components/bookings/booking-fields"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useLeaveGuard } from "@/lib/use-leave-guard"

export default function EditBookingScreen() {
  usePageHeader("Edit booking")
  const id = Number(useLocalSearchParams<{ id: string }>().id)
  const client = useOpsClient()
  const campaign = useQuery({ queryKey: ["campaigns", "detail", id], queryFn: () => client.campaigns.get(id) })
  const booking = useQuery({ queryKey: ["campaigns", "booking", id], queryFn: () => client.bookings.get(id) })
  if (campaign.data && booking.data) return <EditForm campaign={campaign.data} booking={booking.data} />
  const error = campaign.error ?? booking.error
  if (!error) return <SkeletonFormRecord />
  return (
    <Screen>
      <LoadError
        message={formatOpsError(error, API_URL)}
        onRetry={() => {
          void campaign.refetch()
          void booking.refetch()
        }}
      />
    </Screen>
  )
}

function EditForm({ campaign, booking }: { campaign: CampaignDto; booking: OpsBookingDto }) {
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [was] = useState(() => ({ brief: bookingBriefFrom(campaign), contact: { contactName: booking.contactName ?? "", email: booking.email ?? "", phone: booking.phone ?? "" } }))
  const [brief, setBrief] = useState(was.brief)
  const [contact, setContact] = useState(was.contact)
  const [problem, setProblem] = useState<string | null>(null)
  const briefChanged = JSON.stringify(brief) !== JSON.stringify(was.brief)
  const contactChanged = JSON.stringify(contact) !== JSON.stringify(was.contact)
  const allowLeaving = useLeaveGuard(briefChanged || contactChanged)

  const save = useMutation({
    mutationFn: (body: BookingUpdateInput) => client.bookings.update(campaign.id, body),
    onSuccess: () => {
      allowLeaving()
      router.back()
    },
    onError: (failure) => setProblem(formatOpsError(failure, API_URL)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
  })
  const submit = () => {
    const who = readBookingContact(contact)
    if ("error" in who) return setProblem(who.error)
    const what = readBookingBrief(brief)
    if ("error" in what) return setProblem(what.error)
    setProblem(null)
    // Only what changed: moving nothing must not re-check the space or the start date.
    save.mutate({ ...(briefChanged ? { brief: what.brief } : {}), ...(contactChanged ? { contact: who.contact } : {}) })
  }
  const busy = save.isPending
  return (
    <Screen
      footer={
        <View style={{ flex: 1, gap: 8 }}>
          {problem ? (
            <Text accessibilityRole="alert" style={{ ...typeScale.meta, color: ui.bad }}>
              {problem}
            </Text>
          ) : null}
          <Button sends label="Save" loading={busy} disabled={!briefChanged && !contactChanged} onPress={submit} />
        </View>
      }
    >
      <Text style={{ ...typeScale.meta, color: ui.muted }}>If the new version doesn&rsquo;t fit the space left, nothing changes. A new email address gets its own link, and the old links stop working.</Text>
      <SectionLabel title="Customer" />
      <ContactFields value={contact} onChange={setContact} disabled={busy} />
      <SectionLabel title="Campaign" />
      <BriefFields value={brief} onChange={setBrief} disabled={busy} budgetLocked={booking.funded} />
    </Screen>
  )
}
