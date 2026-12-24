import { useQuery } from "@tanstack/react-query"
import { Card, CardHeader, Divided, EmptyState, LoadError, Row, Screen, SkeletonRows, type IconName } from "@workspace/mobile-ui"
import { opsAllows, opsScreenRule, shouldSearch, type SearchHit } from "@workspace/ops-contracts"

import { SearchBox } from "@/components/ui/search-box"
import { formatOpsError } from "@/lib/format-error"
import { useOpenHref } from "@/lib/open-href"
import { API_URL, useOpsAccess, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { SECTION_GROUPS } from "@/lib/sections"
import { useSearch } from "@/lib/use-search"

const ICONS: Record<string, IconName> = {
  sos: "alert-triangle",
  support: "life-buoy",
  campaigns: "monitor",
  documents: "file-text",
  invoices: "file-text",
  payments: "credit-card",
  payouts: "smartphone",
  orgs: "briefcase",
  applications: "clipboard",
  drivers: "user",
  fleet: "truck",
  leads: "volume-2",
  waitlist: "mail",
  mediaKit: "file",
}

/** The console opens these lists; the phone has a screen for each record, so go straight to it. */
const RECORD_ROUTES: Record<string, string> = { drivers: "/drivers", fleet: "/fleet", leads: "/leads", waitlist: "/waitlist", mediaKit: "/media-kit" }

function hrefFor(group: string, hit: SearchHit): string {
  const id = hit.id.split(":")[1]
  const route = RECORD_ROUTES[group]
  return route && id ? `${route}/${id}` : hit.href
}

/** Everything this person may see, by name, number or phone. The API leaves out what their role doesn't include. */
export default function SearchScreen() {
  usePageHeader("Search")
  const client = useOpsClient()
  const access = useOpsAccess()
  const open = useOpenHref()
  const { text, setText, query: words } = useSearch()
  const searching = shouldSearch(words)
  const query = useQuery({ queryKey: ["search", words], queryFn: ({ signal }) => client.search.query(words, signal), enabled: searching, gcTime: 60_000 })
  const sections = SECTION_GROUPS.flatMap((group) => group.sections).filter((s) => !s.route.startsWith("dashboards/") && opsAllows(access, opsScreenRule(s.route)))

  return (
    <Screen>
      <SearchBox value={text} onChange={setText} placeholder="Name, phone, invoice or #number" autoFocus />
      {!searching ? (
        sections.length ? (
          <Card flush>
            <CardHeader title="Go to" />
            <Divided inset={62}>
              {sections.map((s) => (
                <Row key={s.route} icon={s.icon} title={s.label} onPress={() => open(`/${s.route}`)} />
              ))}
            </Divided>
          </Card>
        ) : null
      ) : query.isError ? (
        <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <Card flush>
          <SkeletonRows count={5} />
        </Card>
      ) : query.data.groups.length === 0 ? (
        <Card>
          <EmptyState icon="search" title="Nothing matches" detail="Check the spelling, or try part of the name." />
        </Card>
      ) : (
        query.data.groups.map((group) => (
          <Card key={group.key} flush>
            <CardHeader title={group.label} />
            <Divided inset={62}>
              {group.hits.map((hit) => (
                <Row
                  key={hit.id}
                  icon={ICONS[group.key] ?? "search"}
                  title={hit.title}
                  detail={[hit.subtitle, hit.badge].filter(Boolean).join(" · ") || undefined}
                  onPress={() => open(hrefFor(group.key, hit))}
                />
              ))}
            </Divided>
          </Card>
        ))
      )}
    </Screen>
  )
}
