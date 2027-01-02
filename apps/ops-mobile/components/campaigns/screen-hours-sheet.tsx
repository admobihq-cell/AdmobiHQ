import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, LoadError, Notice, Sheet, SkeletonFields, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  CAMPAIGN_MARKETS,
  DAYPART_LABELS,
  areaCapacityKey,
  capacityUnits,
  changedScreenHours,
  type AreaCapacityDto,
} from "@workspace/ops-contracts"
import { useState } from "react"
import { Alert, View } from "react-native"

import { PickerField } from "@/components/finances/picker-field"
import { Field, Label } from "@/components/ui"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"

/** What limits sales: the hours all screens together spend in an area, by time of day. Mounted only while open. */
export function ScreenHoursSheet({ onClose }: { onClose: () => void }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  // Always asked afresh: an old copy here would show, and then save against, hours someone else has changed.
  const query = useQuery({ queryKey: ["campaigns", "area-capacity"], queryFn: () => client.campaigns.areaCapacity(), gcTime: 0, staleTime: Infinity })
  const [area, setArea] = useState<string>(CAMPAIGN_MARKETS[0])
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const cells = query.data?.cells ?? []

  const save = useMutation({
    mutationFn: (changed: AreaCapacityDto[]) => client.campaigns.setAreaCapacity(changed),
    onSuccess: () => {
      onClose()
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] })
    },
    onError: (error) => setProblem(formatOpsError(error, API_URL)),
  })
  const submit = () => {
    const { changed, invalid } = changedScreenHours(cells, edits)
    if (invalid) {
      setArea(invalid.market)
      return setProblem(`${invalid.market}, ${DAYPART_LABELS[invalid.daypart].toLowerCase()}: enter 0 to 4,000 hours.`)
    }
    if (changed.length === 0) return onClose()
    setProblem(null)
    save.mutate(changed)
  }
  const close = () => {
    if (save.isPending) return
    const { changed, invalid } = changedScreenHours(cells, edits)
    if (!invalid && changed.length === 0) return onClose()
    Alert.alert("Leave without saving?", "The hours you typed will be lost.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: onClose },
    ])
  }

  return (
    <Sheet
      visible
      onClose={close}
      title="Screen hours"
      footer={
        <>
          {problem ? <Notice title={problem} /> : null}
          <Button sends label="Save hours" loading={save.isPending} disabled={!query.data} onPress={submit} />
        </>
      }
    >
      <Text style={{ ...typeScale.meta, color: ui.muted }}>
        {`On a typical day, how many hours do all screens together spend in each area? Leave a box empty for no limit, or enter 0 to sell nothing. One hour is ${capacityUnits(1)} slots for sale.`}
      </Text>
      {query.data ? (
        <>
          <PickerField label="Area" placeholder="Area" options={CAMPAIGN_MARKETS.map((m) => ({ value: m, label: m }))} value={area} onSelect={setArea} disabled={save.isPending} />
          {cells
            .filter((c) => c.market === area)
            .map((c) => {
              const key = areaCapacityKey(c)
              const label = DAYPART_LABELS[c.daypart]
              return (
                <View key={key}>
                  <Label>{label}</Label>
                  <Field
                    value={edits[key] ?? (c.screen_hours == null ? "" : String(c.screen_hours))}
                    onChangeText={(text) => setEdits((now) => ({ ...now, [key]: text }))}
                    keyboardType="decimal-pad"
                    placeholder="No limit"
                    editable={!save.isPending}
                    accessibilityLabel={`${area}, ${label}, hours`}
                  />
                </View>
              )
            })}
        </>
      ) : query.error ? (
        <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
      ) : (
        <SkeletonFields count={4} />
      )}
    </Sheet>
  )
}
