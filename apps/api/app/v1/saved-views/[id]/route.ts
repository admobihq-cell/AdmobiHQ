import { savedViewUpdateSchema } from "@workspace/ops-contracts"

import { parseJsonBody, requireOpsAccess } from "@/lib/api-utils"
import { deleteSavedView, mayOpenList, updateSavedView } from "@/lib/queries/saved-views"

type Params = { params: Promise<{ id: string }> }

export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireOpsAccess()
  if (auth.error) return auth.error
  const parsed = await parseJsonBody(req, savedViewUpdateSchema)
  if ("error" in parsed) return parsed.error
  const owner = { audience: "ops", clerk_user_id: auth.access.userId } as const
  return updateSavedView(owner, (await params).id, parsed.data, (page) => mayOpenList(auth.access, page))
}

/** Needs no list permission: you can always remove your own view, even of a list you lost. */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireOpsAccess()
  if (auth.error) return auth.error
  return deleteSavedView({ audience: "ops", clerk_user_id: auth.access.userId }, (await params).id)
}
