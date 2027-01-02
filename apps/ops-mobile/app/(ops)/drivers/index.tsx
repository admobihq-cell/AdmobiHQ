import { useCallback } from "react"
import {
  DRIVER_STATUSES,
  DRIVER_STATUS_OPTIONS,
  formatLabel,
  type ListFilters,
} from "@workspace/ops-contracts"

import { DriverListRow } from "@/components/app/entity-list-rows"
import { EntityList } from "@/components/entity/EntityList"
import { useOpsClient } from "@/lib/ops-client"

export default function DriversScreen() {
  const client = useOpsClient()
  const loadPage = useCallback(
    (page: number, filters: ListFilters) =>
      client.drivers.list({ page, pageSize: 20, ...filters }),
    [client]
  )
  const onBulkStatusChange = useCallback(
    (ids: number[], status: string) =>
      Promise.all(
        ids.map((id) => client.drivers.update(id, { status: status as never }))
      ),
    [client]
  )
  const onBulkDelete = useCallback(
    (ids: number[]) => client.drivers.bulk({ action: "delete", ids }),
    [client]
  )

  return (
    <EntityList
      entity="drivers"
      title="Drivers"
      loadPage={loadPage}
      addHref="/(ops)/drivers/new"
      filterOptions={DRIVER_STATUSES.map((status) => ({
        key: status,
        label: formatLabel(status),
      }))}
      statusOptions={DRIVER_STATUS_OPTIONS}
      onBulkStatusChange={onBulkStatusChange}
      onBulkDelete={onBulkDelete}
      detailHref={(id) => `/(ops)/drivers/${id}`}
      renderRow={(item, { onPress, onLongPress }) => (
        <DriverListRow
          item={item}
          onPress={onPress}
          onLongPress={onLongPress}
        />
      )}
    />
  )
}
