"use client"

import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import {
  ArrowUpRight,
  Boxes,
  Gift,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
} from "lucide-react"
import { toast } from "sonner"
import { Cell, Pie, PieChart } from "recharts"

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@workspace/ui/components/chart"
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
import { Card, CardContent } from "@workspace/ui/components/card"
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
import { Money } from "@workspace/ui/components/private-amounts"
import { SectionHeading } from "@/components/ui/section-heading"
import { BulkBar, FilterSelect, TableToolbar } from "@/components/ui/table-toolbar"
import { formatLabel, matchesSearch } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"
import { exportTableRows, type ExportColumn, type ExportFormat } from "@/lib/table-export"
import { useRowSelection } from "@/lib/use-row-selection"
import { StatCard } from "@/components/ui/stat-card"
import {
  CATEGORY_COLOR,
  CATEGORY_LABEL,
  RATES_AS_OF,
  STATUS_LABEL,
  USD_KES,
  EUR_USD,
  formatKes,
  formatUsd,
  monthlyUsd,
  toUsd,
  totals,
} from "@workspace/ops-contracts/integration-costs"
import type { IntegrationDto } from "@workspace/ops-contracts"

import { deleteIntegration, saveIntegration, seedIntegrations } from "./actions"
import {
  IntegrationFormDialog,
  type IntegrationFormValues,
} from "./integration-form-dialog"

/** An action that throws takes the whole page down, and a dropped connection is enough to do it. */
const unreachable = () => ({ ok: false as const, error: "We couldn't reach the server. Check the list, then try again." })

const STATUS_BADGE: Record<string, "secondary" | "outline" | "destructive"> = {
  active: "secondary",
  trial: "outline",
  review: "outline",
  canceled: "destructive",
}

function costCell(i: IntegrationDto) {
  if (i.billing_cycle === "free") {
    return { value: "$0", hint: "free" }
  }
  if (i.billing_cycle === "usage") {
    return { value: "Usage", hint: "no fixed fee" }
  }
  const native =
    i.currency !== "USD" ? ` · ${i.cost.toLocaleString()} ${i.currency}` : ""
  const cycle =
    i.billing_cycle === "annual"
      ? `/mo of ${formatUsd(toUsd(i.cost, i.currency), true)}/yr`
      : "/ mo"
  return { value: formatUsd(monthlyUsd(i), true), hint: `${cycle}${native}` }
}

const exportColumns: ExportColumn<IntegrationDto>[] = [
  { key: "name", header: "Service", value: (i) => i.name },
  { key: "category", header: "Category", value: (i) => formatLabel(i.category) },
  { key: "purpose", header: "Purpose", value: (i) => i.purpose },
  { key: "plan", header: "Plan", value: (i) => i.plan },
  { key: "cost", header: "Cost", value: (i) => `${i.cost} ${i.currency}` },
  { key: "cycle", header: "Billing", value: (i) => formatLabel(i.billing_cycle) },
  { key: "monthlyUsd", header: "Monthly USD", value: (i) => formatUsd(monthlyUsd(i), true) },
  { key: "status", header: "Status", value: (i) => formatLabel(i.status) },
  { key: "owner", header: "Owner", value: (i) => i.owner },
]

const optionsFrom = (values: string[]) =>
  [...new Set(values)].sort().map((value) => ({ value, label: formatLabel(value) }))

export function IntegrationsView({ integrations }: { integrations: IntegrationDto[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<IntegrationDto | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<IntegrationDto | null>(null)
  const [sorting, setSorting] = useState<SortingState>([{ id: "cost", desc: true }])

  const summary = useMemo(() => totals(integrations), [integrations])
  const client = useOpsClient()
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState("")
  const [status, setStatus] = useState("")
  const rows = useMemo(
    () =>
      integrations.filter(
        (i) =>
          (!category || i.category === category) &&
          (!status || i.status === status) &&
          matchesSearch(search, i.name, i.purpose, i.owner, i.plan),
      ),
    [integrations, category, status, search],
  )
  const selection = useRowSelection(rows, [category, status, search])
  const exportRows = (format: ExportFormat, list: IntegrationDto[], scope: "selected" | null) =>
    void exportTableRows({
      format,
      title: "Integrations",
      scope,
      columns: exportColumns,
      rows: list,
      entity: "admin",
      client,
    })

  const pieData = useMemo(
    () =>
      summary.byCategory
        .filter((c) => c.monthly > 0)
        .sort((a, b) => b.monthly - a.monthly)
        .map((c) => ({ name: c.label, value: c.monthly, color: c.color })),
    [summary],
  )
  const chartConfig = useMemo(
    () =>
      Object.fromEntries(
        pieData.map((slice) => [slice.name, { label: slice.name, color: slice.color }]),
      ) satisfies ChartConfig,
    [pieData],
  )

  function handleSubmit(values: IntegrationFormValues) {
    startTransition(async () => {
      const result = await saveIntegration({
        id: values.id,
        name: values.name,
        category: values.category,
        purpose: values.purpose,
        url: values.url,
        plan: values.plan,
        cost: values.cost,
        currency: values.currency,
        billing_cycle: values.billing_cycle,
        status: values.status,
        owner: values.owner,
        notes: values.notes,
      }).catch(unreachable)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success(values.id ? "Integration updated" : "Integration added")
      setFormOpen(false)
      setEditing(null)
      router.refresh()
    })
  }

  function handleDelete() {
    if (!deleteTarget) return
    startTransition(async () => {
      const result = await deleteIntegration(deleteTarget.id).catch(unreachable)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success("Integration removed")
      setDeleteTarget(null)
      router.refresh()
    })
  }

  function handleSeed() {
    startTransition(async () => {
      const result = await seedIntegrations().catch(unreachable)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success("Starter list loaded")
      router.refresh()
    })
  }

  const columns: ColumnDef<IntegrationDto, any>[] = [
    {
      id: "name",
      accessorFn: (row) => row.name,
      header: ({ column }) => (
        <DataTableSortHeader
          label="Service"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      meta: { headerClassName: "w-[34%]" },
      cell: ({ row }) => {
        const i = row.original
        return (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5 font-medium">
              <span className={i.status === "canceled" ? "line-through opacity-70" : ""}>
                {i.name}
              </span>
              {i.url ? (
                <a
                  href={i.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-muted-foreground hover:text-primary"
                  aria-label={`Open ${i.name}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <ArrowUpRight className="size-3.5" />
                </a>
              ) : null}
            </div>
            {i.purpose ? (
              <span className="text-xs text-muted-foreground">{i.purpose}</span>
            ) : null}
          </div>
        )
      },
    },
    {
      id: "category",
      accessorFn: (row) => CATEGORY_LABEL[row.category] ?? row.category,
      header: ({ column }) => (
        <DataTableSortHeader
          label="Category"
          sorted={column.getIsSorted()}
          onToggle={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      meta: { headerClassName: "w-[16%]" },
      cell: ({ row }) => (
        <span className="flex items-center gap-2 text-sm">
          <span
            className="size-2 shrink-0 rounded-sm"
            style={{ backgroundColor: CATEGORY_COLOR[row.original.category] ?? "#888" }}
          />
          {CATEGORY_LABEL[row.original.category] ?? row.original.category}
        </span>
      ),
    },
    {
      id: "plan",
      accessorFn: (row) => row.plan,
      header: "Plan",
      meta: { headerClassName: "w-[22%]" },
      cell: ({ row }) => (
        <div className="flex flex-col gap-1">
          <span className="text-sm">{row.original.plan || "—"}</span>
          <span>
            <Badge variant={STATUS_BADGE[row.original.status] ?? "outline"}>
              {STATUS_LABEL[row.original.status] ?? row.original.status}
            </Badge>
          </span>
        </div>
      ),
    },
    {
      id: "cost",
      accessorFn: (row) => monthlyUsd(row),
      header: ({ column }) => (
        <div className="text-right">
          <DataTableSortHeader
            label="Monthly"
            sorted={column.getIsSorted()}
            onToggle={() => column.toggleSorting(column.getIsSorted() === "asc")}
          />
        </div>
      ),
      meta: { headerClassName: "w-[16%] text-right", cellClassName: "text-right" },
      cell: ({ row }) => {
        const { value, hint } = costCell(row.original)
        return (
          <div className="flex flex-col items-end">
            <span className="font-medium tabular-nums">{value}</span>
            <span className="text-xs text-muted-foreground">{hint}</span>
          </div>
        )
      },
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      meta: { headerClassName: "w-[12%] text-right", cellClassName: "text-right" },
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
                  setFormOpen(true)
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
                aria-label={`Remove ${row.original.name}`}
                className="text-destructive hover:text-destructive"
                onClick={() => setDeleteTarget(row.original)}
              >
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Remove</TooltipContent>
          </Tooltip>
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-1 flex-col gap-8">
      <div className="space-y-2">
        <h2 className="text-xl font-semibold tracking-tight">Integrations</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Every third-party tool and subscription the platform runs on, and what it
          costs per month. Figures started from public list prices — keep each row
          current as plans change.
        </p>
      </div>

      {integrations.length === 0 ? (
        <Card className="shadow-none">
          <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
            <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10">
              <Boxes className="size-5 text-primary" aria-hidden />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">No integrations tracked yet</p>
              <p className="text-sm text-muted-foreground">
                Load the starter list of 18 known tools, then edit or remove any of them.
              </p>
            </div>
            <div className="flex gap-2">
              <Button onClick={handleSeed} disabled={pending}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : "Load starter list"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setEditing(null)
                  setFormOpen(true)
                }}
              >
                <Plus data-icon="inline-start" />
                Add manually
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card className="border-0 bg-primary text-primary-foreground shadow-none">
            <CardContent className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 p-4 md:p-5">
              <div className="space-y-0.5">
                <p className="text-[0.7rem] font-semibold uppercase tracking-wider text-primary-foreground/80">
                  Recurring monthly spend
                </p>
                <p className="flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tracking-tight tabular-nums">
                    <Money>{formatUsd(summary.monthlyUsd)}</Money>
                  </span>
                  <span className="text-sm text-primary-foreground/80 tabular-nums">
                    ≈ <Money>{formatKes(summary.monthlyKes)}</Money>
                  </span>
                </p>
              </div>
              <p className="text-[0.7rem] text-primary-foreground/70">
                <Money>{formatUsd(summary.annualUsd)}</Money> / year · {RATES_AS_OF} · 1&nbsp;USD&nbsp;=&nbsp;{USD_KES}&nbsp;KES
                · 1&nbsp;EUR&nbsp;=&nbsp;{EUR_USD}&nbsp;USD
              </p>
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <StatCard
              icon={Boxes}
              label="Active services"
              value={summary.activeCount}
              hint={`${integrations.length} tracked`}
            />
            <StatCard icon={Gift} label="On a $0 plan" value={summary.freeCount} />
            <StatCard
              icon={TrendingUp}
              label="Annualized"
              value={formatUsd(summary.annualUsd)}
            />
          </div>

          <div className="space-y-3">
            <SectionHeading
              title="Spend by category"
              description="Share of the fixed monthly total"
            />
            <Card className="shadow-none">
              <CardContent className="flex flex-col items-center gap-6 p-6 sm:flex-row">
                {pieData.length > 0 ? (
                  <ChartContainer
                    config={chartConfig}
                    className="aspect-square h-48 shrink-0"
                  >
                    <PieChart>
                      <ChartTooltip
                        content={
                          <ChartTooltipContent
                            nameKey="name"
                            hideLabel
                            formatter={(value) => <Money>{formatUsd(Number(value), true)}</Money>}
                          />
                        }
                      />
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={44}
                        strokeWidth={2}
                      >
                        {pieData.map((slice) => (
                          <Cell key={slice.name} fill={slice.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ChartContainer>
                ) : (
                  <p className="py-8 text-sm text-muted-foreground">
                    No paid subscriptions yet.
                  </p>
                )}

                <ul className="grid flex-1 gap-2 text-sm">
                  {pieData.map((slice) => (
                    <li key={slice.name} className="flex items-center gap-2.5">
                      <span
                        className="size-2.5 shrink-0 rounded-sm"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="flex-1 truncate">{slice.name}</span>
                      <span className="tabular-nums"><Money>{formatUsd(slice.value, true)}</Money></span>
                      <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">
                        {Math.round((slice.value / summary.monthlyUsd) * 100)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>

          <div className="space-y-4">
            <SectionHeading
              title="All services"
              description="Click a row's pencil to edit"
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setEditing(null)
                    setFormOpen(true)
                  }}
                >
                  <Plus data-icon="inline-start" />
                  Add integration
                </Button>
              }
            />
            <TableToolbar
              search={{ value: search, onChange: setSearch, placeholder: "Search service, purpose, owner…" }}
              filters={
                <>
                  <FilterSelect
                    value={category}
                    onChange={setCategory}
                    options={optionsFrom(integrations.map((i) => i.category))}
                    allLabel="All categories"
                  />
                  <FilterSelect
                    value={status}
                    onChange={setStatus}
                    options={optionsFrom(integrations.map((i) => i.status))}
                    allLabel="All statuses"
                  />
                </>
              }
              onExport={(format) => exportRows(format, rows, null)}
              exportDisabled={!rows.length}
            />
            <BulkBar
              count={selection.count}
              onExport={(format) => exportRows(format, selection.selectedRows, "selected")}
              onClear={selection.clear}
            />
            <Card className="shadow-none">
              <CardContent className="p-0">
                <DataTable
                  pageSize={25}
                  columns={[selection.selectColumn, ...columns]}
                  data={rows}
                  manualSorting={false}
                  sorting={sorting}
                  onSortingChange={setSorting}
                  getRowId={(row) => String(row.id)}
                />
              </CardContent>
            </Card>

            {summary.usageNames.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  Not in the monthly total (usage-based):
                </span>{" "}
                {summary.usageNames.join(", ")}. These bill per transaction or per call.
              </p>
            ) : null}
          </div>
        </>
      )}

      <IntegrationFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditing(null)
        }}
        integration={editing}
        saving={pending}
        onSubmit={handleSubmit}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Trash2 className="size-4" />
              Remove {deleteTarget?.name}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This deletes the row from the integrations list. It won&apos;t affect the
              service itself or any billing.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleDelete()
              }}
              disabled={pending}
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
