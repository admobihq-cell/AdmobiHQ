import Link from "next/link"

import { formatWhen } from "@/lib/format-when"

/** "Last changed by …" under a settings page, linked to Activity for people who can open it. */
export function LastChanged({
  email,
  at,
  canSeeActivity,
}: {
  email: string | null
  at: Date | null
  canSeeActivity: boolean
}) {
  if (!email || !at) return null
  return (
    <p className="text-xs text-muted-foreground">
      Last changed by {email} · {formatWhen(at)}
      {canSeeActivity ? (
        <>
          {" · "}
          <Link href="/activity" className="underline underline-offset-4 hover:text-foreground">
            See Activity
          </Link>
        </>
      ) : null}
    </p>
  )
}
