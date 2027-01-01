import type { AccountStatusDto } from "@workspace/ops-contracts"

import { authedFetch, type GetToken } from "@/lib/campaigns-client"

/** Why the app, or their organization, is closed to them, if it is. */
export async function fetchAccountStatus(getToken: GetToken): Promise<AccountStatusDto> {
  const res = await authedFetch(getToken, "/v1/customer/account-status", { signal: AbortSignal.timeout(15_000) })
  return res.json()
}
