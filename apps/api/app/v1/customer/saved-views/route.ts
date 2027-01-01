import { CUSTOMER_VIEW_PAGES, customerSavedViewCreateSchema, type CustomerViewPage } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireCustomerAccess } from "@/lib/api-utils"
import { createSavedView, listSavedViews } from "@/lib/queries/saved-views"

/** Your own saved report filters (`?page=reports`). They hold filters only; each report checks its own access. */
export async function GET(req: Request) {
  const auth = await requireCustomerAccess({ allow: "suspended_org" })
  if (auth.error) return auth.error
  const page = new URL(req.url).searchParams.get("page") as CustomerViewPage
  if (!CUSTOMER_VIEW_PAGES.includes(page)) return jsonError("Choose a page", 400)
  return listSavedViews({ audience: "customer", clerk_user_id: auth.access.userId }, page)
}

export async function POST(req: Request) {
  const auth = await requireCustomerAccess({ allow: "suspended_org" })
  if (auth.error) return auth.error
  const parsed = await parseJsonBody(req, customerSavedViewCreateSchema)
  if ("error" in parsed) return parsed.error
  return createSavedView({ audience: "customer", clerk_user_id: auth.access.userId }, parsed.data)
}
