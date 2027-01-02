"use client"

import { useMemo, useState } from "react"
import { useAuth } from "@clerk/nextjs"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Mail, MessageSquareText, MoreHorizontal, UserPlus } from "lucide-react"
import { toast } from "sonner"

import { BlockableButton, useBlockedReason } from "@workspace/ui/components/account-restriction"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"

import type { AdvertiserInviteInput, AdvertiserMemberDto } from "@workspace/ops-contracts"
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
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"

import {
  getOrg,
  inviteOrgMember,
  listAdminRequests,
  listOrgMembers,
  listOrgRoles,
  removeOrgMember,
  renameOrg,
  revokeOrgInvitation,
  transferOrgOwnership,
  updateOrgMember,
} from "@/lib/org-client"
import { orgCan, type AdvertiserAdminRequestDto } from "@workspace/ops-contracts"
import { ADMIN_REQUESTS_KEY, AdminRequestsCard } from "@/components/settings/admin-requests-card"
import { AVATAR_TONES, IdentityPanel } from "@/components/settings/identity-panel"
import { OrgBillingCard } from "@/components/settings/org-billing-card"
import { SettingsCard } from "@/components/settings/settings-card"
import { TeamSettingsSkeleton } from "@/components/skeletons/team-settings-skeleton"

const ORG_KEY = ["customer-org"] as const
const MEMBERS_KEY = ["customer-org-members"] as const
const ROLES_KEY = ["customer-org-roles"] as const

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

export function TeamSettingsView() {
  const { getToken, isLoaded, userId } = useAuth()
  const queryClient = useQueryClient()
  const [inviteOpen, setInviteOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [roleId, setRoleId] = useState<string>("")
  const [orgName, setOrgName] = useState<string | null>(null)
  const [removeTarget, setRemoveTarget] = useState<AdvertiserMemberDto | null>(null)
  const [transferTarget, setTransferTarget] = useState<AdvertiserMemberDto | null>(null)
  const [historyTarget, setHistoryTarget] = useState<AdvertiserAdminRequestDto | null>(null)

  const orgQuery = useQuery({
    queryKey: ORG_KEY,
    queryFn: () => getOrg(getToken),
    enabled: isLoaded,
  })

  // Gate on the permission the server enforces, not on whether the members
  // request happened to succeed — a network blip must not read as "demoted".
  const canManageTeam = orgCan(orgQuery.data, "team:manage")
  const canRenameOrg = orgCan(orgQuery.data, "org:manage")

  const membersQuery = useQuery({
    queryKey: MEMBERS_KEY,
    queryFn: () => listOrgMembers(getToken),
    enabled: isLoaded && canManageTeam,
    retry: false,
  })

  // Same query AdminRequestsCard runs — shares its cache entry so this adds
  // no extra request. Once a request is reviewed it drops out of that card
  // entirely, so this is what keeps the requester's reason from vanishing:
  // a small icon on their row that reopens it.
  const adminRequestsQuery = useQuery({
    queryKey: ADMIN_REQUESTS_KEY,
    queryFn: () => listAdminRequests(getToken),
    enabled: isLoaded && canManageTeam,
    retry: false,
  })
  const latestRequestByMember = useMemo(() => {
    const byMember = new Map<string, AdvertiserAdminRequestDto>()
    for (const request of adminRequestsQuery.data ?? []) {
      // Pending requests already have their own visible card above with
      // action buttons — this icon is only for the ones that vanished.
      if (request.status === "pending") continue
      const current = byMember.get(request.clerkUserId)
      if (!current || new Date(request.createdAt) > new Date(current.createdAt)) {
        byMember.set(request.clerkUserId, request)
      }
    }
    return byMember
  }, [adminRequestsQuery.data])

  const rolesQuery = useQuery({
    queryKey: ROLES_KEY,
    queryFn: () => listOrgRoles(getToken),
    enabled: isLoaded && canManageTeam,
    retry: false,
  })

  const displayName = orgName ?? orgQuery.data?.name ?? ""

  const inviteMutation = useMutation({
    mutationFn: (input: AdvertiserInviteInput) => inviteOrgMember(getToken, input),
    onSuccess: async () => {
      toast.success("Invitation sent")
      setInviteOpen(false)
      setEmail("")
      setRoleId("")
      await queryClient.invalidateQueries({ queryKey: MEMBERS_KEY })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const renameMutation = useMutation({
    mutationFn: (name: string) => renameOrg(getToken, { name }),
    onSuccess: async (org) => {
      setOrgName(org.name)
      toast.success("Organization name updated")
      await queryClient.invalidateQueries({ queryKey: ORG_KEY })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const removeMutation = useMutation({
    mutationFn: (memberId: number) => removeOrgMember(getToken, memberId),
    onSuccess: async () => {
      toast.success("Member removed")
      void queryClient.invalidateQueries({ queryKey: ["customer-org-roles"] })
      setRemoveTarget(null)
      await queryClient.invalidateQueries({ queryKey: MEMBERS_KEY })
      await queryClient.invalidateQueries({ queryKey: ORG_KEY })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const revokeMutation = useMutation({
    mutationFn: (invitationId: number) => revokeOrgInvitation(getToken, invitationId),
    onSuccess: async () => {
      toast.success("Invitation revoked")
      await queryClient.invalidateQueries({ queryKey: MEMBERS_KEY })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  // Re-inviting the same email refreshes the token/expiry and re-sends the
  // email — POST /v1/customer/org/members already does this in place rather
  // than erroring on the org_id+email unique constraint.
  const resendMutation = useMutation({
    mutationFn: (input: AdvertiserInviteInput) => inviteOrgMember(getToken, input),
    onSuccess: async () => {
      toast.success("Invitation resent")
      await queryClient.invalidateQueries({ queryKey: MEMBERS_KEY })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const roleChangeMutation = useMutation({
    mutationFn: ({ memberId, roleId }: { memberId: number; roleId: number }) =>
      updateOrgMember(getToken, memberId, { roleId, isOwner: false }),
    onSuccess: async () => {
      toast.success("Role updated")
      void queryClient.invalidateQueries({ queryKey: ["customer-org-roles"] })
      await queryClient.invalidateQueries({ queryKey: MEMBERS_KEY })
      // Changing your own role changes what the UI may show you.
      await queryClient.invalidateQueries({ queryKey: ORG_KEY })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const transferMutation = useMutation({
    mutationFn: (memberId: number) => transferOrgOwnership(getToken, memberId),
    onSuccess: async () => {
      toast.success("Ownership transferred")
      setTransferTarget(null)
      await queryClient.invalidateQueries({ queryKey: MEMBERS_KEY })
      await queryClient.invalidateQueries({ queryKey: ORG_KEY })
      await queryClient.invalidateQueries({ queryKey: ["customer-org-deletion-status"] })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const blocked = useBlockedReason() !== null
  const roles = rolesQuery.data ?? []
  const defaultRoleId = useMemo(() => {
    const member = roles.find((r) => r.name === "Member")
    return member ? String(member.id) : roles[0] ? String(roles[0].id) : ""
  }, [roles])

  if (!isLoaded || orgQuery.isLoading || (canManageTeam && membersQuery.isLoading)) {
    return <TeamSettingsSkeleton />
  }

  if (orgQuery.isError && !orgQuery.data) {
    return <ApiErrorBanner message="We couldn't load your organization." onRetry={() => void orgQuery.refetch()} />
  }
  if (canManageTeam && membersQuery.isError && !membersQuery.data) {
    return <ApiErrorBanner message="We couldn't load your team." onRetry={() => void membersQuery.refetch()} />
  }

  if (!canManageTeam) {
    const org = orgQuery.data
    return (
      <div className="space-y-6">
        <IdentityPanel
          title={org?.name || "Your organization"}
          subtitle={`${org?.memberCount ?? 1} member${org?.memberCount === 1 ? "" : "s"}. You're a ${org?.myRoleName ?? "Member"}.`}
        >
          <p className="px-6 py-4 text-sm text-muted-foreground">
            Only organization admins can invite people or change roles.
          </p>
        </IdentityPanel>
        <AdminRequestsCard canReview={false} />
      </div>
    )
  }

  // Only the owner may transfer ownership or change their own role.
  const isOwner = orgQuery.data?.isOwner === true
  const members = membersQuery.data?.members ?? []
  const invitations = membersQuery.data?.invitations ?? []

  return (
    <div className="space-y-6">
      <IdentityPanel
        title={orgQuery.data?.name || "Your organization"}
        subtitle={
          <div className="flex items-center gap-3">
            <span className="flex -space-x-2" aria-hidden>
              {members.slice(0, 5).map((member, index) => (
                <span
                  key={member.id}
                  className={`flex size-7 items-center justify-center rounded-full text-[11px] font-semibold text-white ring-2 ring-[oklch(0.21_0.028_268)] dark:ring-[oklch(0.13_0.018_268)] ${AVATAR_TONES[index % AVATAR_TONES.length]}`}
                >
                  {getInitials(member.name ?? member.email ?? "?")}
                </span>
              ))}
            </span>
            <span>
              {members.length} member{members.length === 1 ? "" : "s"}
              {invitations.length ? `, ${invitations.length} invited` : ""}
            </span>
          </div>
        }
        action={
          <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
            <DialogTrigger asChild>
              <BlockableButton data-tour-id="team-invite">
                <UserPlus className="size-4" />
                Invite
              </BlockableButton>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Invite a teammate</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-email">Email</Label>
                  <Input
                    id="invite-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="colleague@company.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Role</Label>
                  <Select
                    value={roleId || defaultRoleId}
                    onValueChange={setRoleId}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a role" />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((role) => (
                        <SelectItem key={role.id} value={String(role.id)}>
                          {role.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <DialogFooter>
                <BlockableButton
                  disabled={!email.trim() || !(roleId || defaultRoleId) || inviteMutation.isPending}
                  loading={inviteMutation.isPending}
                  onClick={() =>
                    inviteMutation.mutate({
                      email: email.trim(),
                      roleId: Number(roleId || defaultRoleId),
                    })
                  }
                >
                  Send invite
                </BlockableButton>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        }
      />

      <AdminRequestsCard canReview={canManageTeam} />

      <SettingsCard
        title="Members"
        description="People who can work on your campaigns."
        bodyClassName="p-0"
      >
        <ul className="divide-y border-t">
          {members.map((member, index) => {
            const displayName = member.name ?? member.email ?? member.clerkUserId
            const isSelf = Boolean(userId) && member.clerkUserId === userId
            const request = latestRequestByMember.get(member.clerkUserId)
            return (
              <li key={member.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-6 py-4 transition-colors hover:bg-muted/40">
                <Avatar className="size-10">
                  <AvatarFallback
                    className={`text-xs font-semibold text-white ${AVATAR_TONES[index % AVATAR_TONES.length]}`}
                  >
                    {getInitials(displayName)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-32 flex-1 basis-0">
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <span className="truncate">{displayName}</span>
                    {isSelf ? <Badge variant="outline">You</Badge> : null}
                    {request ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 text-muted-foreground hover:text-foreground"
                        title="View their admin request"
                        onClick={() => setHistoryTarget(request)}
                      >
                        <MessageSquareText className="size-3.5" aria-hidden />
                        <span className="sr-only">View their admin request</span>
                      </Button>
                    ) : null}
                  </div>
                  {member.email ? (
                    <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                  ) : null}
                </div>
                <div className="flex items-center justify-end gap-2">
                  {member.isOwner ? (
                    <Badge>Owner</Badge>
                  ) : (
                    <Select
                      value={member.roleId != null ? String(member.roleId) : undefined}
                      disabled={blocked || (isSelf && !isOwner)}
                      onValueChange={(value) =>
                        roleChangeMutation.mutate({ memberId: member.id, roleId: Number(value) })
                      }
                    >
                      <SelectTrigger className="w-36" aria-label={`Role for ${displayName}`}>
                        <SelectValue placeholder="Role" />
                      </SelectTrigger>
                      <SelectContent>
                        {roles.map((role) => (
                          <SelectItem key={role.id} value={String(role.id)}>
                            {role.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {member.isOwner ? (
                    <span className="size-8" />
                  ) : (
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8">
                          <MoreHorizontal className="size-4" aria-hidden />
                          <span className="sr-only">Actions for {displayName}</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {isOwner ? (
                          <DropdownMenuItem disabled={blocked} onSelect={() => setTransferTarget(member)}>
                            Make owner
                          </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => setRemoveTarget(member)}
                        >
                          Remove
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            )
          })}
          {invitations.map((invite) => {
            const declined = invite.status === "declined"
            return (
              <li key={invite.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 bg-muted/30 px-6 py-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-dashed">
                  <Mail className="size-3.5 text-muted-foreground" aria-hidden />
                </span>
                <div className="min-w-32 flex-1 basis-0">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{invite.email}</span>
                    <Badge variant="outline">{declined ? "Declined" : "Invited"}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {invite.roleName ?? "Member"}
                    {declined
                      ? " · they turned this down"
                      : ` · expires ${new Date(invite.expiresAt).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" })}`}
                  </p>
                </div>
                <div className="flex justify-end gap-1">
                  <BlockableButton
                    variant="outline"
                    size="sm"
                    disabled={invite.roleId == null || resendMutation.isPending}
                    onClick={() =>
                      invite.roleId != null &&
                      resendMutation.mutate({ email: invite.email, roleId: invite.roleId })
                    }
                  >
                    {declined ? "Ask again" : "Resend"}
                  </BlockableButton>
                  {declined ? null : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={revokeMutation.isPending}
                      onClick={() => revokeMutation.mutate(invite.id)}
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </SettingsCard>

      <SettingsCard
        split
        title="Organization"
        description="The name shown on campaigns and invites. Only admins can change it."
        footer={
          canRenameOrg ? (
            <BlockableButton
              size="sm"
              disabled={
                renameMutation.isPending ||
                !displayName.trim() ||
                displayName.trim() === (orgQuery.data?.name ?? "")
              }
              loading={renameMutation.isPending}
              onClick={() => renameMutation.mutate(displayName.trim())}
            >
              Save name
            </BlockableButton>
          ) : null
        }
      >
        <div className="max-w-md space-y-1.5">
          <Label htmlFor="org-name">Organization name</Label>
          <Input
            id="org-name"
            value={displayName}
            onChange={(e) => setOrgName(e.target.value)}
            placeholder="Acme Media"
            disabled={!canRenameOrg}
          />
        </div>
      </SettingsCard>

      <OrgBillingCard org={orgQuery.data} />

      <AlertDialog open={removeTarget !== null} onOpenChange={() => setRemoveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove {removeTarget?.name ?? removeTarget?.email ?? "this member"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              They&apos;ll lose access to this organization immediately. You can re-invite them
              later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => removeTarget && removeMutation.mutate(removeTarget.id)}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={transferTarget !== null} onOpenChange={() => setTransferTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Make {transferTarget?.name ?? transferTarget?.email ?? "this member"} the owner?
            </AlertDialogTitle>
            <AlertDialogDescription>
              You&apos;ll become a regular member and lose owner access. They&apos;ll become the
              organization&apos;s sole owner. This can only be undone by having them transfer it
              back to you.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => transferTarget && transferMutation.mutate(transferTarget.id)}
            >
              Make owner
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={historyTarget !== null} onOpenChange={(open) => !open && setHistoryTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Admin request</DialogTitle>
          </DialogHeader>
          {historyTarget ? (
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium">
                  {historyTarget.name ?? historyTarget.email ?? "This member"}
                </span>
                <Badge variant={historyTarget.status === "approved" ? "secondary" : "outline"}>
                  {historyTarget.status === "approved"
                    ? "Approved"
                    : historyTarget.status === "withdrawn"
                      ? "Withdrawn"
                      : "Declined"}
                </Badge>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Their reason
                </p>
                <p className="mt-1 whitespace-pre-line">{historyTarget.reason}</p>
              </div>
              {historyTarget.reviewNote ? (
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Note from {historyTarget.reviewedByName ?? "the reviewer"}
                  </p>
                  <p className="mt-1 whitespace-pre-line">{historyTarget.reviewNote}</p>
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setHistoryTarget(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
