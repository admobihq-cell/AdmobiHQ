import { useQuery } from "@tanstack/react-query"
import { Button, Card, Chip, Divided, EmptyState, LoadError, Sheet, SkeletonRows, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { MAX_OUTREACH_ORGS, type OrgBroadcastPreview, type OutreachMemberScope } from "@workspace/ops-contracts"
import { useState } from "react"
import { View } from "react-native"

import { CheckRow } from "@/components/announcements/check-row"
import { Label } from "@/components/ui"
import { SearchBox } from "@/components/ui/search-box"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { useSearch } from "@/lib/use-search"

export type PickedOrg = { id: number; name: string }

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** Which advertisers get it, who in each, and how many people that is. */
export function OrgAudience({
  orgs,
  onOrgsChange,
  scope,
  onScopeChange,
  reach,
  disabled,
}: {
  orgs: PickedOrg[]
  onOrgsChange: (next: PickedOrg[]) => void
  scope: OutreachMemberScope
  onScopeChange: (next: OutreachMemberScope) => void
  reach: { data?: OrgBroadcastPreview; isError: boolean; refetch: () => void }
  disabled?: boolean
}) {
  const ui = useUi()
  const [choosing, setChoosing] = useState(false)
  const empty = orgs.length - (reach.data?.organizations ?? orgs.length)
  return (
    <>
      <View>
        <Label>Advertisers</Label>
        <View style={{ gap: 8 }}>
          {orgs.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {orgs.map((org) => (
                <Chip key={org.id} label={`${org.name}  ×`} disabled={disabled} onPress={() => onOrgsChange(orgs.filter((o) => o.id !== org.id))} />
              ))}
            </View>
          ) : null}
          <Button kind="secondary" icon="plus" label={orgs.length ? "Add or remove advertisers" : "Choose advertisers"} disabled={disabled} onPress={() => setChoosing(true)} />
        </View>
      </View>
      <View>
        <Label>Who in each</Label>
        <Card flush>
          <Divided>
            <CheckRow radio label="Owners and admins" detail="The people who decide to spend" checked={scope === "owners_admins"} disabled={disabled} onPress={() => onScopeChange("owners_admins")} />
            <CheckRow radio label="Everyone" detail="Every active member" checked={scope === "everyone"} disabled={disabled} onPress={() => onScopeChange("everyone")} />
          </Divided>
        </Card>
      </View>
      {orgs.length ? (
        reach.isError ? (
          <LoadError message="We couldn't count who this reaches." onRetry={reach.refetch} />
        ) : (
          <Text style={{ ...typeScale.meta, color: ui.muted }} accessibilityLiveRegion="polite">
            {reach.data
              ? `Reaches ${plural(reach.data.people, "person", "people")} in ${plural(reach.data.organizations, "advertiser")}.${
                  empty > 0 ? ` ${empty} of those you chose ${empty === 1 ? "has" : "have"} nobody to message${scope === "owners_admins" ? ", so try Everyone" : ""}.` : ""
                }`
              : "Counting who this reaches…"}
          </Text>
        )
      ) : null}
      <OrgSheet visible={choosing} onClose={() => setChoosing(false)} value={orgs} onChange={onOrgsChange} />
    </>
  )
}

function OrgSheet({ visible, onClose, value, onChange }: { visible: boolean; onClose: () => void; value: PickedOrg[]; onChange: (next: PickedOrg[]) => void }) {
  const client = useOpsClient()
  const { text, setText, query: words } = useSearch()
  const results = useQuery({
    queryKey: ["outreach-orgs", words],
    queryFn: () => client.notifications.searchOrgs({ q: words || undefined }),
    enabled: visible,
  })
  const picked = new Set(value.map((org) => org.id))
  const full = value.length >= MAX_OUTREACH_ORGS
  return (
    <Sheet visible={visible} onClose={onClose} title="Choose advertisers" footer={<Button label={value.length ? `Done · ${value.length} chosen` : "Done"} onPress={onClose} />}>
      <SearchBox value={text} onChange={setText} placeholder="Advertiser name" />
      {results.isError ? (
        <LoadError message={formatOpsError(results.error, API_URL)} onRetry={() => void results.refetch()} />
      ) : !results.data ? (
        <Card flush>
          <SkeletonRows count={5} detail={false} />
        </Card>
      ) : results.data.items.length === 0 ? (
        <EmptyState icon="search" title="No advertiser matches" />
      ) : (
        <Card flush>
          <Divided>
            {results.data.items.map((org) => (
              <CheckRow
                key={org.id}
                label={org.name}
                checked={picked.has(org.id)}
                disabled={full && !picked.has(org.id)}
                onPress={() => onChange(picked.has(org.id) ? value.filter((o) => o.id !== org.id) : [...value, org])}
              />
            ))}
          </Divided>
        </Card>
      )}
    </Sheet>
  )
}
