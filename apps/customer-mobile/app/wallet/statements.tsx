import { useState } from "react"
import {
  Button,
  Card,
  Divided,
  EmptyState,
  InfoRow,
  LoadError,
  Row,
  Screen,
  Sheet,
  SkeletonRows,
  Text,
  type,
  useHideAmounts,
  useUi,
} from "@workspace/mobile-ui"
import { exportFileName, formatKes, type StatementRowDto } from "@workspace/ops-contracts"
import { monthLabel } from "@workspace/ops-contracts/wallet"

import { plainKes } from "@/lib/campaign-view"
import { useStatements } from "@/lib/use-analytics"
import { formatCampaignError, useDownloadFile } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

export default function StatementsScreen() {
  const { hideAll } = useHideAmounts()
  const ui = useUi()
  const { can, isLoading: orgLoading, failed: orgFailed, retry: retryOrg } = useOrgPermissions()
  const canRead = can("billing:read")
  const query = useStatements({ enabled: canRead })
  const download = useDownloadFile()
  const [selected, setSelected] = useState<StatementRowDto | null>(null)
  // The API answers oldest first so openings chain downwards; people read newest first.
  const rows = [...(query.data ?? [])].reverse()

  if (orgFailed) {
    return (
      <Screen>
        <LoadError message="We couldn't check your access." note="Your money is safe." onRetry={retryOrg} />
      </Screen>
    )
  }
  if (!orgLoading && !canRead) {
    return (
      <Screen>
        <Card>
          <EmptyState icon="lock" title="No billing access" detail="Ask your account owner for billing access." />
        </Card>
      </Screen>
    )
  }

  function save(month: string) {
    setSelected(null)
    const file = { path: `/v1/customer/finance/statements/${month}/pdf`, filename: exportFileName("wallet statement", month, "pdf") }
    // The share sheet can't open over this one on iOS, so let it close first.
    setTimeout(() => download.mutate(file), 350)
  }

  return (
    <>
      <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
        <Text style={{ ...type.body, color: ui.muted }}>
          One a month. Each closing balance is the next month&apos;s opening.
        </Text>
        {query.error ? <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} saved={Boolean(query.data)} /> : null}
        {download.error ? <LoadError message={formatCampaignError(download.error)} /> : null}
        {query.isPending ? (
          <Card flush>
            <SkeletonRows end="amount" />
          </Card>
        ) : rows.length > 0 ? (
          <Card flush>
            <Divided>
              {rows.map((r) => (
                <Row
                  key={r.month}
                  icon="file-text"
                  title={monthLabel(r.month)}
                  detail={`Opened at ${hideAll(plainKes(r.opening))}`}
                  value={hideAll(plainKes(r.closing))}
                  onPress={() => setSelected(r)}
                />
              ))}
            </Divided>
          </Card>
        ) : !query.error ? (
          <Card>
            <EmptyState icon="file-text" title="No statements yet" detail="Your first one appears after your first top-up." />
          </Card>
        ) : null}
        <Button
          kind="secondary"
          size="medium"
          icon="download"
          label="Campaign budget statement"
          loading={download.isPending}
          onPress={() =>
            download.mutate({
              path: "/v1/customer/campaigns/statement",
              filename: exportFileName("campaign budget statement", null, "pdf"),
            })
          }
        />
      </Screen>
      {selected ? (
        <Sheet
          visible
          onClose={() => setSelected(null)}
          title={monthLabel(selected.month)}
          footer={<Button icon="download" label="Download PDF" onPress={() => save(selected.month)} />}
        >
          <Card flush>
            <Divided>
              <InfoRow label="Opening balance" value={formatKes(selected.opening)} />
              <InfoRow label="Top-ups" value={formatKes(selected.topUpsKes)} />
              <InfoRow label="Spend" value={formatKes(selected.spendKes)} />
              <InfoRow label="Refunds to your wallet" value={formatKes(selected.refundsKes)} />
              {selected.cashRefundsKes ? <InfoRow label="Refunded to you" value={formatKes(selected.cashRefundsKes)} /> : null}
              {selected.adjustmentsKes ? <InfoRow label="Adjustments" value={formatKes(selected.adjustmentsKes)} /> : null}
              <InfoRow label="Closing balance" value={formatKes(selected.closing)} />
            </Divided>
          </Card>
        </Sheet>
      ) : null}
    </>
  )
}
