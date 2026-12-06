import { unstable_cache } from "next/cache"

import type { DateRangeKey } from "@workspace/ops-contracts"
import { queryDelivery, queryInventory, queryPipeline } from "@workspace/ops-queries"

import { getPgPool } from "@/lib/pg"
import { OPS_LIVE_TAG } from "@/lib/queries/live-tag"

const CACHE = { revalidate: 300, tags: [OPS_LIVE_TAG] }
const variant = (includeMoney: boolean) => (includeMoney ? "money" : "no-money")

export const getPipeline = (range: DateRangeKey, includeMoney: boolean) =>
  unstable_cache(() => queryPipeline(getPgPool(), range, includeMoney), ["ops-campaigns-pipeline", range, variant(includeMoney)], CACHE)()
export const getDelivery = (range: DateRangeKey) =>
  unstable_cache(() => queryDelivery(getPgPool(), range), ["ops-campaigns-delivery", range], CACHE)()
export const getInventory = (range: DateRangeKey, includeMoney: boolean) =>
  unstable_cache(() => queryInventory(getPgPool(), range, includeMoney), ["ops-campaigns-inventory", range, variant(includeMoney)], CACHE)()
