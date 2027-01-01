import type { ReportShareLinkCreatedDto, ReportShareLinkDto } from "@workspace/ops-contracts"
import { createReportSharing } from "@workspace/ops-contracts/report-sharing-ui"

import { authedFetch, timeoutSignal, type GetToken } from "@/lib/campaigns-client"

/** Links that open one campaign's report without signing in. */
export function reportSharing(getToken: GetToken, campaignId: number) {
  const path = `/v1/customer/reports/campaigns/${campaignId}/share-links`
  const send = async (to: string, method: "GET" | "POST" | "DELETE") =>
    (await authedFetch(getToken, to, { method, signal: timeoutSignal(20_000) })).json()
  return createReportSharing({
    list: async () => ((await send(path, "GET")) as { items: ReportShareLinkDto[] }).items,
    make: (): Promise<ReportShareLinkCreatedDto> => send(path, "POST"),
    cancel: (id) => send(`${path}/${id}`, "DELETE"),
  })
}
