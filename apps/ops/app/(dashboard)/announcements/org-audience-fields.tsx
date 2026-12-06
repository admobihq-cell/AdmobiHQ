"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { ChevronsUpDown, X } from "lucide-react"

import type { OrgBroadcastPreview, OutreachMemberScope } from "@workspace/ops-contracts"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover"
import { cn } from "@workspace/ui/lib/utils"

import { useDebouncedValue } from "@/lib/use-debounced-value"
import { useOpsClient } from "@/lib/ops-client"

export type PickedOrg = { id: number; name: string }

const SCOPES: { value: OutreachMemberScope; label: string; hint: string }[] = [
  { value: "owners_admins", label: "Owners & admins", hint: "The people who decide to spend" },
  { value: "everyone", label: "Everyone", hint: "Every active member" },
]

/** Search-as-you-type multi-select for organizations, with the picks shown as removable chips. */
function OrgPicker({ value, onChange }: { value: PickedOrg[]; onChange: (next: PickedOrg[]) => void }) {
  const client = useOpsClient()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const q = useDebouncedValue(search.trim())

  const results = useQuery({
    queryKey: ["ops-outreach-orgs", q],
    queryFn: () => client.notifications.searchOrgs({ q: q || undefined }),
    enabled: open,
  })
  const picked = new Set(value.map((o) => o.id))
  const toggle = (org: PickedOrg) =>
    onChange(picked.has(org.id) ? value.filter((o) => o.id !== org.id) : [...value, org])

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="outreach-org-search">Organizations</Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id="outreach-org-search"
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full justify-between font-normal"
          >
            <span className={cn("truncate", value.length === 0 && "text-muted-foreground")}>
              {value.length === 0
                ? "Search organizations…"
                : `${value.length} ${value.length === 1 ? "organization" : "organizations"} selected`}
            </span>
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-2">
          <Input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type a name"
            aria-label="Search organizations"
          />
          <ul className="mt-2 max-h-56 overflow-y-auto" aria-label="Organizations">
            {results.isPending ? (
              <li className="px-2 py-3 text-sm text-muted-foreground">Loading…</li>
            ) : results.isError ? (
              <li className="px-2 py-3 text-sm text-destructive">Couldn&apos;t load organizations.</li>
            ) : results.data.items.length === 0 ? (
              <li className="px-2 py-3 text-sm text-muted-foreground">No organization matches.</li>
            ) : (
              results.data.items.map((org) => (
                <li key={org.id}>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                    <Checkbox checked={picked.has(org.id)} onCheckedChange={() => toggle(org)} />
                    <span className="truncate">{org.name}</span>
                  </label>
                </li>
              ))
            )}
          </ul>
        </PopoverContent>
      </Popover>

      {value.length > 0 ? (
        <ul className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto" aria-label="Selected organizations">
          {value.map((org) => (
            <li key={org.id}>
              <Badge variant="secondary" className="gap-1 pr-1">
                <span className="max-w-40 truncate">{org.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${org.name}`}
                  onClick={() => toggle(org)}
                  className="rounded-full p-0.5 hover:bg-foreground/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/** Who gets it, as two native radios drawn like the app/channel check-cards. */
function ScopePicker({
  value,
  onChange,
}: {
  value: OutreachMemberScope
  onChange: (next: OutreachMemberScope) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">Who in each organization</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {SCOPES.map((scope) => (
          <label
            key={scope.value}
            className="flex cursor-pointer flex-col rounded-lg border px-3 py-2.5 transition-colors hover:bg-muted/50 has-checked:border-primary/60 has-checked:bg-primary/5 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name="outreach-scope"
              value={scope.value}
              checked={value === scope.value}
              onChange={() => onChange(scope.value)}
              className="sr-only"
            />
            <span className="text-sm font-medium">{scope.label}</span>
            <span className="text-xs text-muted-foreground">{scope.hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function OrgAudienceFields({
  orgs,
  onOrgsChange,
  scope,
  onScopeChange,
  preview,
}: {
  orgs: PickedOrg[]
  onOrgsChange: (next: PickedOrg[]) => void
  scope: OutreachMemberScope
  onScopeChange: (next: OutreachMemberScope) => void
  preview: { data?: OrgBroadcastPreview; isPending: boolean; isError: boolean }
}) {
  const empty = orgs.length - (preview.data?.organizations ?? orgs.length)
  return (
    <div className="flex flex-col gap-5">
      <OrgPicker value={orgs} onChange={onOrgsChange} />
      <ScopePicker value={scope} onChange={onScopeChange} />
      {orgs.length > 0 ? (
        <p className="text-sm" aria-live="polite">
          {preview.isError ? (
            <span className="text-destructive">Couldn&apos;t count who this reaches.</span>
          ) : preview.data ? (
            <>
              <span className="font-medium tabular-nums">
                {preview.data.people} {preview.data.people === 1 ? "person" : "people"}
              </span>{" "}
              <span className="text-muted-foreground">
                in {preview.data.organizations} {preview.data.organizations === 1 ? "organization" : "organizations"}
                {empty > 0
                  ? `. ${empty} selected ${empty === 1 ? "has" : "have"} nobody to message${scope === "owners_admins" ? "; try Everyone" : ""}.`
                  : "."}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">Counting…</span>
          )}
        </p>
      ) : null}
    </div>
  )
}
