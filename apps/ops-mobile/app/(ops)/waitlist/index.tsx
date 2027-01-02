import type { ListFilters } from "@workspace/ops-contracts"
import { useCallback } from "react"

import { EntityList } from "@/components/entity/EntityList"
import { useOpsClient } from "@/lib/ops-client"

export default function WaitlistScreen() {
  const client = useOpsClient()
  const loadPage = useCallback(
    (page: number, filters: ListFilters) =>
      client.waitlist.list({ page, pageSize: 20, ...filters }),
    [client],
  )
  const onBulkDelete = useCallback((ids: number[]) => client.waitlist.bulk({ action: "delete", ids }), [client])

  return (
    <EntityList
      entity="waitlist"
      title="Waitlist"
      loadPage={loadPage}
      addHref="/(ops)/waitlist/new"
      getTitle={(item) => item.email}
      getSubtitle={(item) => item.source ?? "Unknown source"}
      getInitials={(item) => item.email}
      onBulkDelete={onBulkDelete}
      detailHref={(id) => `/(ops)/waitlist/${id}`}
    />
  )
}
