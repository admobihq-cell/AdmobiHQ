import { Button, Card, Divided, EmptyState, LoadError, Screen, SkeletonRows } from "@workspace/mobile-ui"
import { formatBytes, formatDateTime, formatLabel } from "@workspace/ops-contracts"
import { useState } from "react"
import { Linking } from "react-native"

import { ListExportButton } from "@/components/app/export-button"
import { FilterMenus } from "@/components/app/filter-menus"
import { ListRow } from "@/components/app/list-row"
import { PickedBar, SelectableRow } from "@/components/app/record-list"
import { SectionLabel } from "@/components/app/section-label"
import { SearchBox } from "@/components/ui/search-box"
import { SkeletonStatGrid, StatCard, StatGrid } from "@/components/ui/stat-card"
import { useDashboardStats } from "@/hooks/use-dashboard-stats"
import { usePageHeader } from "@/lib/page-header"
import { ago } from "@/lib/respond"
import { sentence } from "@/lib/sentence"
import { cmsAdminUrl } from "@/lib/site-urls"
import { useSelection } from "@/lib/use-selection"

/** What's published and what's still a draft. Writing happens in the CMS. */
export default function ContentScreen() {
  usePageHeader("Content")
  const { stats, loading, refreshing, error, refetch } = useDashboardStats("30d")
  const content = stats?.content ?? null
  const [text, setText] = useState("")
  const [type, setType] = useState<string | null>(null)
  const drafts = content?.recentDrafts ?? []
  // A post and a help article can share a number, so the type is part of the id.
  const shown = drafts
    .filter((d) => (!type || d.type === type) && d.title.toLowerCase().includes(text.trim().toLowerCase()))
    .map((d) => ({ ...d, id: `${d.type}-${d.id}` }))
  const selection = useSelection<string>(`${type}:${text}`)
  const exportButton = (
    <ListExportButton
      entity="content"
      title="Content drafts"
      rows={shown}
      selectedIds={selection.ids}
      columns={[
        { header: "Title", value: (d) => d.title },
        { header: "Type", value: (d) => formatLabel(d.type) },
        { header: "Updated", value: (d) => formatDateTime(String(d.updatedAt)) },
      ]}
    />
  )
  return (
    <Screen
      refreshing={refreshing}
      onRefresh={refetch}
      footer={<Button style={{ flex: 1 }} label="Open the CMS" kind="secondary" onPress={() => void Linking.openURL(cmsAdminUrl())} />}
    >
      {error && !content ? <LoadError message={error} onRetry={refetch} /> : null}
      {loading && !content ? (
        <>
          <SkeletonStatGrid count={3} />
          <SectionLabel title="Recent drafts" />
          <Card flush>
            <SkeletonRows count={3} end="time" />
          </Card>
        </>
      ) : !content ? (
        error ? null : <EmptyState icon="file-text" title="No content figures" detail="The CMS didn't answer. You can still open it below." />
      ) : (
        <>
          <StatGrid>
            <StatCard label="Blog posts" value={content.blog.total} note={`${content.blog.published} live, ${content.blog.draft} draft`} />
            <StatCard label="Help articles" value={content.help.total} note={`${content.help.published} live, ${content.help.draft} draft`} />
            <StatCard label="Media files" value={content.media.total} note={formatBytes(content.media.totalSize)} />
          </StatGrid>
          <SectionLabel title="Recent drafts" />
          {drafts.length > 0 ? (
            <>
              <SearchBox value={text} onChange={setText} placeholder="Search drafts">
                {selection.active ? null : exportButton}
              </SearchBox>
              <FilterMenus
                menus={[{ label: "Type", options: [...new Set(drafts.map((d) => d.type))].sort().map((t) => ({ value: t, label: sentence(t) })), value: type, onChange: setType }]}
              />
            </>
          ) : null}
          {selection.active ? (
            <PickedBar count={selection.ids.size} onClear={selection.clear}>
              {exportButton}
            </PickedBar>
          ) : null}
          <Card flush>
            {shown.length === 0 ? (
              <EmptyState icon="file-text" title={drafts.length ? "No matches" : "No drafts"} />
            ) : (
              <Divided>
                {shown.map((draft) => (
                  <SelectableRow key={draft.id} id={draft.id} selection={selection}>
                    <ListRow
                      title={draft.title}
                      subtitle={sentence(draft.type)}
                      time={ago(String(draft.updatedAt))}
                      onPress={selection.active ? () => selection.toggle(draft.id) : undefined}
                      onLongPress={() => selection.toggle(draft.id)}
                      showChevron={false}
                    />
                  </SelectableRow>
                ))}
              </Divided>
            )}
          </Card>
        </>
      )}
    </Screen>
  )
}
