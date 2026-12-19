"use client"

import { useCallback } from "react"
import { useQuery } from "@tanstack/react-query"
import { formerName } from "@workspace/ops-contracts"

import { useOpsClient } from "@/lib/ops-client"

/**
 * Labels an ops user's email for history rows: "jane@admobihq.com (former
 * staff)" once they're off the team. Shares the team page's query, so it's
 * one fetch per session. Until the team loads, emails show unmarked.
 */
export function useStaffLabel(): (email: string | null | undefined) => string | null {
  const client = useOpsClient()
  const { data } = useQuery({
    queryKey: ["ops-team"],
    queryFn: () => client.team.list(),
    staleTime: 5 * 60_000,
  })
  return useCallback(
    (email) => {
      if (!email) return null
      if (!data) return email
      const onTeam = data.members.some((m) => m.email.toLowerCase() === email.toLowerCase())
      return onTeam ? email : formerName(email, "staff")
    },
    [data],
  )
}
