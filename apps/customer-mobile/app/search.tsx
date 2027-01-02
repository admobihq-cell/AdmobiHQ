import { useRouter, type Href } from "expo-router"
import { useState } from "react"
import {
  Card,
  CardHeader,
  Divided,
  EmptyState,
  LoadError,
  Row,
  Screen,
  SkeletonRows,
  StackHeader,
  type IconName,
  useBlockedReason,
} from "@workspace/mobile-ui"
import { shouldSearch } from "@workspace/ops-contracts"

import { SearchField } from "@/components/ui/search-field"
import { goToTab } from "@/lib/navigation"
import { useSearch } from "@/lib/search-client"
import { formatCampaignError } from "@/lib/use-campaigns"
import { useDebounced } from "@/lib/use-debounced"
import { useOrgPermissions } from "@/lib/use-org"

const ICONS: Record<string, IconName> = {
  campaigns: "volume-2",
  documents: "file-text",
  invoices: "file-text",
  payments: "credit-card",
  support: "message-circle",
  media: "image",
}

export default function SearchScreen() {
  const router = useRouter()
  const { can } = useOrgPermissions()
  const blocked = useBlockedReason() !== null
  const [text, setText] = useState("")
  const q = useDebounced(text.trim(), 250)
  const query = useSearch(q)
  const searching = shouldSearch(q)
  const places: { title: string; icon: IconName; href: Href; show: boolean; /** Lives in the tab bar. */ tab?: boolean }[] = [
    { title: "New campaign", icon: "plus", href: "/campaigns/new", show: can("campaigns:write") && !blocked },
    { title: "Top up wallet", icon: "arrow-up", href: "/billing?topup=", show: can("billing:write") && !blocked, tab: true },
    { title: "Upload media", icon: "upload", href: "/media?add=1", show: can("media:write") && !blocked },
    { title: "Reports", icon: "bar-chart-2", href: "/reports", show: can("reports:read") },
    { title: "Media library", icon: "image", href: "/media", show: can("media:read") },
    { title: "Calendar", icon: "calendar", href: "/calendar", show: can("campaigns:read") },
    { title: "Transactions", icon: "list", href: "/wallet/transactions", show: can("billing:read") },
    { title: "Contact support", icon: "message-circle", href: "/settings/support/new", show: true },
    { title: "Help and support", icon: "help-circle", href: "/settings/support", show: true },
  ]

  return (
    <Screen header={<StackHeader title="Search" onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} />}>
      <SearchField value={text} onChange={setText} placeholder="Campaign, invoice, file or #number" label="Search everything" autoFocus />
      {!searching ? (
        <Card flush>
          <CardHeader title="Go to" />
          <Divided inset={66}>
            {places
              .filter((p) => p.show)
              .map((p) => (
                <Row key={p.title} icon={p.icon} title={p.title} onPress={() => (p.tab ? goToTab(router, p.href) : router.push(p.href))} />
              ))}
          </Divided>
        </Card>
      ) : query.isError ? (
        <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <Card flush>
          <SkeletonRows />
        </Card>
      ) : query.data.groups.length === 0 ? (
        <Card>
          <EmptyState icon="search" title="Nothing matches" detail="Check the spelling, or try part of the name." />
        </Card>
      ) : (
        query.data.groups.map((group) => (
          <Card key={group.key} flush>
            <CardHeader title={group.label} />
            <Divided inset={66}>
              {group.hits.map((hit) => (
                <Row
                  key={hit.id}
                  icon={ICONS[group.key] ?? "search"}
                  title={hit.title}
                  detail={[hit.subtitle, hit.badge].filter(Boolean).join(" · ")}
                  onPress={() => router.push(hit.href as Href)}
                />
              ))}
            </Divided>
          </Card>
        ))
      )}
    </Screen>
  )
}
