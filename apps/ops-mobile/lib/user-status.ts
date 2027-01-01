import { RESTRICTION_LABELS, type PlatformUserDto } from "@workspace/ops-contracts"

import type { StatusChipVariant } from "@/components/app/status-chip"

/** Our own block first, then what Clerk says. */
export function userStatus({ status, restriction }: Pick<PlatformUserDto, "status" | "restriction">): { label: string; variant: StatusChipVariant } {
  if (restriction) return { label: RESTRICTION_LABELS[restriction], variant: restriction === "ban" ? "attention" : "progress" }
  if (status === "banned") return { label: "Banned", variant: "attention" }
  return status === "locked" ? { label: "Locked", variant: "muted" } : { label: "Active", variant: "success" }
}
