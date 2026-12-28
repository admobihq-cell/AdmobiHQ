"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Eye, Loader2, Plus, Radio, RotateCcw, Trash2 } from "lucide-react"
import { toast } from "sonner"

import {
  describeAnnouncementTargets,
  moneyOutcomeUnknown,
  type AnnouncementDto,
  type OutreachIntent,
} from "@workspace/ops-contracts"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { OpsApiError, formatApiError } from "@workspace/ops-api-client"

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
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { DashboardTabs } from "@workspace/ui/components/dashboard/dashboard-tabs"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip"

import {
  DataTable,
  DataTableSortHeader,
  type ColumnDef,
  type SortingState,
} from "@/components/ui/data-table"
import { PageHero } from "@/components/ui/page-hero"
import { TablePagination } from "@/components/ui/table-pagination"
import { BulkBar, TableToolbar } from "@/components/ui/table-toolbar"
import { exportTableRows, type ExportColumn, type ExportFormat } from "@/lib/table-export"
import { useDebouncedValue } from "@/lib/use-debounced-value"
import { useRowSelection } from "@/lib/use-row-selection"
import { formatDateTime } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"

import { AnnouncementDetailDialog } from "./announcement-detail-dialog"
import { AnnouncementTemplatesPanel, useAnnouncementTemplates } from "./announcement-templates-panel"
import {
  AnnouncementFormDialog,
  type AnnouncementFormValues,
  type OrgFormValues,
} from "./announcement-form-dialog"
import { describeAudience, describeChannels } from "./outreach-fields"

type Paginated<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

type PendingBroadcast = {
  title: string
  body: string
  category: string
  targetApps: string[]
  mode: "new" | "resend"
  /** New upload (cropped JPEG). Prefer this over image_url when present. */
  imageBlob?: Blob | null
  /** Existing public image URL, e.g. when resending. */
  image_url?: string | null
}

type AnnouncementsViewProps = {
  initialData: Paginated<AnnouncementDto>
  /** From the Advertisers dashboard's Message buttons: open the composer on these organizations. */
  initialOrgIds?: number[]
  initialIntent?: OutreachIntent | null
}

const VIEWS = [
  { value: "sent", label: "Sent" },
  { value: "templates", label: "Templates" },
]

const exportColumns: ExportColumn<AnnouncementDto>[] = [
  { key: "sent", header: "Sent", value: (r) => formatDateTime(r.created_at) },
  { key: "title", header: "Title", value: (r) => r.title },
  { key: "category", header: "Category", value: (r) => r.category },
  { key: "audience", header: "Audience", value: (r) => describeAudience(r) },
  { key: "delivered", header: "Delivered", value: (r) => `${r.delivered_count}/${r.target_count}` },
  { key: "status", header: "Status", value: (r) => (r.deleted_at ? "deleted" : r.status) },
  { key: "sentBy", header: "Sent by", value: (r) => r.sent_by_email },
]

export function AnnouncementsView({ initialData, initialOrgIds = [], initialIntent = null }: AnnouncementsViewProps) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(initialData.page)
  const [pageSize, setPageSize] = useState(initialData.pageSize)
  const [view, setView] = useState("sent")
  const router = useRouter()
  // The dashboard's Message buttons arrive with orgs and an intent in the URL. They apply to that one
  // opening only: closing or finishing clears them, so "New announcement" afterwards starts blank.
  const [prefill, setPrefill] = useState({ orgIds: initialOrgIds, intent: initialIntent })
  const [formOpen, setFormOpen] = useState(initialOrgIds.length > 0)
  const [pendingOrgs, setPendingOrgs] = useState<OrgFormValues | null>(null)
  const templates = useAnnouncementTemplates()
  const [pending, setPending] = useState<PendingBroadcast | null>(null)
  const [pendingDelete, setPendingDelete] = useState<AnnouncementDto | null>(null)
  const [viewing, setViewing] = useState<AnnouncementDto | null>(null)
  const [sorting, setSorting] = useState<SortingState>([])
  const sortDir = sorting[0]?.desc === false ? "asc" : "desc"
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search.trim())

  const announcementsQuery = useQuery({
    queryKey: ["ops-announcements", { page, pageSize, sortDir, search: debouncedSearch }],
    queryFn: () =>
      client.notifications.list({
        page,
        pageSize,
        sortDir,
        search: debouncedSearch || undefined,
      }),
    initialData:
      page === initialData.page &&
      pageSize === initialData.pageSize &&
      sortDir === "desc" &&
      !debouncedSearch
        ? initialData
        : undefined,
    placeholderData: keepPreviousData,
  })
  // A failed filter must not show the unfiltered first page as if it were the answer.
  const failed = announcementsQuery.isError && !announcementsQuery.data
  const data = announcementsQuery.data ?? (failed ? { ...initialData, items: [], total: 0 } : initialData)

  const selection = useRowSelection(data.items, [page, pageSize, sortDir, debouncedSearch])
  const exportRows = (format: ExportFormat, rows: AnnouncementDto[], scope: "selected" | null) =>
    void exportTableRows({
      format,
      title: "Announcements",
      scope,
      columns: exportColumns,
      rows,
      entity: "announcements",
      client,
    })

  function changeSort(updater: SortingState | ((old: SortingState) => SortingState)) {
    setSorting(updater)
    setPage(1)
  }

  const closeComposer = () => {
    setFormOpen(false)
    setPending(null)
    setPendingOrgs(null)
    if (prefill.orgIds.length > 0) {
      setPrefill({ orgIds: [], intent: null })
      router.replace("/announcements")
    }
  }

  const deleteMutation = useMutation({
    mutationFn: (announcement: AnnouncementDto) => client.notifications.delete(announcement.id),
    onSuccess: () => {
      toast.success("Announcement deleted")
      setPendingDelete(null)
      setPage(1)
      void queryClient.invalidateQueries({ queryKey: ["ops-announcements"] })
    },
    onError: (e) => toast.error(formatApiError(e)),
  })
  const deleting = deleteMutation.isPending
  const handleDelete = () => {
    if (!pendingDelete) return
    deleteMutation.mutate(pendingDelete)
  }

  // A send that got no answer may have gone out, and sending again reaches everyone twice.
  const onSendError = (e: unknown) => {
    const imageFailed = e instanceof Error && e.name === "ImageUploadError"
    if (!imageFailed && moneyOutcomeUnknown(e instanceof OpsApiError ? e.status : null)) {
      toast.error("We didn't get an answer, so this may already be sent. Check the list before you send it again.")
      void queryClient.invalidateQueries({ queryKey: ["ops-announcements"] })
      return
    }
    toast.error(formatApiError(e))
  }

  const sendMutation = useMutation({
    mutationFn: async (broadcast: PendingBroadcast) => {
      let imageUrl = broadcast.image_url ?? undefined
      if (broadcast.imageBlob) {
        const uploaded = await client.notifications.uploadImage(
          new File([broadcast.imageBlob], "announcement.jpg", { type: "image/jpeg" }),
        ).catch((e: unknown) => {
          throw Object.assign(new Error(formatApiError(e)), { name: "ImageUploadError" })
        })
        imageUrl = uploaded.url
      }
      return client.notifications.broadcast({
        title: broadcast.title,
        body: broadcast.body,
        category: broadcast.category as
          | "announcement"
          | "campaign"
          | "billing"
          | "promo"
          | "system",
        target_apps: broadcast.targetApps as ("customer-mobile" | "driver-mobile")[],
        image_url: imageUrl ?? null,
      })
    },
    onSuccess: (_result, broadcast) => {
      toast.success(broadcast.mode === "resend" ? "Announcement resent" : "Announcement sent")
      closeComposer()
      setPage(1)
      void queryClient.invalidateQueries({ queryKey: ["ops-announcements"] })
    },
    onError: onSendError,
  })
  const saving = sendMutation.isPending
  const handleSend = () => {
    if (!pending) return
    sendMutation.mutate(pending)
  }

  const sendOrgsMutation = useMutation({
    mutationFn: (values: OrgFormValues) =>
      client.notifications.broadcastOrgs({
        org_ids: values.orgIds,
        member_scope: values.scope,
        channels: values.channels,
        category: values.category as "announcement" | "campaign" | "billing" | "promo" | "system",
        title: values.title,
        body: values.body,
        template_id: values.templateId,
        ...(values.channels.includes("email")
          ? { email_subject: values.emailSubject, email_body: values.emailBody }
          : {}),
      }),
    onSuccess: (_result, values) => {
      toast.success(
        `Sent to ${values.people} ${values.people === 1 ? "person" : "people"} in ${values.organizations} ${values.organizations === 1 ? "organization" : "organizations"}`,
      )
      closeComposer()
      setPage(1)
      void queryClient.invalidateQueries({ queryKey: ["ops-announcements"] })
    },
    onError: onSendError,
  })

  // The confirm stacks over the composer, so Cancel returns to the draft;
  // a successful send closes both.
  const queueNewAnnouncement = (values: AnnouncementFormValues) => {
    setPending({
      title: values.title,
      body: values.body,
      category: values.category,
      targetApps: values.targetApps,
      mode: "new",
      imageBlob: values.imageBlob,
    })
  }

  const queueResend = (announcement: AnnouncementDto) =>
    setPending({
      title: announcement.title,
      body: announcement.body,
      category: announcement.category ?? "announcement",
      targetApps: announcement.target_apps,
      mode: "resend",
      image_url: announcement.image_url,
    })

  const columns: ColumnDef<AnnouncementDto, any>[] = [
    {
      accessorKey: "created_at",
      header: ({ column }) => (
        <DataTableSortHeader
          label="Sent"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      meta: { headerClassName: "w-[9%]", cellClassName: "max-w-0 truncate text-muted-foreground" },
      cell: ({ row }) => (
        <span title={formatDateTime(row.original.created_at)}>
          {formatDateTime(row.original.created_at)}
        </span>
      ),
    },
    {
      id: "title",
      header: "Title",
      meta: { headerClassName: "w-[14%]", cellClassName: "max-w-0 truncate font-medium" },
      cell: ({ row }) => <span title={row.original.title}>{row.original.title}</span>,
    },
    {
      id: "category",
      header: "Category",
      meta: { headerClassName: "w-[10%]", cellClassName: "max-w-0 overflow-hidden" },
      cell: ({ row }) => <Badge variant="outline">{row.original.category ?? "announcement"}</Badge>,
    },
    {
      id: "target",
      header: "Target",
      meta: { headerClassName: "w-[13%]", cellClassName: "max-w-0 truncate" },
      cell: ({ row }) => {
        const targets = describeAudience(row.original)
        return <span title={targets}>{targets}</span>
      },
    },
    {
      id: "message",
      header: "Message",
      meta: { headerClassName: "w-[26%]", cellClassName: "max-w-0" },
      cell: ({ row }) => (
        <button
          type="button"
          className="block w-full truncate text-left text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          onClick={() => setViewing(row.original)}
          title="View full announcement"
        >
          {row.original.body}
        </button>
      ),
    },
    {
      id: "delivered",
      header: "Delivered",
      meta: { headerClassName: "w-[10%]", cellClassName: "max-w-0 truncate tabular-nums" },
      cell: ({ row }) => {
        const r = row.original
        return (
          <span
            title={
              r.invalid_count > 0
                ? `${r.delivered_count}/${r.target_count} delivered · ${r.invalid_count} invalid`
                : `${r.delivered_count}/${r.target_count} delivered`
            }
          >
            {r.delivered_count}/{r.target_count}
          </span>
        )
      },
    },
    {
      id: "status",
      header: "Status",
      meta: { headerClassName: "w-[10%]", cellClassName: "max-w-0" },
      cell: ({ row }) =>
        row.original.deleted_at ? (
          <Badge variant="destructive">Deleted</Badge>
        ) : (
          <Badge variant={row.original.status === "failed" ? "destructive" : "secondary"}>
            {row.original.status}
          </Badge>
        ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      meta: { headerClassName: "w-[8%] text-right", cellClassName: "text-right" },
      cell: ({ row }) => {
        const announcement = row.original
        return (
          <div className="flex items-center justify-end gap-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="View announcement"
                  onClick={() => setViewing(announcement)}
                >
                  <Eye />
                </Button>
              </TooltipTrigger>
              <TooltipContent>View</TooltipContent>
            </Tooltip>
            {announcement.audience === "orgs" ? null : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Resend announcement"
                    disabled={saving}
                    onClick={() => queueResend(announcement)}
                  >
                    <RotateCcw />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Resend</TooltipContent>
              </Tooltip>
            )}
            {announcement.deleted_at ? null : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Delete announcement"
                    className="text-destructive hover:text-destructive"
                    disabled={deleting}
                    onClick={() => setPendingDelete(announcement)}
                  >
                    <Trash2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Delete</TooltipContent>
              </Tooltip>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <div className="flex flex-1 flex-col gap-6">
      {failed ? (
        <ApiErrorBanner message={formatApiError(announcementsQuery.error)} onRetry={() => void announcementsQuery.refetch()} />
      ) : null}
      <PageHero
        title="Announcements"
        description="Broadcast to the customer and driver apps, or message chosen advertiser organizations."
        actions={
          <Button size="sm" onClick={() => setFormOpen(true)}>
            <Plus data-icon="inline-start" />
            New announcement
          </Button>
        }
      />

      <DashboardTabs tabs={VIEWS} value={view} onChange={setView} />

      {view === "templates" ? (
        <AnnouncementTemplatesPanel />
      ) : (
      <>
      <TableToolbar
        search={{
          value: search,
          onChange: (next) => {
            setSearch(next)
            setPage(1)
          },
          placeholder: "Search title or message…",
        }}
        onExport={(format) => exportRows(format, data.items, null)}
        exportDisabled={!data.items.length}
      />

      <BulkBar
        count={selection.count}
        onExport={(format) => exportRows(format, selection.selectedRows, "selected")}
        onClear={selection.clear}
      />

      <div className="overflow-hidden rounded-lg border bg-card shadow-none [&_[data-slot=table-container]]:overflow-hidden">
        {!data.items.length ? (
          <div className="flex h-32 flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-foreground">No announcements yet.</p>
            <p className="mt-1 text-xs text-muted-foreground">Sent broadcasts will appear here.</p>
          </div>
        ) : (
          <DataTable
            columns={[selection.selectColumn, ...columns]}
            data={data.items}
            sorting={sorting}
            onSortingChange={changeSort}
            getRowId={(row) => String(row.id)}
            rowClassName={(row) => (selection.selectedIds.has(row.id) ? "bg-muted/50" : undefined)}
            tableClassName="table-fixed w-full"
          />
        )}
      </div>

      <TablePagination
        page={data.page}
        totalPages={data.totalPages}
        total={data.total}
        onPageChange={setPage}
        pageSize={pageSize}
        onPageSizeChange={(size) => {
          setPageSize(size)
          setPage(1)
        }}
      />
      </>
      )}

      <AnnouncementFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          if (open) setFormOpen(true)
          else {
            closeComposer()
          }
        }}
        saving={saving || sendOrgsMutation.isPending}
        onSubmit={queueNewAnnouncement}
        onSubmitOrgs={setPendingOrgs}
        templates={templates.data ?? []}
        initialOrgIds={prefill.orgIds}
        initialIntent={prefill.intent}
      />

      <AnnouncementDetailDialog
        announcement={viewing}
        onClose={() => setViewing(null)}
        saving={saving}
        deleting={deleting}
        onResend={(announcement) => {
          queueResend(announcement)
          setViewing(null)
        }}
        onDelete={(announcement) => {
          setPendingDelete(announcement)
          setViewing(null)
        }}
      />

      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Radio className="size-4" />
              {pending
                ? `${pending.mode === "resend" ? "Resend" : "Send"} to ${describeAnnouncementTargets(pending.targetApps)}?`
                : "Send announcement?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.mode === "resend" ? (
                <>
                  This sends &ldquo;{pending.title}&rdquo; again as a new push to every installed{" "}
                  {describeAnnouncementTargets(pending.targetApps)} app
                  {pending.image_url || pending.imageBlob ? ", including its image" : ""}. This
                  can&apos;t be undone.
                </>
              ) : (
                <>
                  This sends a real push notification to every installed{" "}
                  {pending ? describeAnnouncementTargets(pending.targetApps) : ""} app
                  {pending?.imageBlob ? ", with your attached image" : ""}. This can&apos;t be
                  undone.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); handleSend() }} disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : pending?.mode === "resend" ? (
                "Resend"
              ) : (
                "Send"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pendingOrgs !== null} onOpenChange={(open) => !open && setPendingOrgs(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Radio className="size-4" />
              {pendingOrgs
                ? `Send to ${pendingOrgs.people} ${pendingOrgs.people === 1 ? "person" : "people"} in ${pendingOrgs.organizations} ${pendingOrgs.organizations === 1 ? "organization" : "organizations"}?`
                : "Send message?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingOrgs ? (
                <>
                  &ldquo;{pendingOrgs.title}&rdquo; goes to{" "}
                  {pendingOrgs.scope === "owners_admins" ? "the owners and admins" : "every member"} of{" "}
                  {pendingOrgs.orgNames.length <= 3
                    ? pendingOrgs.orgNames.join(", ")
                    : `${pendingOrgs.orgNames.slice(0, 3).join(", ")} and ${pendingOrgs.orgNames.length - 3} more`}{" "}
                  by {describeChannels(pendingOrgs.channels).toLowerCase()}. This can&apos;t be undone.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sendOrgsMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                if (pendingOrgs) sendOrgsMutation.mutate(pendingOrgs)
              }}
              disabled={sendOrgsMutation.isPending}
            >
              {sendOrgsMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : "Send"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="size-4" />
              Delete this announcement?
            </AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{pendingDelete?.title}&rdquo; will be hidden from the customer app. It stays
              in this list marked as Deleted for audit history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleDelete()
              }}
              disabled={deleting}
            >
              {deleting ? <Loader2 className="size-4 animate-spin" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
