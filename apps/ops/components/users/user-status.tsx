import { RESTRICTION_LABELS, type PlatformUserDto } from "@workspace/ops-contracts"

import { Badge } from "@workspace/ui/components/badge"

/** Our own block first, then what Clerk says. */
export function UserStatus({ user }: { user: Pick<PlatformUserDto, "status" | "restriction"> }) {
  if (user.restriction) return <Badge variant={user.restriction === "ban" ? "destructive" : "secondary"}>{RESTRICTION_LABELS[user.restriction]}</Badge>
  if (user.status === "banned") return <Badge variant="destructive">Banned</Badge>
  if (user.status === "locked") return <Badge variant="secondary">Locked</Badge>
  return <Badge variant="outline">Active</Badge>
}
