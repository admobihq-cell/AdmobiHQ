import {
  formatLabel,
  formatRelativeTime,
  type DriverDto,
  type FleetPartnerDto,
  type LeadDto,
} from "@workspace/ops-contracts"

import { ListRow } from "@/components/app/list-row"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { budgetLabel, sentence } from "@/lib/sentence"

function joinLabeled(parts: Array<string | null | undefined>): string {
  return parts.filter(Boolean).join(" · ")
}

function joinWithOverflow(
  values: string[],
  maxVisible = 2
): string | undefined {
  const labels = values.map((v) => sentence(v)).filter((v) => v !== "—")
  if (labels.length === 0) return undefined
  if (labels.length <= maxVisible) return labels.join(", ")
  return `${labels.slice(0, maxVisible).join(", ")} +${labels.length - maxVisible}`
}

export function leadStatusVariant(
  status: string | null | undefined
): StatusChipVariant {
  switch (status) {
    case "new":
      return "attention"
    case "contacted":
    case "qualified":
    case "proposal_sent":
    case "negotiating":
      return "progress"
    case "won":
      return "success"
    case "lost":
    case "closed":
      return "muted"
    default:
      return "muted"
  }
}

export function fleetStatusVariant(
  status: string | null | undefined
): StatusChipVariant {
  switch (status) {
    case "pending":
      return "attention"
    case "contacted":
    case "in_discussion":
    case "verified":
      return "progress"
    case "active":
      return "success"
    case "declined":
    case "rejected":
    case "inactive":
      return "muted"
    default:
      return "muted"
  }
}

export function driverStatusVariant(
  status: string | null | undefined
): StatusChipVariant {
  return fleetStatusVariant(status)
}

type EntityRowProps<T> = {
  item: T
  onPress: () => void
  onLongPress?: () => void
}

export function LeadListRow({
  item,
  onPress,
  onLongPress,
}: EntityRowProps<LeadDto>) {
  const meta = joinLabeled([
    item.budget_range ? budgetLabel(item.budget_range) : null,
    joinWithOverflow(item.cities),
    joinWithOverflow(item.ad_formats),
  ])

  return (
    <ListRow
      title={item.company_name}
      initials={item.company_name}
      company
      subtitle={item.contact_name || undefined}
      meta={meta || undefined}
      statusLabel={item.status ? formatLabel(item.status) : undefined}
      statusVariant={leadStatusVariant(item.status)}
      time={formatRelativeTime(item.created_at)}
      onPress={onPress}
      onLongPress={onLongPress}
    />
  )
}

export function FleetListRow({
  item,
  onPress,
  onLongPress,
}: EntityRowProps<FleetPartnerDto>) {
  const subtitle = joinLabeled([
    item.primary_contact_name || null,
    item.phone || null,
  ])
  const meta = joinLabeled([
    item.city ? sentence(item.city) : null,
    item.fleet_size ? formatLabel(item.fleet_size) : null,
    joinWithOverflow(item.fleet_types),
  ])

  return (
    <ListRow
      title={item.company_name}
      initials={item.company_name}
      company
      subtitle={subtitle || undefined}
      meta={meta || undefined}
      statusLabel={item.status ? formatLabel(item.status) : undefined}
      statusVariant={fleetStatusVariant(item.status)}
      time={formatRelativeTime(item.created_at)}
      onPress={onPress}
      onLongPress={onLongPress}
    />
  )
}

export function DriverListRow({
  item,
  onPress,
  onLongPress,
}: EntityRowProps<DriverDto>) {
  const meta = joinLabeled([
    item.city ? sentence(item.city) : null,
    item.vehicle_type ? formatLabel(item.vehicle_type) : null,
    item.days_per_week ? formatLabel(item.days_per_week) : null,
  ])

  return (
    <ListRow
      title={item.name}
      initials={item.name}
      subtitle={item.phone || undefined}
      meta={meta || undefined}
      statusLabel={item.status ? formatLabel(item.status) : undefined}
      statusVariant={driverStatusVariant(item.status)}
      time={formatRelativeTime(item.created_at)}
      onPress={onPress}
      onLongPress={onLongPress}
    />
  )
}
