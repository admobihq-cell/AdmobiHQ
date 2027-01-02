import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, InfoRow, LoadError, Notice, Row, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { orgTarget } from "@workspace/ops-api-client"
import { formatDate, formatDateTime, formatKes, formatRelativeTime, orgConfirmName } from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState, type ReactNode } from "react"
import { View } from "react-native"

import { AccountControls, StaffHistory, StaffNotes } from "@/components/access/account-controls"
import { MoveOwnershipSheet } from "@/components/access/move-ownership-sheet"
import { InvitationRow, RemovedMemberRow } from "@/components/access/org-people"
import { CompanyTile, ListRow } from "@/components/app/list-row"
import { SkeletonDetailRecord } from "@/components/app/skeleton"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useCan, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`

/** One advertiser account: its people, its campaigns and what's happened on it. */
export default function AdvertiserOrgDetailScreen() {
  usePageHeader("Advertiser")
  const params = useLocalSearchParams<{ id: string; move?: string }>()
  const id = Number(params.id)
  // A person's page links here when they are the only owner.
  const [moving, setMoving] = useState(params.move === "owner")
  const [notice, setNotice] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const canOpenCampaigns = useCan()(["campaigns"])
  const query = useQuery({ queryKey: ["advertiser-orgs", "detail", id], queryFn: () => client.advertiserOrgs.get(id), enabled: id > 0, gcTime: 0 })
  const org = query.data

  if (query.error && !org) {
    return (
      <Screen>
        <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
      </Screen>
    )
  }
  if (!org) return <SkeletonDetailRecord actions={0} sections={[2, 3, 3]} />

  const name = orgConfirmName(org)
  // The API sends these to admins only, so having them is the permission.
  const { history, roles, removedMembers } = org
  const target = orgTarget(client, id, name)
  const refresh = () => Promise.all(["advertiser-orgs", "campaigns"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <CompanyTile name={org.name || "?"} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={typeScale.section} accessibilityRole="header">
            {name}
          </Text>
          <Text style={{ ...typeScale.meta, color: ui.muted }}>
            {plural(org.memberCount, "member")} · {plural(org.campaignCount, "campaign")} · since {formatDate(org.createdAt)}
          </Text>
        </View>
      </View>

      {notice ? (
        <View accessibilityLiveRegion="polite">
          <Notice tone="good" icon="check" title={notice} />
        </View>
      ) : null}
      {history ? <AccountControls target={target} page={history} refresh={refresh} /> : null}

      {org.account ? (
        <Card flush>
          <CardHeader title="Account" />
          <Divided>
            <InfoRow label="Wallet balance" tone="money" value={formatKes(org.account.walletBalanceKes)} />
            <InfoRow label="Billing email" tone={org.account.billingEmail || org.account.deletedAt ? undefined : "review"} value={org.account.billingEmail ?? "None on file"} />
            <InfoRow label="KRA PIN" tone={org.account.hasTaxPin || org.account.deletedAt ? undefined : "review"} value={org.account.hasTaxPin ? "On file" : "None on file"} />
            <InfoRow label="Live campaigns" value={String(org.account.liveCampaignCount)} />
            <InfoRow label="Last activity" value={org.account.lastActivityAt ? formatRelativeTime(org.account.lastActivityAt) : "None yet"} />
          </Divided>
        </Card>
      ) : null}

      <Section title="Campaigns" empty="No campaigns yet.">
        {org.campaigns.map((campaign) => (
          <Row
            key={campaign.id}
            icon="monitor"
            title={campaign.name}
            detail={[sentence(campaign.status), campaign.createdByName ? `by ${campaign.createdByName}` : campaign.contactEmail].filter(Boolean).join(" · ")}
            onPress={canOpenCampaigns ? () => router.push(`/(ops)/campaigns/${campaign.id}`) : undefined}
          />
        ))}
      </Section>
      <Section title="People" empty="No active members.">
        {org.members.map((member) => (
          <ListRow
            key={member.id}
            title={member.name ?? member.email ?? "Unnamed member"}
            subtitle={member.name ? (member.email ?? undefined) : undefined}
            initials={member.name ?? member.email ?? "?"}
            statusLabel={member.isOwner ? "Owner" : (member.roleName ?? "Member")}
            onPress={history ? () => router.push(`/(ops)/users/customers/${member.clerkUserId}` as never) : undefined}
          />
        ))}
        {org.invitations.map((invite) => (
          <InvitationRow key={`invite-${invite.id}`} orgId={id} invitation={invite} canResend={!!history} refresh={refresh} />
        ))}
      </Section>
      {history ? <Button kind="secondary" size="medium" label="Move ownership" onPress={() => setMoving(true)} /> : null}
      {removedMembers?.length && roles ? (
        <Section title="Removed members" empty="">
          {removedMembers.map((member) => (
            <RemovedMemberRow
              key={member.id}
              orgId={id}
              member={member}
              roles={roles}
              onRestored={(who) => {
                setNotice(`${who} is back in the organization.`)
                return refresh()
              }}
            />
          ))}
        </Section>
      ) : null}
      {history ? <StaffNotes target={target} page={history} refresh={refresh} /> : null}
      {history ? <StaffHistory title="Staff history" page={history} /> : null}
      <Section title="Activity" empty="Nothing yet.">
        {org.activity.map((item) => (
          <Row key={item.id} icon="clock" title={item.label} detail={[`${item.actorLabel} · ${formatDateTime(item.createdAt)}`, item.detail].filter(Boolean).join("\n")} />
        ))}
      </Section>
      {moving && history ? (
        <MoveOwnershipSheet
          org={org}
          onClose={() => setMoving(false)}
          onDone={(who) => {
            setMoving(false)
            setNotice(`${who} now owns this organization.`)
            void refresh()
          }}
        />
      ) : null}
    </Screen>
  )
}

function Section({ title, empty, children }: { title: string; empty: string; children: ReactNode[] | [ReactNode[], ReactNode[]] }) {
  const ui = useUi()
  const none = children.flat().length === 0
  return (
    <Card flush>
      <CardHeader title={title} />
      {none ? <Text style={{ ...typeScale.meta, color: ui.muted, paddingHorizontal: 14, paddingBottom: 14 }}>{empty}</Text> : <Divided inset={62}>{children}</Divided>}
    </Card>
  )
}
