import { unstable_cache } from "next/cache"

import type { DateRangeKey } from "@workspace/ops-contracts"
import { querySupport } from "@workspace/ops-queries"

import { getPgPool } from "@/lib/pg"
import { OPS_LIVE_TAG } from "@/lib/queries/live-tag"

export const getSupport = (range: DateRangeKey, includeSafety: boolean) =>
  unstable_cache(() => querySupport(getPgPool(), range, includeSafety), ["ops-support", range, includeSafety ? "safety" : "no-safety"], {
    revalidate: 300,
    tags: [OPS_LIVE_TAG],
  })()
