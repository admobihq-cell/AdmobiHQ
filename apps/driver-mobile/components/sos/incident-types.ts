import type { IconName } from "@workspace/mobile-ui"
import { formatLabel, type SafetyIncidentType } from "@workspace/ops-contracts"

export const INCIDENT_TYPES: Record<SafetyIncidentType, { label: string; icon: IconName }> = {
  accident: { label: "Accident", icon: "alert-octagon" },
  harassment: { label: "Harassment", icon: "user-x" },
  theft: { label: "Theft", icon: "unlock" },
  vehicle_damage: { label: "Damage", icon: "tool" },
  medical: { label: "Medical", icon: "activity" },
  breakdown: { label: "Breakdown", icon: "truck" },
  other: { label: "Something else", icon: "help-circle" },
}

export const incidentLabel = (value: string) => INCIDENT_TYPES[value as SafetyIncidentType]?.label ?? formatLabel(value)

/** The same in dark mode: the theme's lighter red would leave the white words on it hard to read. */
export const SOS_RED = "#DC1C22"
/** What the floating SOS button needs at the end of a page, so the last thing on it can scroll clear. */
export const SOS_ROOM = 64
