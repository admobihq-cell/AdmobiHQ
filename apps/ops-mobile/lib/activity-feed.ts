import type { IconName } from "@workspace/mobile-ui"

/** The kinds of record the activity log can be narrowed to, by the API's `entity_type`. */
export const ACTIVITY_KINDS: { key: string; label: string; icon: IconName }[] = [
  { key: "lead", label: "Leads", icon: "volume-2" },
  { key: "driver", label: "Drivers", icon: "user" },
  { key: "fleet", label: "Fleet", icon: "truck" },
  { key: "waitlist", label: "Waitlist", icon: "mail" },
  { key: "media_kit", label: "Media kit", icon: "file" },
  { key: "announcement", label: "Announcements", icon: "send" },
]

export const activityIcon = (entityType: string): IconName => ACTIVITY_KINDS.find((kind) => kind.key === entityType)?.icon ?? "clock"
