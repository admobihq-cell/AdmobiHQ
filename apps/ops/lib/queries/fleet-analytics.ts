import { unstable_cache } from "next/cache"

import type { DateRangeKey } from "@workspace/ops-contracts"
import { queryFleet } from "@workspace/ops-queries"

import { getPgPool } from "@/lib/pg"
import { OPS_LIVE_TAG } from "@/lib/queries/live-tag"

export const getFleet = (range: DateRangeKey, includeMoney: boolean) =>
  unstable_cache(() => queryFleet(getPgPool(), range, includeMoney), ["ops-fleet", range, includeMoney ? "money" : "no-money"], { revalidate: 300, tags: [OPS_LIVE_TAG] })()
