import Link from "next/link"
import { formatKes, type LinkedCampaignDto, type LinkedTotalsDto } from "@workspace/ops-contracts"
import { LINKED_REPORT_NOTE } from "@workspace/ops-contracts/campaign-change-format"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"

import { LedgerCard, type LedgerColumn } from "@workspace/ui/components/dashboard/ledger-card"

const plays = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-KE"))

const COLUMNS: LedgerColumn<LinkedCampaignDto>[] = [
  {
    key: "name",
    header: "Campaign",
    className: "max-w-56 truncate",
    render: (c) => (
      <Link href={`/reports/campaigns/${c.id}`} title={c.name} className="font-medium underline-offset-4 hover:underline">
        {c.name}
      </Link>
    ),
  },
  { key: "dates", header: "Dates", className: "whitespace-nowrap", render: (c) => flightRange(c.startsOn, c.endsOn) },
  { key: "plays", header: "Plays booked", align: "right", render: (c) => plays(c.playsBooked) },
]
const SPENT: LedgerColumn<LinkedCampaignDto> = { key: "spent", header: "Spent", align: "right", className: "whitespace-nowrap", render: (c) => formatKes(c.spentKes) }

/** The campaigns that extend this one or add budget to it, and totals with this one included. Money only when the API sent it. */
export function LinkedCampaignsCard({ linked, totals }: { linked: LinkedCampaignDto[]; totals: LinkedTotalsDto | null }) {
  const money = totals?.spentKes != null
  return (
    <LedgerCard
      title="Linked campaigns"
      description={LINKED_REPORT_NOTE}
      summary={
        totals
          ? [
              { label: "Plays booked, all together", value: plays(totals.playsBooked), note: "This campaign included" },
              ...(money ? [{ label: "Spent, all together", value: formatKes(totals.spentKes), note: "This campaign included" }] : []),
            ]
          : undefined
      }
      columns={money ? [...COLUMNS, SPENT] : COLUMNS}
      rows={linked}
      rowKey={(c) => String(c.id)}
      empty="No linked campaigns."
    />
  )
}
