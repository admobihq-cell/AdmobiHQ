"use client"

import { useEffect, useMemo, useState } from "react"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { splitCsv } from "@workspace/ops-contracts"
import { ChevronDown, Loader2, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { formatApiError, getApiBaseUrl } from "@workspace/ops-api-client"
import { clearBlankFields } from "@workspace/ops-contracts"
import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"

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
import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Textarea } from "@workspace/ui/components/textarea"
import { cn } from "@workspace/ui/lib/utils"

import { formatDateTime } from "@/lib/format"
import { exportTableRows, type ExportColumn, type ExportFormat } from "@/lib/table-export"
import { useRowSelection } from "@/lib/use-row-selection"
import { BulkBar, FilterSelect, TableToolbar } from "@/components/ui/table-toolbar"
import { apiPathToPermission, resolveOpsResource, useOpsClient } from "@/lib/ops-client"
import { EntityTableSkeleton } from "@/components/entity/entity-table-skeleton"
import { DataTable, type ColumnDef as TanStackColumnDef } from "@/components/ui/data-table"
import { PageHero } from "@/components/ui/page-hero"
import { TablePagination } from "@/components/ui/table-pagination"

const DEFAULT_PAGE_SIZE = 25

// Floating side-sheet layout: fixed header and footer, the body scrolls.
export const SHEET_HEADER = "gap-1 border-b px-5 pt-5 pb-4"
export const SHEET_BODY = "flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5"
export const SHEET_FOOTER = "mt-0 flex-row justify-end gap-2 border-t bg-muted/30 px-5 py-3"

export type ColumnDef<T> = {
  key: string
  header: string
  render: (row: T) => React.ReactNode
  csv?: (row: T) => string | number | null
}

export type DetailFieldDef<T> = {
  key: string
  label: string
  render: (row: T) => React.ReactNode
}

type Paginated<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export type StatusBulkOption = {
  value: string
  label: string
}

export type BulkActionDef<T> = {
  id: string
  label: string
  variant?: "default" | "destructive" | "outline"
  confirm?: {
    title: string
    description: (count: number) => string
  }
  action: (ids: number[], rows: T[]) => Promise<void>
}

type EntityPageProps<T extends { id: number }> = {
  title: string
  description: string
  apiPath: string
  columns: ColumnDef<T>[]
  emptyMessage?: string
  initialData?: Paginated<T>
  detailFields?: DetailFieldDef<T>[]
  getRecordTitle?: (row: T) => string
  /** Extra buttons in the record panel's footer. */
  detailActions?: (row: T) => React.ReactNode
  statusBulkOptions?: StatusBulkOption[]
  statusFilterOptions?: StatusBulkOption[]
  bulkActions?: BulkActionDef<T>[]
  renderForm: (props: {
    open: boolean
    onOpenChange: (open: boolean) => void
    initial?: T | null
    onSubmit: (values: Record<string, unknown>) => Promise<void>
    saving: boolean
  }) => React.ReactNode
}

export function EntityPage<T extends { id: number }>({
  title,
  description,
  apiPath,
  columns,
  emptyMessage = "No records yet.",
  initialData,
  detailFields,
  getRecordTitle,
  detailActions,
  statusBulkOptions,
  statusFilterOptions,
  bulkActions = [],
  renderForm,
}: EntityPageProps<T>) {
  const opsClient = useOpsClient()
  const resource = useMemo(
    () => resolveOpsResource(opsClient, apiPath),
    [opsClient, apiPath],
  )
  const queryClient = useQueryClient()
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<T | null>(null)
  const [viewing, setViewing] = useState<T | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<T | null>(null)
  const [bulkConfirm, setBulkConfirm] = useState<{
    title: string
    description: string
    destructive?: boolean
    onConfirm: () => Promise<void>
  } | null>(null)

  const listQueryKey = ["ops-entity", apiPath, { page, pageSize, search, statusFilter }] as const

  const {
    data,
    isLoading: loading,
    isError,
    error: fetchErrorRaw,
    refetch,
  } = useQuery({
    queryKey: listQueryKey,
    queryFn: () =>
      resource.list({
        page,
        pageSize,
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      }) as unknown as Promise<Paginated<T>>,
    initialData:
      initialData && page === 1 && pageSize === DEFAULT_PAGE_SIZE && !search && !statusFilter
        ? initialData
        : undefined,
    placeholderData: keepPreviousData,
  })

  const fetchError = isError
    ? formatApiError(fetchErrorRaw, {
        apiUrl: getApiBaseUrl(),
        networkHint: `Cannot reach the ops API. Run \`npm run env:pull -w ops\` and confirm the API is running.`,
      })
    : null

  const items = useMemo(() => data?.items ?? [], [data?.items])
  const {
    selectedIds,
    selectedRows,
    count: selectedCount,
    clear: clearSelection,
    selectColumn,
  } = useRowSelection(items, [page, pageSize, search, statusFilter, apiPath])
  const exportColumns: ExportColumn<T>[] = columns
    .filter((c) => c.csv)
    .map((c) => ({ key: c.key, header: c.header, value: c.csv! }))
  const exportRows = (format: ExportFormat, rows: T[], scope: "selected" | null) =>
    void exportTableRows({
      format,
      title,
      scope,
      columns: exportColumns,
      rows,
      entity: apiPathToPermission(apiPath),
      client: opsClient,
    })

  const detailRows =
    detailFields ??
    columns.map((column) => ({
      key: column.key,
      label: column.header,
      render: column.render,
    }))

  const postBulk = async (body: Record<string, unknown>) => {
    return resource.bulk(body as never)
  }

  // Drop rows from every cached page of this entity's list immediately, so a
  // deleted record can't linger on screen for the ~1s an invalidate+refetch
  // takes to come back. The invalidate still runs afterwards to reconcile
  // pagination (a page that's now one row short pulls the next row in).
  const dropFromListCache = (removed: Set<number>) => {
    queryClient.setQueriesData<Paginated<T>>(
      { queryKey: ["ops-entity", apiPath] },
      (old) =>
        old
          ? {
              ...old,
              items: old.items.filter((row) => !removed.has(row.id)),
              total: Math.max(0, old.total - removed.size),
            }
          : old,
    )
  }

  const bulkMutation = useMutation({
    mutationFn: (action: () => Promise<void>) => action(),
    onSuccess: () => {
      clearSelection()
      void queryClient.invalidateQueries({ queryKey: ["ops-entity", apiPath] })
    },
    onError: (e) => toast.error(formatApiError(e)),
    onSettled: () => setBulkConfirm(null),
  })

  const runBulkAction = (action: () => Promise<void>) => bulkMutation.mutate(action)

  const handleBulkDelete = () => {
    const ids = selectedRows.map((row) => row.id)
    setBulkConfirm({
      title: `Delete ${ids.length} record${ids.length === 1 ? "" : "s"}?`,
      description: `This action cannot be undone. ${ids.length} record${ids.length === 1 ? "" : "s"} will be permanently removed.`,
      destructive: true,
      onConfirm: async () => {
        const result = await postBulk({ action: "delete", ids })
        dropFromListCache(new Set(ids))
        toast.success(`Deleted ${result.count} record${result.count === 1 ? "" : "s"}`)
      },
    })
  }

  const handleBulkStatus = (status: string, label: string) => {
    const ids = selectedRows.map((row) => row.id)
    void runBulkAction(async () => {
      const result = await postBulk({ action: "updateStatus", ids, status })
      toast.success(
        `Updated ${result.count} record${result.count === 1 ? "" : "s"} to ${label}`,
      )
    })
  }

  const saveMutation = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      (editing
        ? resource.update(editing.id, clearBlankFields(values) as never)
        : resource.create(values as never)) as unknown as Promise<T>,
    onSuccess: () => {
      toast.success(editing ? "Updated" : "Created")
      setFormOpen(false)
      setEditing(null)
      setViewing(null)
      void queryClient.invalidateQueries({ queryKey: ["ops-entity", apiPath] })
    },
    onError: (e) => toast.error(formatApiError(e)),
  })
  const handleSubmit = async (values: Record<string, unknown>) => {
    // onError above already surfaces a toast; mutateAsync still rejects the
    // returned promise on failure, and the JSX call site fires this with
    // `void onSubmit(values)` — swallow here so a failed save doesn't also
    // surface as an unhandled promise rejection (e.g. to Sentry).
    await saveMutation.mutateAsync(values).catch(() => {})
  }

  const deleteMutation = useMutation({
    mutationFn: (target: T) => resource.delete(target.id),
    onSuccess: (_result, target) => {
      toast.success("Deleted")
      setDeleteTarget(null)
      setViewing(null)
      dropFromListCache(new Set([target.id]))
      void queryClient.invalidateQueries({ queryKey: ["ops-entity", apiPath] })
    },
    onError: (e) => toast.error(formatApiError(e)),
  })
  const handleDelete = () => {
    if (!deleteTarget) return
    deleteMutation.mutate(deleteTarget)
  }

  const quickStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: T["id"]; status: string }) =>
      resource.update(id, { status } as never) as unknown as Promise<T>,
    onSuccess: (_result, { id, status }) => {
      toast.success("Status updated")
      // Another record may have been opened since.
      setViewing((prev) => (prev?.id === id ? ({ ...prev, status } as T) : prev))
      void queryClient.invalidateQueries({ queryKey: ["ops-entity", apiPath] })
    },
    onError: (e) => toast.error(formatApiError(e)),
  })
  const handleQuickStatusChange = (status: string) => {
    if (viewing) quickStatusMutation.mutate({ id: viewing.id, status })
  }

  const saving = saveMutation.isPending || quickStatusMutation.isPending
  const deleting = deleteMutation.isPending

  const tableColumns: TanStackColumnDef<T, any>[] = [
    selectColumn,
    ...columns.map(
      (col): TanStackColumnDef<T, any> => ({
        id: col.key,
        header: col.header,
        cell: ({ row }) => col.render(row.original),
      }),
    ),
    {
      id: "actions",
      header: "Actions",
      meta: { className: "w-[100px]" },
      cell: ({ row }) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(row.original)
              setFormOpen(true)
            }}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => setDeleteTarget(row.original)}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHero title={title} description={description} />

      <TableToolbar
        search={{
          value: search,
          onChange: (value) => {
            setSearch(value)
            setPage(1)
          },
        }}
        onExport={(format) => exportRows(format, items, null)}
        exportDisabled={!items.length}
        filters={
          statusFilterOptions?.length ? (
            <FilterSelect
              value={statusFilter}
              onChange={(value) => {
                setStatusFilter(value)
                setPage(1)
              }}
              options={statusFilterOptions}
              allLabel="All statuses"
            />
          ) : null
        }
        actions={
          <Button
            size="sm"
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            <Plus data-icon="inline-start" />
            Add
          </Button>
        }
      />

      {fetchError ? (
        <ApiErrorBanner
          message={fetchError}
          onRetry={() => void refetch()}
        />
      ) : null}

      <BulkBar
        count={selectedCount}
        onExport={(format) => exportRows(format, selectedRows, "selected")}
        onClear={clearSelection}
        busy={bulkMutation.isPending}
      >
        {statusBulkOptions && statusBulkOptions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={bulkMutation.isPending}>
                Set status
                <ChevronDown data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {statusBulkOptions.map((option) => (
                <DropdownMenuItem
                  key={option.value}
                  onClick={() => handleBulkStatus(option.value, option.label)}
                >
                  {option.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {bulkActions.map((action) => (
          <Button
            key={action.id}
            variant={action.variant ?? "outline"}
            size="sm"
            disabled={bulkMutation.isPending}
            onClick={() => {
              const ids = selectedRows.map((row) => row.id)
              if (action.confirm) {
                setBulkConfirm({
                  title: action.confirm.title,
                  description: action.confirm.description(ids.length),
                  destructive: action.variant === "destructive",
                  onConfirm: () => action.action(ids, selectedRows),
                })
                return
              }
              void runBulkAction(() => action.action(ids, selectedRows))
            }}
          >
            {action.label}
          </Button>
        ))}
        <Button
          variant="destructive"
          size="sm"
          onClick={handleBulkDelete}
          disabled={bulkMutation.isPending}
        >
          <Trash2 data-icon="inline-start" />
          Delete
        </Button>
      </BulkBar>

      <div className="overflow-hidden rounded-lg border bg-card shadow-none">
        {loading ? (
          <EntityTableSkeleton columnCount={columns.length} rows={5} selectable />
        ) : fetchError ? (
          <div className="flex h-32 flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-foreground">Couldn&apos;t load records</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Check your connection and try again.
            </p>
          </div>
        ) : !data?.items.length ? (
          <div className="flex h-32 flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-foreground">{emptyMessage}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Try adjusting your search or add a new record.
            </p>
          </div>
        ) : (
          <DataTable
            columns={tableColumns}
            data={data.items}
            getRowId={(row) => String(row.id)}
            onRowClick={(row) => setViewing(row)}
            rowClassName={(row) =>
              cn("hover:bg-muted/50", selectedIds.has(row.id) && "bg-muted/50")
            }
          />
        )}
      </div>

      {data && (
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
      )}

      {renderForm({
        open: formOpen,
        onOpenChange: (open) => {
          setFormOpen(open)
          if (!open) setEditing(null)
        },
        initial: editing,
        onSubmit: handleSubmit,
        saving,
      })}

      <Sheet open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        <SheetContent floating>
          {viewing && (
            <>
              <SheetHeader className={SHEET_HEADER}>
                <SheetTitle className="pr-8 text-lg font-semibold text-balance">
                  {getRecordTitle?.(viewing) ?? `Record #${viewing.id}`}
                </SheetTitle>
                {"created_at" in viewing ? (
                  <SheetDescription>
                    Submitted{" "}
                    {formatDateTime(
                      (viewing as T & { created_at?: string }).created_at,
                    )}
                  </SheetDescription>
                ) : (
                  <SheetDescription className="sr-only">Record details</SheetDescription>
                )}
              </SheetHeader>
              <div className={SHEET_BODY}>
                {statusBulkOptions?.length &&
                "status" in viewing &&
                viewing.status != null ? (
                  <section className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3">
                    <span className="text-xs font-medium text-muted-foreground">Status</span>
                    <div className="flex flex-wrap gap-1.5">
                      {statusBulkOptions.map((option) => (
                        <Button
                          key={option.value}
                          type="button"
                          size="sm"
                          variant={
                            (viewing as T & { status?: string }).status === option.value
                              ? "default"
                              : "outline"
                          }
                          disabled={saving}
                          onClick={() => void handleQuickStatusChange(option.value)}
                        >
                          {option.label}
                        </Button>
                      ))}
                    </div>
                  </section>
                ) : null}
                <dl className="divide-y">
                  {detailRows.map((field) => (
                    <div
                      key={field.key}
                      className="grid grid-cols-[minmax(0,8rem)_1fr] gap-3 py-2.5 first:pt-0 last:pb-0"
                    >
                      <dt className="text-muted-foreground">{field.label}</dt>
                      <dd className="min-w-0 break-words font-medium">
                        {field.render(viewing)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <SheetFooter className={SHEET_FOOTER}>
                <Button
                  type="button"
                  variant="ghost"
                  className="mr-auto text-destructive hover:text-destructive"
                  onClick={() => {
                    setDeleteTarget(viewing)
                    setViewing(null)
                  }}
                >
                  <Trash2 data-icon="inline-start" />
                  Delete
                </Button>
                {detailActions?.(viewing)}
                <Button type="button" variant="outline" onClick={() => setViewing(null)}>
                  Close
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setEditing(viewing)
                    setFormOpen(true)
                    setViewing(null)
                  }}
                >
                  Edit
                </Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={deleteTarget !== null} onOpenChange={() => setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete record?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone.{" "}
              {deleteTarget
                ? `${getRecordTitle?.(deleteTarget) ?? `Record #${deleteTarget.id}`} will be permanently removed.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void handleDelete()
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <Loader2 className="size-4 animate-spin" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={bulkConfirm !== null} onOpenChange={() => !bulkMutation.isPending && setBulkConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{bulkConfirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{bulkConfirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                if (bulkConfirm) void runBulkAction(bulkConfirm.onConfirm)
              }}
              disabled={bulkMutation.isPending}
              className={
                bulkConfirm?.destructive
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
            >
              {bulkMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export function SimpleFormSheet({
  open,
  onOpenChange,
  title,
  fields,
  initial,
  onSubmit,
  saving,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  fields: Array<{
    name: string
    label: string
    type?: string
    required?: boolean
    options?: Array<{ value: string; label: string }>
    multi?: boolean
  }>
  initial?: Record<string, unknown> | null
  onSubmit: (values: Record<string, unknown>) => Promise<void>
  saving: boolean
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const recordId = initial?.id

  // Filled when the sheet opens or shows another record, and at no other time: callers build
  // `initial` on every render, so following it would wipe what is being typed.
  useEffect(() => {
    if (open) {
      const next: Record<string, string> = {}
      for (const f of fields) {
        const v = initial?.[f.name]
        next[f.name] = v != null ? String(v) : ""
      }
      setValues(next)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, recordId])

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent floating>
        <SheetHeader className={SHEET_HEADER}>
          <SheetTitle className="pr-8 text-lg font-semibold">{title}</SheetTitle>
          <SheetDescription className="sr-only">{title}</SheetDescription>
        </SheetHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            void onSubmit(values)
          }}
        >
          <div className={SHEET_BODY}>
          {fields.map((field) => (
            <div key={field.name} className="flex flex-col gap-1.5">
              <Label htmlFor={field.name}>{field.label}</Label>
              {field.options && field.multi ? (
                <div id={field.name} role="group" aria-label={field.label} className="flex flex-wrap gap-x-4 gap-y-2">
                  {field.options.map((o) => {
                    const picked = splitCsv(values[field.name])
                    return (
                      <label key={o.value} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={picked.includes(o.value)}
                          onCheckedChange={(checked) =>
                            setValues((v) => {
                              const rest = splitCsv(v[field.name]).filter((value) => value !== o.value)
                              return { ...v, [field.name]: (checked === true ? [...rest, o.value] : rest).join(", ") }
                            })
                          }
                        />
                        {o.label}
                      </label>
                    )
                  })}
                </div>
              ) : field.options ? (
                <Select
                  name={field.name}
                  required={field.required}
                  value={values[field.name] ?? ""}
                  onValueChange={(value) =>
                    setValues((v) => ({ ...v, [field.name]: value }))
                  }
                >
                  <SelectTrigger id={field.name} className="w-full">
                    <SelectValue placeholder="Select…" />
                  </SelectTrigger>
                  <SelectContent>
                    {field.options.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : field.type === "multiline" ? (
                <Textarea
                  id={field.name}
                  value={values[field.name] ?? ""}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, [field.name]: e.target.value }))
                  }
                  required={field.required}
                  rows={4}
                />
              ) : (
                <Input
                  id={field.name}
                  type={field.type ?? "text"}
                  value={values[field.name] ?? ""}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, [field.name]: e.target.value }))
                  }
                  required={field.required}
                />
              )}
            </div>
          ))}
          </div>
          <SheetFooter className={SHEET_FOOTER}>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} loading={saving}>
              Save
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
