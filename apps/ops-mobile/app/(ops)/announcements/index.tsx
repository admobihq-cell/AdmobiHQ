import { useInfiniteQuery } from "@tanstack/react-query"
import { Button } from "@workspace/mobile-ui"
import { describeAnnouncementTargets, formatLabel, formatRelativeTime, type AnnouncementDto } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"

import { AnnouncementDetailSheet } from "@/components/announcements/announcement-detail-sheet"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"

/** What's been sent to advertisers and drivers, and how each one went. */
export default function AnnouncementsScreen() {
  usePageHeader("Announcements")
  const client = useOpsClient()
  const router = useRouter()
  const [open, setOpen] = useState<AnnouncementDto | null>(null)
  const query = useInfiniteQuery({
    queryKey: ["announcements", "list"],
    queryFn: ({ pageParam }) => client.notifications.list({ page: pageParam, pageSize: 20 }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  })
  return (
    <>
      <RecordList
        source={pagedSource(query)}
        skeleton={<SkeletonListRows lead="none" />}
        header={<Button icon="plus" label="New announcement" onPress={() => router.push("/(ops)/announcements/new")} />}
        empty={{ icon: "send", title: "Nothing sent yet", detail: "Announcements you send show up here with how many people they reached." }}
        renderRow={(item) => (
          <ListRow
            title={item.title}
            subtitle={`${sentence(item.category ?? "announcement")} · ${item.audience === "orgs" ? "Chosen advertisers" : describeAnnouncementTargets(item.target_apps)}`}
            meta={`${item.delivered_count} of ${item.target_count} delivered`}
            statusLabel={item.deleted_at ? "Deleted" : formatLabel(item.status)}
            statusVariant={item.deleted_at ? "attention" : "muted"}
            time={formatRelativeTime(item.created_at)}
            onPress={() => setOpen(item)}
            showChevron={false}
          />
        )}
      />
      <AnnouncementDetailSheet key={open?.id} announcement={open} onClose={() => setOpen(null)} />
    </>
  )
}
