import { useCallback } from "react"
import {
  LEAD_STATUSES,
  LEAD_STATUS_OPTIONS,
  formatLabel,
  type ListFilters,
} from "@workspace/ops-contracts"

import { LeadListRow } from "@/components/app/entity-list-rows"
import { EntityList } from "@/components/entity/EntityList"
import { useOpsClient } from "@/lib/ops-client"

export default function LeadsScreen() {
  const client = useOpsClient()
  const loadPage = useCallback(
    (page: number, filters: ListFilters) =>
      client.leads.list({ page, pageSize: 20, ...filters }),
    [client]
  )
  const onBulkStatusChange = useCallback(
    (ids: number[], status: string) =>
      Promise.all(
        ids.map((id) => client.leads.update(id, { status: status as never }))
      ),
    [client]
  )
  const onBulkDelete = useCallback(
    (ids: number[]) => client.leads.bulk({ action: "delete", ids }),
    [client]
  )

  return (
    <EntityList
      entity="leads"
      title="Campaign leads"
      loadPage={loadPage}
      addHref="/(ops)/leads/new"
      filterOptions={LEAD_STATUSES.map((status) => ({
        key: status,
        label: formatLabel(status),
      }))}
      statusOptions={LEAD_STATUS_OPTIONS}
      onBulkStatusChange={onBulkStatusChange}
      onBulkDelete={onBulkDelete}
      detailHref={(id) => `/(ops)/leads/${id}`}
      renderRow={(item, { onPress, onLongPress }) => (
        <LeadListRow item={item} onPress={onPress} onLongPress={onLongPress} />
      )}
    />
  )
}
