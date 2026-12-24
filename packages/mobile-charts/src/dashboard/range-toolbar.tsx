import { Segmented } from "@workspace/mobile-ui"
import type { DateRangeKey } from "@workspace/ops-contracts"

import { rangeLabel } from "./tones"

const DEFAULT_OPTIONS: readonly DateRangeKey[] = ["7d", "30d", "90d", "all"]

/** The date range every dashboard opens with: 7D, 30D, 90D, All. */
export function RangeToolbar({
  value,
  onChange,
  options = DEFAULT_OPTIONS,
}: {
  value: DateRangeKey
  onChange: (range: DateRangeKey) => void
  options?: readonly DateRangeKey[]
}) {
  return <Segmented options={options.map((key) => ({ value: key, label: rangeLabel(key) }))} value={value} onChange={onChange} />
}
