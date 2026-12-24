import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { OpsPermission } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"

import { RoleForm } from "@/components/team/role-form"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

export default function NewRoleScreen() {
  usePageHeader("Add a role")
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const create = useMutation({
    mutationFn: (role: { name: string; permissions: OpsPermission[] }) => client.roles.create(role),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["roles"] })
      router.back()
    },
  })
  return <RoleForm saveLabel="Add role" saving={create.isPending} error={create.error ? formatOpsError(create.error, API_URL) : null} onSave={(role) => create.mutate(role)} />
}
