import { Chip, ChipScroll } from "@workspace/mobile-ui"

/** The parts of one screen, all in view. To filter a list or pick a period, use `SelectChip`. */
export function ChipRow<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <ChipScroll>
      {items.map((item) => (
        <Chip key={item.value} label={item.label} selected={item.value === value} onPress={() => onChange(item.value)} />
      ))}
    </ChipScroll>
  )
}
