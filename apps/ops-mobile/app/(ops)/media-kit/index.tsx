import type { ListFilters } from "@workspace/ops-contracts"
import { useCallback } from "react"

import { EntityList } from "@/components/entity/EntityList"
import { useOpsClient } from "@/lib/ops-client"

export default function MediaKitScreen() {
  const client = useOpsClient()
  const loadPage = useCallback(
    (page: number, filters: ListFilters) =>
      client.mediaKit.list({ page, pageSize: 20, ...filters }),
    [client],
  )
  const onBulkDelete = useCallback((ids: number[]) => client.mediaKit.bulk({ action: "delete", ids }), [client])

  return (
    <EntityList
      entity="mediaKit"
      title="Media kit"
      loadPage={loadPage}
      addHref="/(ops)/media-kit/new"
      getTitle={(item) => item.name}
      getSubtitle={(item) => item.email}
      getInitials={(item) => item.name}
      onBulkDelete={onBulkDelete}
      detailHref={(id) => `/(ops)/media-kit/${id}`}
    />
  )
}
