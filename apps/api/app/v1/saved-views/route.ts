import { opsSavedViewCreateSchema } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsAccess } from "@/lib/api-utils"
import { createSavedView, isOpsList, listSavedViews, mayOpenList } from "@/lib/queries/saved-views"

/** Your own saved filters for one ops list (`?page=campaigns`). Needs that list's permission. */
export async function GET(req: Request) {
  const auth = await requireOpsAccess()
  if (auth.error) return auth.error
  const page = new URL(req.url).searchParams.get("page")
  if (!isOpsList(page)) return jsonError("Choose a list", 400)
  if (!mayOpenList(auth.access, page)) return jsonError("Forbidden", 403)
  return listSavedViews({ audience: "ops", clerk_user_id: auth.access.userId }, page)
}

export async function POST(req: Request) {
  const auth = await requireOpsAccess()
  if (auth.error) return auth.error
  const parsed = await parseJsonBody(req, opsSavedViewCreateSchema)
  if ("error" in parsed) return parsed.error
  if (!mayOpenList(auth.access, parsed.data.page)) return jsonError("Forbidden", 403)
  return createSavedView({ audience: "ops", clerk_user_id: auth.access.userId }, parsed.data)
}
