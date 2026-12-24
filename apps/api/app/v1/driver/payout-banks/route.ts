import { NextResponse } from "next/server"

import { jsonError, requireDriverAccess } from "@/lib/api-utils"
import { cachedKesBanks } from "@/lib/payments/kes-banks"

/** Kenyan banks Paystack can pay into, for the driver payout-details picker. */
export async function GET() {
  const auth = await requireDriverAccess()
  if (auth.error) return auth.error
  try {
    return NextResponse.json(await cachedKesBanks())
  } catch (error) {
    console.error("[driver/payout-banks]", error)
    return jsonError("Couldn't load the bank list", 502)
  }
}
