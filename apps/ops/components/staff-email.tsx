"use client"

import { useStaffLabel } from "@/lib/use-staff-label"

/** An ops user's email, marked "(former staff)" once they've left the team. */
export function StaffEmail({ email }: { email: string }) {
  return <>{useStaffLabel()(email)}</>
}
