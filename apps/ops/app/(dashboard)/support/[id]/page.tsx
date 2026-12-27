import { notFound, redirect } from "next/navigation"

import { requireOpsPermission } from "@/lib/auth"
import { CaseDetailView } from "./case-detail-view"

export default async function SupportCaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  try {
    await requireOpsPermission("support")
  } catch {
    redirect("/overview")
  }
  const { id } = await params
  const caseId = Number(id)
  if (!Number.isInteger(caseId) || caseId <= 0) notFound()

  return <CaseDetailView caseId={caseId} />
}
