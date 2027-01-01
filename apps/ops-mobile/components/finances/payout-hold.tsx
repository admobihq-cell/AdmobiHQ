import { Button, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { holdInRun, runHistory, runTarget, type PayoutRunDto } from "@workspace/ops-api-client"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"

import { LiftSheet } from "@/components/access/lift-sheet"
import { RestrictSheet } from "@/components/access/restrict-sheet"
import { useOpsClient } from "@/lib/ops-client"
import { useRefreshFinance } from "@/lib/use-finance"

/** Under a driver's name in the run: why nothing is sent to them, and the button that holds or releases it. Needs `payouts`, not admin. */
export function PayoutHold({ driver, month, canChange, disabled }: { driver: PayoutRunDto["drivers"][number]; month: string; canChange: boolean; disabled: boolean }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const refreshFinance = useRefreshFinance()
  const [open, setOpen] = useState(false)
  const { hold, driverUserId } = driver
  const target = runTarget(client, month, driver)
  const done = async () => {
    setOpen(false)
    void queryClient.invalidateQueries({ queryKey: ["ops-users"] })
    await refreshFinance()
  }
  return (
    <>
      {hold ? <Text style={{ ...typeScale.meta, color: ui.bad }}>{`Payouts on hold. ${hold.reason}`}</Text> : null}
      {canChange && driverUserId ? (
        <View style={{ flexDirection: "row", marginTop: 4 }}>
          <Button
            size="medium"
            kind="secondary"
            label={hold ? "Release payouts" : "Hold payouts"}
            accessibilityLabel={`${hold ? "Release payouts to" : "Hold payouts to"} ${driver.name}`}
            disabled={disabled}
            onPress={() => setOpen(true)}
          />
        </View>
      ) : null}
      {open && hold ? <LiftSheet target={target} restriction={holdInRun(hold)} onClose={() => setOpen(false)} onDone={done} /> : null}
      {open && !hold ? <RestrictSheet target={target} kind="payout_hold" before={runHistory(driver)} onClose={() => setOpen(false)} onDone={done} /> : null}
    </>
  )
}
