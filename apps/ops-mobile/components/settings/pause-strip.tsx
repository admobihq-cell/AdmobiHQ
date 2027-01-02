import { Notice } from "@workspace/mobile-ui"
import { formatDateTime, isPauseOverdue, PAUSE_COPY } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"

import { usePauses } from "@/lib/use-pauses"

/** On Overview while something is paused, so a pause can't be forgotten. Red once its reminder time has passed. */
export function PauseStrip() {
  const router = useRouter()
  const pauses = usePauses().data ?? []
  return pauses
    .filter((pause) => pause.paused)
    .map((pause) => {
      const overdue = isPauseOverdue(pause)
      const { label } = PAUSE_COPY[pause.key]
      return (
        <Notice
          key={pause.key}
          tone={overdue ? "bad" : "review"}
          icon="pause-circle"
          title={overdue ? `${label}: still paused. Should it be running again?` : `${label}: paused`}
          detail={[pause.reason ?? "No reason given", pause.changed_by_email, pause.changed_at ? formatDateTime(pause.changed_at) : null].filter(Boolean).join(" · ")}
          onPress={() => router.push("/(ops)/settings/pauses" as never)}
        />
      )
    })
}
