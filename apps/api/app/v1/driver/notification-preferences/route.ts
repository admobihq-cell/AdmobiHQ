import { NextResponse } from "next/server"

import { notificationPreferenceSchema } from "@workspace/ops-contracts"

import { parseJsonBody, requireDriverAccess } from "@/lib/api-utils"
import { readPreferences, savePreference } from "@/lib/notifications/preferences"

/** Which optional messages you get by phone and email. The inbox keeps every message. */
export async function GET() {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error
  return NextResponse.json(await readPreferences("driver", auth.access.userId))
}

/** Turn one switch on or off, for yourself only. Always-on messages have no switch: 400. */
export async function PATCH(req: Request) {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, notificationPreferenceSchema("driver"))
  if ("error" in parsed) return parsed.error

  await savePreference("driver", auth.access.userId, parsed.data)
  return NextResponse.json(await readPreferences("driver", auth.access.userId))
}
