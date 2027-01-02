import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { EmptyState, LoadError, Screen } from "@workspace/mobile-ui"
import type { OpsPermission } from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"

import { SkeletonFormRecord } from "@/components/app/skeleton"
import { RoleForm } from "@/components/team/role-form"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

export default function EditRoleScreen() {
  usePageHeader("Role")
  const id = Number(useLocalSearchParams<{ id: string }>().id)
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const query = useQuery({ queryKey: ["roles"], queryFn: () => client.roles.list() })
  const role = query.data?.items.find((r) => r.id === id)

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ["roles"] })
    router.back()
  }
  const save = useMutation({ mutationFn: (next: { name: string; permissions: OpsPermission[] }) => client.roles.update(id, next), onSuccess: done })
  const remove = useMutation({ mutationFn: () => client.roles.delete(id), onSuccess: done, onSettled: () => setDeleting(false) })

  if (query.isPending) return <SkeletonFormRecord />
  if (!role) {
    return (
      <Screen>
        {query.error ? (
          <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
        ) : (
          <EmptyState icon="shield" title="Role not found" detail="It may have been deleted." />
        )}
      </Screen>
    )
  }
  const error = save.error ?? remove.error
  return (
    <>
      <RoleForm
        key={role.id}
        initial={role}
        saveLabel="Save changes"
        saving={save.isPending}
        error={error ? formatOpsError(error, API_URL) : null}
        onSave={(next) => save.mutate(next)}
        onDelete={role.memberCount === 0 ? () => setDeleting(true) : undefined}
        deleteNote={role.memberCount > 0 ? "Give its members another role before deleting this one." : undefined}
      />
      <ConfirmDialog
        sends
        visible={deleting}
        title={`Delete ${role.name}?`}
        message="This can't be undone."
        confirmLabel={remove.isPending ? "Deleting…" : "Delete"}
        destructive
        onConfirm={() => !remove.isPending && remove.mutate()}
        onCancel={() => setDeleting(false)}
      />
    </>
  )
}
