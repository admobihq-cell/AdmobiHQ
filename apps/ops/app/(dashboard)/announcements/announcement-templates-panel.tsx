"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Archive, Pencil, Plus } from "lucide-react"
import { toast } from "sonner"

import type { AnnouncementTemplateDto } from "@workspace/ops-contracts"
import { formatApiError } from "@workspace/ops-api-client"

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
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip"

import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { formatDateTime } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"

import { AnnouncementTemplateDialog, type TemplateFormValues } from "./announcement-template-dialog"
import { describeChannels, INTENT_LABELS } from "./outreach-fields"

export const TEMPLATES_QUERY_KEY = ["ops-announcement-templates"] as const

/** The key is internal; ops only ever types a name. */
function keyFromName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "template"
}

export function useAnnouncementTemplates() {
  const client = useOpsClient()
  return useQuery({
    queryKey: TEMPLATES_QUERY_KEY,
    queryFn: async () => (await client.announcementTemplates.list()).items,
  })
}

export function AnnouncementTemplatesPanel() {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const templates = useAnnouncementTemplates()
  const [editing, setEditing] = useState<AnnouncementTemplateDto | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [archiving, setArchiving] = useState<AnnouncementTemplateDto | null>(null)

  const refresh = () => queryClient.invalidateQueries({ queryKey: TEMPLATES_QUERY_KEY })

  const save = useMutation({
    mutationFn: (values: TemplateFormValues) =>
      editing
        ? client.announcementTemplates.update(editing.id, values)
        : client.announcementTemplates.create({ key: keyFromName(values.name), ...values }),
    onSuccess: () => {
      toast.success(editing ? "Template saved" : "Template created")
      setDialogOpen(false)
      void refresh()
    },
    onError: (e) => {
      const message = formatApiError(e)
      toast.error(
        message.includes("already exists") ? "A template with that name already exists. Choose another name." : message,
      )
    },
  })

  const archive = useMutation({
    mutationFn: (template: AnnouncementTemplateDto) => client.announcementTemplates.archive(template.id),
    onSuccess: () => {
      toast.success("Template archived")
      setArchiving(null)
      void refresh()
    },
    onError: (e) => toast.error(formatApiError(e)),
  })

  const columns: ColumnDef<AnnouncementTemplateDto, any>[] = [
    {
      id: "name",
      header: "Template",
      meta: { headerClassName: "w-[24%]", cellClassName: "max-w-0" },
      cell: ({ row }) => (
        <button
          type="button"
          className="block w-full truncate text-left font-medium underline-offset-2 hover:underline"
          onClick={() => {
            setEditing(row.original)
            setDialogOpen(true)
          }}
          title={row.original.name}
        >
          {row.original.name}
        </button>
      ),
    },
    {
      id: "intent",
      header: "Use it for",
      meta: { headerClassName: "w-[16%]", cellClassName: "max-w-0 overflow-hidden" },
      cell: ({ row }) => <Badge variant="outline">{INTENT_LABELS[row.original.intent]}</Badge>,
    },
    {
      id: "message",
      header: "Message",
      meta: { headerClassName: "w-[28%]", cellClassName: "max-w-0 truncate text-muted-foreground" },
      cell: ({ row }) => <span title={row.original.body}>{row.original.body}</span>,
    },
    {
      id: "channels",
      header: "Channels",
      meta: { headerClassName: "w-[14%]", cellClassName: "max-w-0 truncate text-muted-foreground" },
      cell: ({ row }) => {
        const text = describeChannels(row.original.default_channels)
        return <span title={text}>{text}</span>
      },
    },
    {
      id: "edited",
      header: "Last edited",
      meta: { headerClassName: "w-[10%]", cellClassName: "max-w-0 truncate text-muted-foreground" },
      cell: ({ row }) => (
        <span title={`${formatDateTime(row.original.updated_at)} by ${row.original.updated_by_email}`}>
          {formatDateTime(row.original.updated_at)}
        </span>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      meta: { headerClassName: "w-[8%] text-right", cellClassName: "text-right" },
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Edit ${row.original.name}`}
                onClick={() => {
                  setEditing(row.original)
                  setDialogOpen(true)
                }}
              >
                <Pencil />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Edit</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Archive ${row.original.name}`}
                className="text-destructive hover:text-destructive"
                onClick={() => setArchiving(row.original)}
              >
                <Archive />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Archive</TooltipContent>
          </Tooltip>
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Ready-made wording for messages to advertiser organizations. Picking one in a new announcement fills
          the fields, and you can still change them before sending.
        </p>
        <Button
          size="sm"
          onClick={() => {
            setEditing(null)
            setDialogOpen(true)
          }}
        >
          <Plus data-icon="inline-start" />
          New template
        </Button>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-none [&_[data-slot=table-container]]:overflow-hidden">
        {templates.isPending ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : templates.isError ? (
          <div className="flex h-32 flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm font-medium">Couldn&apos;t load templates.</p>
            <Button variant="outline" size="sm" onClick={() => void templates.refetch()}>
              Try again
            </Button>
          </div>
        ) : templates.data.length === 0 ? (
          <div className="flex h-32 flex-col items-center justify-center text-center">
            <p className="text-sm font-medium">No templates yet.</p>
            <p className="mt-1 text-xs text-muted-foreground">Create one to reuse its wording.</p>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={templates.data}
            getRowId={(row) => String(row.id)}
            tableClassName="table-fixed w-full"
          />
        )}
      </div>

      <AnnouncementTemplateDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        template={editing}
        saving={save.isPending}
        onSubmit={(values) => save.mutate(values)}
      />

      <AlertDialog open={archiving !== null} onOpenChange={(open) => !open && setArchiving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive &ldquo;{archiving?.name}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              It disappears from the template picker. Messages already sent from it are not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archive.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                if (archiving) archive.mutate(archiving)
              }}
              disabled={archive.isPending}
            >
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
