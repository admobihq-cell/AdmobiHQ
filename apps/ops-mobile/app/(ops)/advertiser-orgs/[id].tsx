import { useQuery } from "@tanstack/react-query"
import { Card, CardHeader, Divided, LoadError, Row, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatDate, formatDateTime } from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import type { ReactNode } from "react"
import { View } from "react-native"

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
  const id = Number(useLocalSearchParams<{ id: string }>().id)
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const canOpenCampaigns = useCan()(["campaigns"])
  const query = useQuery({ queryKey: ["advertiser-orgs", "detail", id], queryFn: () => client.advertiserOrgs.get(id), enabled: id > 0 })
  const org = query.data

  if (query.error && !org) {
    return (
      <Screen>
        <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
      </Screen>
    )
  }
  if (!org) return <SkeletonDetailRecord actions={0} sections={[2, 3, 3]} />

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <CompanyTile name={org.name || "?"} size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={typeScale.section} accessibilityRole="header">
            {org.name || "Unnamed advertiser"}
          </Text>
          <Text style={{ ...typeScale.meta, color: ui.muted }}>
            {plural(org.memberCount, "member")} · {plural(org.campaignCount, "campaign")} · since {formatDate(org.createdAt)}
          </Text>
        </View>
      </View>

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
            statusLabel={member.roleName ?? "Member"}
          />
        ))}
        {org.invitations.map((invite) => (
          <ListRow key={`invite-${invite.id}`} title={invite.email} subtitle={`Invited, until ${formatDate(invite.expiresAt)}`} initials={invite.email} statusLabel={invite.roleName ?? "Member"} />
        ))}
      </Section>
      <Section title="Activity" empty="Nothing yet.">
        {org.activity.map((item) => (
          <Row key={item.id} icon="clock" title={item.label} detail={[`${item.actorLabel} · ${formatDateTime(item.createdAt)}`, item.detail].filter(Boolean).join("\n")} />
        ))}
      </Section>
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
