import { useQuery } from "@tanstack/react-query"
import { Button, Pill, Row } from "@workspace/mobile-ui"
import { BOOKING_STAGE_LABELS, formatDateTime, formatKes } from "@workspace/ops-contracts"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"
import { useRouter } from "expo-router"

import { RecordList } from "@/components/app/record-list"
import { BOOKING_STAGE_TONE } from "@/components/bookings/stage"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

/** Bookings ops made that wait on the customer, soonest deadline first. */
export default function BookingsWaitingScreen() {
  usePageHeader("Waiting on customers")
  const router = useRouter()
  const client = useOpsClient()
  const list = useQuery({ queryKey: ["campaigns", "bookings"], queryFn: () => client.bookings.list() })
  return (
    <RecordList
      source={{ items: list.data?.items ?? [], loading: list.isLoading, refreshing: list.isRefetching, error: list.error, refetch: () => void list.refetch() }}
      inset={14}
      header={<Button size="medium" icon="phone-call" label="Book for a customer" onPress={() => router.push("/(ops)/campaigns/book" as never)} />}
      empty={{ icon: "check", title: "Nothing is waiting", detail: "Bookings you make for customers show here until they pay and send artwork." }}
      renderRow={(b) => (
        <Row
          title={b.campaignName}
          detail={[
            b.company,
            flightRange(b.startsOn, b.endsOn),
            b.dueKes ? `${formatKes(b.dueKes)} to pay` : b.funded ? "Paid" : "Paid, no space",
            b.holdUntil ? `Held until ${formatDateTime(b.holdUntil)}` : null,
          ].filter(Boolean).join("\n")}
          trailing={<Pill label={BOOKING_STAGE_LABELS[b.stage]} tone={BOOKING_STAGE_TONE[b.stage]} />}
          onPress={() => router.push(`/(ops)/campaigns/${b.id}` as never)}
        />
      )}
    />
  )
}
