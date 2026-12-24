import { useState } from "react"
import { useLocalSearchParams, useRouter } from "expo-router"
import type { CampaignDto } from "@workspace/ops-contracts"
import { Card, EmptyState, LoadError, Screen, SkeletonFields, StackHeader } from "@workspace/mobile-ui"

import { CampaignWizard } from "@/components/campaigns/campaign-wizard"
import { formatCampaignError, useCampaign } from "@/lib/use-campaigns"

/** A campaign under review or already approved can't be edited — the API
 * returns 409, so refuse here rather than letting someone fill in a form that
 * can't save. */
const EDITABLE_STATUSES = new Set(["draft", "changes_requested", "rejected"])

/**
 * `?id=` resumes or edits an existing campaign, `?startsOn=`/`?endsOn=`
 * pre-fill a flight window picked on the calendar. Same contract as the web
 * route, so a deep link works on either surface.
 */
export default function NewCampaignScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ id?: string; startsOn?: string; endsOn?: string }>()
  const parsedId = Number.parseInt(params.id ?? "", 10)
  const campaignId = Number.isFinite(parsedId) && parsedId > 0 ? parsedId : null
  const query = useCampaign(campaignId, { fresh: true })
  const campaign = query.data ?? null
  // The form starts from the server's copy, never the one saved on the phone, or it would put back
  // what a teammate has since changed. Once open it keeps going, whatever a later refetch says.
  const loaded = query.isFetchedAfterMount && !query.isError
  const [editing, setEditing] = useState<CampaignDto | null>(null)
  if (!editing && loaded && campaign && EDITABLE_STATUSES.has(campaign.status)) setEditing(campaign)

  if (campaignId === null || editing) {
    return (
      <CampaignWizard
        initialCampaign={editing}
        initialStartsOn={typeof params.startsOn === "string" ? params.startsOn : null}
        initialEndsOn={typeof params.endsOn === "string" ? params.endsOn : null}
      />
    )
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace("/campaigns"))
  return (
    <Screen header={<StackHeader title="Edit campaign" close onBack={back} />}>
      {query.isPending || !query.isFetchedAfterMount ? (
        <SkeletonFields count={4} />
      ) : loaded && campaign ? (
        <Card>
          <EmptyState
            icon="lock"
            title="This campaign can't be edited"
            detail={
              campaign.status === "submitted"
                ? "It's with our team for review. We'll let you know as soon as there's a decision."
                : "Talk to your account manager if something needs to change."
            }
            action={{ label: "View campaign", onPress: () => router.replace(`/campaigns/${campaign.id}`) }}
          />
        </Card>
      ) : (
        <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} />
      )}
    </Screen>
  )
}
