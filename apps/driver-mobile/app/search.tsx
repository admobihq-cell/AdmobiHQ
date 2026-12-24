import { useRouter, type Href } from "expo-router"
import { useState } from "react"
import { Card, CardHeader, Divided, EmptyState, LoadError, Row, Screen, StackHeader, type IconName } from "@workspace/mobile-ui"
import { shouldSearch } from "@workspace/ops-contracts"

import { SkeletonListRows } from "@/components/app/skeleton"
import { SearchField } from "@/components/ui/search-field"
import { useSearch } from "@/lib/search-client"
import { useDebounced } from "@/lib/use-debounced"

const ICONS: Record<string, IconName> = {
  payouts: "credit-card",
  support: "message-circle",
  sos: "alert-triangle",
  documents: "file-text",
  notifications: "bell",
}

const PLACES: { title: string; icon: IconName; href: Href }[] = [
  { title: "Earnings", icon: "credit-card", href: "/earnings" },
  { title: "Payout details", icon: "smartphone", href: "/settings/payout" },
  { title: "Reports", icon: "file-text", href: "/reports" },
  { title: "Routes", icon: "map", href: "/routes" },
  { title: "Verification and documents", icon: "shield", href: "/settings/account" },
  { title: "Help", icon: "help-circle", href: "/settings/support" },
]

export default function SearchScreen() {
  const router = useRouter()
  const [text, setText] = useState("")
  const q = useDebounced(text.trim(), 250)
  const query = useSearch(q)
  const searching = shouldSearch(q)

  return (
    <Screen header={<StackHeader title="Search" onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} />}>
      <SearchField value={text} onChange={setText} placeholder="Payout, request or #number" label="Search everything" autoFocus />
      {!searching ? (
        <Card flush>
          <CardHeader title="Go to" />
          <Divided inset={66}>
            {PLACES.map((p) => (
              <Row key={p.title} icon={p.icon} title={p.title} onPress={() => router.push(p.href)} />
            ))}
          </Divided>
        </Card>
      ) : query.isError ? (
        <LoadError message="Search didn't load. Check your connection and try again." onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <Card flush>
          <SkeletonListRows count={4} />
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
