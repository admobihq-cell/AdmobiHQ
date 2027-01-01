"use client"

import { useAuth } from "@clerk/nextjs"

import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, CircleHelp, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import {
  ADVERTISER_PERMISSIONS,
  ADVERTISER_PERMISSION_LABELS,
  ADVERTISER_STARTER_ROLES,
  type AdvertiserPermission,
  type AdvertiserRoleDto,
} from "@workspace/ops-contracts"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { BlockableButton } from "@workspace/ui/components/account-restriction"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip"

import { SettingsCard } from "@/components/settings/settings-card"
import {
  createOrgRole,
  deleteOrgRole,
  listOrgRoles,
  updateOrgRole,
} from "@/lib/org-client"

const SEEDED_ROLE_GUIDE: Array<{
  name: string
  summary: string
  permissions: readonly AdvertiserPermission[] | "all"
}> = [
  {
    name: "Owner",
    summary:
      "The one account that can never lose access to its own permissions. Owners rename the company, delete it, transfer ownership, and edit roles — on top of everything an Admin can do. Every org has exactly one.",
    permissions: "all",
  },
  {
    name: "Admin",
    summary:
      "Full day-to-day control: invite or remove people, edit roles, submit campaigns, and manage billing. An org can have as many Admins as it needs — invite someone straight into this role, no request required.",
    permissions: ADVERTISER_STARTER_ROLES.Admin,
  },
  {
    name: "Member",
    summary:
      "Prepares campaigns and creative but cannot submit for review — that spend boundary stays with Owners and Admins (or a custom role you create for it). Good for anyone drafting work an admin approves.",
    permissions: ADVERTISER_STARTER_ROLES.Member,
  },
]

const ROLES_KEY = ["customer-org-roles"] as const

type RoleEdit = { name: string; permissions: AdvertiserPermission[] }

function isDirty(edit: RoleEdit, role: AdvertiserRoleDto): boolean {
  return (
    edit.name !== role.name ||
    edit.permissions.length !== role.permissions.length ||
    edit.permissions.some((p) => !role.permissions.includes(p))
  )
}

function EditableRoleName({
  value,
  onChange,
}: {
  value: string
  onChange: (name: string) => void
}) {
  const [editing, setEditing] = useState(false)

  if (editing) {
    return (
      <Input
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter") setEditing(false)
        }}
        className="h-7 text-sm font-medium"
      />
    )
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      title="Click to rename"
      className="min-w-0 flex-1 truncate rounded-sm text-left text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring"
    >
      {value || "Untitled"}
    </button>
  )
}

export function RolesSettingsView() {
  const { getToken } = useAuth()
  const queryClient = useQueryClient()
  const [edits, setEdits] = useState<Record<number, RoleEdit>>({})
  const [deleteTarget, setDeleteTarget] = useState<AdvertiserRoleDto | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [newRoleName, setNewRoleName] = useState("")
  const [newRolePermissions, setNewRolePermissions] = useState<AdvertiserPermission[]>([])

  const rolesQuery = useQuery({
    queryKey: ROLES_KEY,
    queryFn: () => listOrgRoles(getToken),
    enabled: true,
    retry: false,
  })
  const seenRoles = useRef<AdvertiserRoleDto[]>([])
  const roles = rolesQuery.data ?? null

  useEffect(() => {
    if (!roles) return
    const before = seenRoles.current
    seenRoles.current = roles
    setEdits((prev) => {
      const next: Record<number, RoleEdit> = {}
      for (const role of roles) {
        const edit = prev[role.id]
        const old = before.find((r) => r.id === role.id)
        // Only what someone changed here is kept. An untouched role follows the server, or saving
        // it would put back what a colleague has just changed.
        const untouched =
          !edit || (old !== undefined && !isDirty(edit, old))
        next[role.id] = untouched ? { name: role.name, permissions: [...role.permissions] } : edit
      }
      return next
    })
  }, [roles])

  function setRoleName(roleId: number, name: string) {
    setEdits((prev) => ({ ...prev, [roleId]: { ...prev[roleId]!, name } }))
  }

  function togglePermission(roleId: number, permission: AdvertiserPermission, checked: boolean) {
    setEdits((prev) => {
      const current = prev[roleId]!
      const permissions = checked
        ? [...current.permissions, permission]
        : current.permissions.filter((p) => p !== permission)
      return { ...prev, [roleId]: { ...current, permissions } }
    })
  }

  const saveMutation = useMutation({
    mutationFn: (role: AdvertiserRoleDto) => {
      const edit = edits[role.id]!
      return updateOrgRole(getToken, role.id, {
        name: edit.name.trim(),
        permissions: edit.permissions,
      })
    },
    onSuccess: async (_result, role) => {
      toast.success(
        role.isStarter
          ? `Customized "${edits[role.id]!.name.trim()}" for this organization`
          : `Updated "${edits[role.id]!.name.trim()}"`,
      )
      await queryClient.invalidateQueries({ queryKey: ROLES_KEY })
      await queryClient.invalidateQueries({ queryKey: ["customer-org-members"] })
      // Editing a role can change the caller's own permissions.
      await queryClient.invalidateQueries({ queryKey: ["customer-org"] })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const deleteMutation = useMutation({
    mutationFn: (role: AdvertiserRoleDto) => deleteOrgRole(getToken, role.id),
    onSuccess: async (_r, role) => {
      toast.success(`Deleted "${role.name}"`)
      setDeleteTarget(null)
      await queryClient.invalidateQueries({ queryKey: ROLES_KEY })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const createMutation = useMutation({
    mutationFn: () =>
      createOrgRole(getToken, {
        name: newRoleName.trim(),
        permissions: newRolePermissions,
      }),
    onSuccess: async () => {
      toast.success(`Created "${newRoleName.trim()}"`)
      setNewRoleName("")
      setNewRolePermissions([])
      setCreateOpen(false)
      await queryClient.invalidateQueries({ queryKey: ROLES_KEY })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  // Only a refusal means "ask an admin". Anything else is worth another try, and never hides roles already shown.
  if (rolesQuery.isError && !roles && (rolesQuery.error as { status?: number }).status !== 403) {
    return <ApiErrorBanner message="We couldn't load your roles." onRetry={() => void rolesQuery.refetch()} />
  }

  if (rolesQuery.isError && !roles) {
    return (
      <SettingsCard
        title="Roles"
        description="Only organization admins can edit roles. Ask an admin if you need a permission change."
      />
    )
  }

  if (roles === null) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-20 w-full rounded-lg" />
        <Skeleton className="h-96 w-full rounded-lg" />
      </div>
    )
  }

  return (
    <div>
      <SettingsCard
        title={
          <>
            Roles & permissions
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground hover:text-foreground"
                  onClick={() => setGuideOpen(true)}
                  aria-label="Explain seeded roles"
                >
                  <CircleHelp className="size-4" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">What do these roles mean?</TooltipContent>
            </Tooltip>
          </>
        }
        description="Tick what each role can do, then save the column."
        bodyClassName="overflow-x-auto p-0"
        action={
          <BlockableButton type="button" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden />
            Add role
          </BlockableButton>
        }
        footer={
          <p className="mr-auto text-xs text-muted-foreground">
            The owner always has every permission. Saving a starter role creates a customized copy
            for this organization only — other advertisers keep the shared defaults.
          </p>
        }
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="sticky left-0 z-10 min-w-44 bg-card pl-6">Permission</TableHead>
              <TableHead className="min-w-28 text-center">Owner</TableHead>
              {roles.map((role) => {
                const edit = edits[role.id]
                const dirty = edit ? isDirty(edit, role) : false
                return (
                  <TableHead key={role.id} className="min-w-36 py-3 align-top">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1">
                        <EditableRoleName
                          value={edit?.name ?? role.name}
                          onChange={(name) => setRoleName(role.id, name)}
                        />
                        <BlockableButton
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7 shrink-0 text-muted-foreground/70 hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                          disabled={
                            role.isStarter ||
                            role.memberCount > 0 ||
                            deleteMutation.isPending
                          }
                          onClick={() => setDeleteTarget(role)}
                          title={
                            role.isStarter
                              ? "Starter templates can't be deleted — save edits to customize for this org"
                              : role.memberCount > 0
                                ? "Reassign members before deleting"
                                : "Delete role"
                          }
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                          <span className="sr-only">Delete role</span>
                        </BlockableButton>
                      </div>
                      {role.isStarter ? (
                        <Badge variant="secondary">Starter</Badge>
                      ) : null}
                      {dirty ? (
                        <BlockableButton
                          type="button"
                          size="sm"
                          className="w-full"
                          disabled={
                            saveMutation.isPending || !edit?.name.trim()
                          }
                          loading={
                            saveMutation.isPending &&
                            saveMutation.variables?.id === role.id
                          }
                          loadingText="Saving…"
                          onClick={() => saveMutation.mutate(role)}
                        >
                          Save
                        </BlockableButton>
                      ) : null}
                    </div>
                  </TableHead>
                )
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {ADVERTISER_PERMISSIONS.map((permission) => (
              <TableRow key={permission}>
                <TableCell className="sticky left-0 z-10 bg-card pl-6 font-medium">
                  {ADVERTISER_PERMISSION_LABELS[permission]}
                </TableCell>
                <TableCell className="text-center">
                  <Check
                    className="mx-auto size-4 text-muted-foreground"
                    aria-label="Always included for the owner"
                  />
                </TableCell>
                {roles.map((role) => (
                  <TableCell key={role.id} className="text-center">
                    <Checkbox
                      checked={edits[role.id]?.permissions.includes(permission) ?? false}
                      onCheckedChange={(checked) =>
                        togglePermission(role.id, permission, checked === true)
                      }
                    />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </SettingsCard>

      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Seeded roles</DialogTitle>
            <DialogDescription>
              Every organization starts with these defaults. Customize them in the matrix or add
              your own — edits only affect your organization.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {SEEDED_ROLE_GUIDE.map((role) => (
              <div key={role.name} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold">{role.name}</h3>
                  {role.name !== "Owner" ? (
                    <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      Starter
                    </span>
                  ) : null}
                </div>
                <p className="text-sm text-muted-foreground">{role.summary}</p>
                <ul className="flex flex-wrap gap-1.5">
                  {role.permissions === "all" ? (
                    <li className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                      Every permission
                    </li>
                  ) : (
                    role.permissions.map((permission) => (
                      <li
                        key={permission}
                        className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                      >
                        {ADVERTISER_PERMISSION_LABELS[permission]}
                      </li>
                    ))
                  )}
                </ul>
              </div>
            ))}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button">Got it</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open)
          if (!open && !createMutation.isPending) {
            setNewRoleName("")
            setNewRolePermissions([])
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add role</DialogTitle>
            <DialogDescription>
              Name the role and choose which actions its members can take.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-role-name">Role name</Label>
              <Input
                id="new-role-name"
                autoFocus
                placeholder="e.g. Media buyer"
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                disabled={createMutation.isPending}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Permissions</Label>
              <div className="max-h-64 space-y-0.5 overflow-y-auto rounded-lg border p-1">
                {ADVERTISER_PERMISSIONS.map((permission) => (
                  <label
                    key={permission}
                    className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                  >
                    <Checkbox
                      checked={newRolePermissions.includes(permission)}
                      disabled={createMutation.isPending}
                      onCheckedChange={(checked) =>
                        setNewRolePermissions((prev) =>
                          checked === true
                            ? [...prev, permission]
                            : prev.filter((p) => p !== permission),
                        )
                      }
                    />
                    {ADVERTISER_PERMISSION_LABELS[permission]}
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={createMutation.isPending}>
                Cancel
              </Button>
            </DialogClose>
            <BlockableButton
              type="button"
              disabled={!newRoleName.trim() || createMutation.isPending}
              loading={createMutation.isPending}
              loadingText="Creating…"
              onClick={() => createMutation.mutate()}
            >
              <Plus aria-hidden />
              Create role
            </BlockableButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete &quot;{deleteTarget?.name}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              This can&apos;t be undone. Only custom roles with no members or pending invites can
              be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
