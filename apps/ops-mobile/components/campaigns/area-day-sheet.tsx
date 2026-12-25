import { Card, Divided, Row, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { DAYPARTS, DAYPART_LABELS, formatDate, type AreaFillCell } from "@workspace/ops-contracts"
import { useState } from "react"
import { View } from "react-native"

const num = (n: number) => n.toLocaleString("en-KE")

/** Who holds one area on one day, by time of day. */
export function AreaDaySheet({
  area,
  day,
  cells,
  onClose,
  onOpenCampaign,
}: {
  area: string | null
  day: string
  cells: AreaFillCell[]
  onClose: () => void
  onOpenCampaign: (id: number) => void
}) {
  const ui = useUi()
  // The last area stays up while the sheet slides away.
  const [shown, setShown] = useState({ area, cells })
  if (area && (shown.area !== area || shown.cells.length !== cells.length || shown.cells.some((c, i) => c !== cells[i]))) setShown({ area, cells })

  return (
    <Sheet visible={area !== null} onClose={onClose} title={`${shown.area ?? ""}, ${formatDate(day)}`}>
      {DAYPARTS.map((daypart) => {
        const cell = shown.cells.find((c) => c.daypart === daypart)
        if (!cell) return null
        const free = cell.capacityUnits == null ? null : cell.capacityUnits - cell.usedUnits
        const oversold = free != null && free < 0
        return (
          <View key={daypart} style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
              <Text style={typeScale.label}>{DAYPART_LABELS[daypart]}</Text>
              <Text style={{ ...typeScale.meta, color: oversold ? ui.bad : ui.muted, flexShrink: 1, textAlign: "right" }}>
                {free == null
                  ? "No screen hours set"
                  : oversold
                    ? `Oversold by ${num(-free)} slots`
                    : `${num(free)} of ${num(cell.capacityUnits!)} slots free`}
              </Text>
            </View>
            {cell.holders.length === 0 ? (
              <Text style={{ ...typeScale.meta, color: ui.muted }}>Nothing booked.</Text>
            ) : (
              <Card flush>
                <Divided>
                  {cell.holders.map((h) => (
                    <Row
                      key={h.campaignId}
                      title={h.campaignName}
                      detail={[h.orgName ?? "No advertiser", h.held ? "paying now" : null].filter(Boolean).join(" · ")}
                      value={`${num(h.plays)} plays`}
                      onPress={() => onOpenCampaign(h.campaignId)}
                    />
                  ))}
                </Divided>
              </Card>
            )}
          </View>
        )
      })}
      <Text style={{ ...typeScale.meta, color: ui.muted }}>One slot is 15 seconds, so a 30-second ad uses two for each play.</Text>
    </Sheet>
  )
}
