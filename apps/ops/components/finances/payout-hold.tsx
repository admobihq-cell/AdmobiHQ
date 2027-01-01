"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { holdInRun, runHistory, runTarget, type PayoutRunDto } from "@workspace/ops-api-client"

import { Button } from "@workspace/ui/components/button"
import { LiftDialog } from "@/components/access/lift-dialog"
import { RestrictDialog } from "@/components/access/restrict-dialog"
import { personKey } from "@/components/access/target"
import { useOpsClient } from "@/lib/ops-client"

/** Under a driver's name in the run: why nothing is sent to them, and the button that holds or releases it. Needs `payouts`, not admin. */
export function PayoutHold({
  driver,
  month,
  canChange,
  disabled,
  onChanged,
}: {
  driver: PayoutRunDto["drivers"][number]
  month: string
  canChange: boolean
  disabled: boolean
  onChanged: () => Promise<unknown>
}) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const { hold, driverUserId } = driver
  const target = runTarget(client, month, driver)
  const done = async () => {
    setOpen(false)
    if (driverUserId) void queryClient.invalidateQueries({ queryKey: personKey("drivers", driverUserId) })
    await onChanged()
  }

  return (
    <>
      {hold ? (
        <span className="block text-xs font-medium text-destructive [overflow-wrap:anywhere]">
          Payouts on hold. <span className="font-normal">{hold.reason}</span>
        </span>
      ) : null}
      {canChange && driverUserId ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="block h-auto p-0 text-xs"
          disabled={disabled}
          aria-label={`${hold ? "Release payouts to" : "Hold payouts to"} ${driver.name}`}
          onClick={() => setOpen(true)}
        >
          {hold ? "Release payouts" : "Hold payouts"}
        </Button>
      ) : null}
      {open && hold ? <LiftDialog target={target} restriction={holdInRun(hold)} onClose={() => setOpen(false)} onDone={done} /> : null}
      {open && !hold ? <RestrictDialog target={target} kind="payout_hold" before={runHistory(driver)} onClose={() => setOpen(false)} onDone={done} /> : null}
    </>
  )
}
