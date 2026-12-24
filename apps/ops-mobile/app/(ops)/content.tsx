import { Button, Card, Divided, EmptyState, LoadError, Row, Screen, SkeletonRows, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatBytes } from "@workspace/ops-contracts"
import { Linking } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { SkeletonStatGrid, StatCard, StatGrid } from "@/components/ui/stat-card"
import { useDashboardStats } from "@/hooks/use-dashboard-stats"
import { usePageHeader } from "@/lib/page-header"
import { ago } from "@/lib/respond"
import { sentence } from "@/lib/sentence"
import { cmsAdminUrl } from "@/lib/site-urls"

/** What's published and what's still a draft. Writing happens in the CMS. */
export default function ContentScreen() {
  usePageHeader("Content")
  const ui = useUi()
  const { stats, loading, refreshing, error, refetch } = useDashboardStats("30d")
  const content = stats?.content ?? null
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
          <Card flush>
            {content.recentDrafts.length === 0 ? (
              <EmptyState icon="file-text" title="No drafts" />
            ) : (
              <Divided>
                {content.recentDrafts.map((draft) => (
                  <Row
                    key={`${draft.type}-${draft.id}`}
                    title={draft.title}
                    detail={sentence(draft.type)}
                    trailing={<Text style={{ ...typeScale.meta, color: ui.muted }}>{ago(String(draft.updatedAt))}</Text>}
                  />
                ))}
              </Divided>
            )}
          </Card>
        </>
      )}
    </Screen>
  )
}
