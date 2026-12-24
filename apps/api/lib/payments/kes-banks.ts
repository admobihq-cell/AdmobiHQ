import { unstable_cache } from "next/cache"

import { listKesBanks } from "@/lib/payments/paystack"

/** Kenyan banks Paystack can pay into, read once a day. */
export const cachedKesBanks = unstable_cache(
  async () => (await listKesBanks()).map((b) => ({ name: b.name, code: b.code })),
  ["paystack-kes-banks"],
  { revalidate: 86_400 },
)
