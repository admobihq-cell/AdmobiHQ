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
} from "@workspace/mobile-ui"
import { shouldSearch } from "@workspace/ops-contracts"

import { SearchField } from "@/components/ui/search-field"
import { useDriverProfile } from "@/lib/driver-profile"
import { useSearch } from "@/lib/search-client"
import { useTheme } from "@/lib/theme/provider"
import { useDebounced } from "@/lib/use-debounced"

const ICONS: Record<string, IconName> = {
  payouts: "credit-card",
  support: "message-circle",
  sos: "alert-triangle",
  documents: "file-text",
  notifications: "bell",
}

type Shortcut = { title: string; icon: IconName; keywords?: string; href?: Href; run?: () => void }

const PLACES: (Shortcut & { href: Href })[] = [
  { title: "SOS: get help now", icon: "alert-triangle", href: "/sos", keywords: "emergency accident danger" },
  { title: "Earnings", icon: "credit-card", href: "/earnings", keywords: "payouts money mpesa" },
  { title: "Payout details", icon: "smartphone", href: "/settings/payout", keywords: "mpesa bank" },
  { title: "Reports", icon: "file-text", href: "/reports", keywords: "hours distance" },
  { title: "Routes", icon: "map", href: "/routes", keywords: "areas" },
  { title: "Updates", icon: "bell", href: "/notifications", keywords: "notifications announcements" },
  { title: "Verification and documents", icon: "shield", href: "/settings/account", keywords: "id application" },
  { title: "Sign-in and security", icon: "lock", href: "/settings/security", keywords: "devices password" },
  { title: "Preferences", icon: "sliders", href: "/settings/preferences", keywords: "messages notifications appearance theme" },
  { title: "Your data", icon: "download", href: "/settings/data", keywords: "privacy export delete account" },
  { title: "Help", icon: "help-circle", href: "/settings/support", keywords: "support requests" },
]

/** These only show "Getting verified" until the driver is approved. */
const NEEDS_APPROVAL = new Set(["/earnings", "/payouts", "/reports", "/routes"])

export default function SearchScreen() {
  const router = useRouter()
  const { profile } = useDriverProfile()
  const { resolvedTheme, toggleTheme } = useTheme()
  const [text, setText] = useState("")
  const q = useDebounced(text.trim(), 250)
  const query = useSearch(q)
  const searching = shouldSearch(q)

  const open = (href: Href) => !profile || profile.status === "approved" || !NEEDS_APPROVAL.has(String(href))
  const actions: Shortcut[] = [
    { title: "Contact support", icon: "message-circle", href: "/settings/support/new", keywords: "help question case" },
    {
      title: resolvedTheme === "dark" ? "Use light mode" : "Use dark mode",
      icon: resolvedTheme === "dark" ? "sun" : "moon",
      run: toggleTheme,
      keywords: "switch theme dark light appearance",
    },
  ]
  const needle = searching ? q.toLowerCase() : ""
  const matching = (list: Shortcut[]) =>
    list.filter((s) => (!s.href || open(s.href)) && `${s.title} ${s.keywords ?? ""}`.toLowerCase().includes(needle))
  const shortcuts = [
    { title: "Go to", items: matching(PLACES) },
    { title: "Do", items: matching(actions) },
  ].filter((g) => g.items.length > 0)
  const groups = (query.data?.groups ?? [])
    .map((group) => ({ ...group, hits: group.hits.filter((hit) => open(hit.href as Href)) }))
    .filter((group) => group.hits.length > 0)

  return (
    <Screen header={<StackHeader title="Search" onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} />}>
      <SearchField value={text} onChange={setText} placeholder="Payout, request or #number" label="Search everything" autoFocus />
      {shortcuts.map((section) => (
        <Card key={section.title} flush>
          <CardHeader title={section.title} />
          <Divided inset={66}>
            {section.items.map((s) => (
              <Row key={s.title} icon={s.icon} title={s.title} onPress={() => (s.href ? router.push(s.href) : s.run?.())} />
            ))}
          </Divided>
        </Card>
      ))}
      {!searching ? null : query.isError ? (
        <LoadError message="Search didn't load. Check your connection and try again." onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <Card flush>
          <SkeletonRows />
        </Card>
      ) : groups.length === 0 && shortcuts.length === 0 ? (
        <Card>
          <EmptyState icon="search" title="Nothing matches" detail="Check the spelling, or try part of the name." />
        </Card>
      ) : (
        groups.map((group) => (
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
