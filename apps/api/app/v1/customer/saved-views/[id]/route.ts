import { savedViewUpdateSchema } from "@workspace/ops-contracts"

import { parseJsonBody, requireCustomerAccess } from "@/lib/api-utils"
import { deleteSavedView, updateSavedView } from "@/lib/queries/saved-views"

type Params = { params: Promise<{ id: string }> }

export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireCustomerAccess({ allow: "suspended_org" })
  if (auth.error) return auth.error
  const parsed = await parseJsonBody(req, savedViewUpdateSchema)
  if ("error" in parsed) return parsed.error
  return updateSavedView({ audience: "customer", clerk_user_id: auth.access.userId }, (await params).id, parsed.data)
}

export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireCustomerAccess({ allow: "suspended_org" })
  if (auth.error) return auth.error
  return deleteSavedView({ audience: "customer", clerk_user_id: auth.access.userId }, (await params).id)
}
