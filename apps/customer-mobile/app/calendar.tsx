import { useRouter } from "expo-router"
import { Button, LoadError, Screen, StackHeader } from "@workspace/mobile-ui"
import { exportFileName } from "@workspace/ops-contracts"

import { SkeletonCampaignCards } from "@/components/app/skeleton"
import { CampaignCalendarView } from "@/components/calendar/campaign-calendar-view"
import { formatCampaignError, useCampaigns, useDownloadFile } from "@/lib/use-campaigns"

export default function CalendarScreen() {
  const router = useRouter()
  const query = useCampaigns()
  const download = useDownloadFile()
  return (
    <Screen
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      header={
        <StackHeader title="Calendar" onBack={() => (router.canGoBack() ? router.back() : router.replace("/campaigns"))} />
      }
      footer={
        query.data?.length ? (
          <Button
            label="Download budget statement"
            icon="download"
            loading={download.isPending}
            style={{ flex: 1 }}
            onPress={() =>
              download.mutate({
                path: "/v1/customer/campaigns/statement",
                filename: exportFileName("campaign budget statement", null, "pdf"),
              })
            }
          />
        ) : undefined
      }
    >
      {download.error ? <LoadError message={formatCampaignError(download.error)} /> : null}
      {query.error ? <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} /> : null}
      {query.isPending ? <SkeletonCampaignCards count={3} /> : query.data ? <CampaignCalendarView campaigns={query.data} /> : null}
    </Screen>
  )
}
