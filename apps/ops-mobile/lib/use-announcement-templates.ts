import { useQuery } from "@tanstack/react-query"

import { useOpsClient } from "@/lib/ops-client"

export const TEMPLATES_KEY = ["announcement-templates"] as const

/** Ready-made wording for messages to advertisers. Archived ones are left out. */
export function useAnnouncementTemplates() {
  const client = useOpsClient()
  return useQuery({ queryKey: TEMPLATES_KEY, queryFn: async () => (await client.announcementTemplates.list()).items })
}
