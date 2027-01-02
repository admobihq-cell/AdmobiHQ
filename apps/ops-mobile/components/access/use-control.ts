import { useRef, useState } from "react"
import { CHECKING, controlProblem, isSignInServiceDown, lookAgain, sendControl, type ControlOutcome } from "@workspace/ops-contracts/account-control-ui"

import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"

type Job<T, P> = {
  send: () => Promise<T>
  read: () => Promise<P>
  /** It happened, going by the page. */
  seen: (page: P) => boolean
  /** `value` is null when the answer was lost and only the page says it's done. */
  onDone: (value: T | null) => void | Promise<unknown>
  /** Said when the answer was lost and it isn't on the page, if sending it again isn't always harmless. */
  unseen?: string
}

/** One ban, lift or note at a time, sent once however often the button is pressed. After a lost answer it looks before it says anything. */
export function useControl() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [signInDown, setSignInDown] = useState(false)
  const [recheck, setRecheck] = useState<(() => void) | null>(null)

  async function settle<T, P>(job: Job<T, P>, work: () => Promise<ControlOutcome<T>>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setProblem(null)
    setRecheck(null)
    try {
      const outcome = await work()
      if (outcome.state === "done") {
        setProblem(null)
        return await job.onDone(outcome.value)
      }
      setProblem(controlProblem(outcome, (e) => formatOpsError(e, API_URL), job.unseen))
      if (outcome.state === "refused" && isSignInServiceDown(outcome.error)) setSignInDown(true)
      if (outcome.state === "unknown") setRecheck(() => () => void settle(job, () => lookAgain(job.read, job.seen)))
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return {
    busy,
    problem,
    /** Clerk was down at one of the tries. Stays true, so what was typed for it still counts at the next one. */
    signInDown,
    /** Set while nobody knows if it went through: offer this instead of sending again. */
    recheck,
    run: <T, P>(job: Job<T, P>) => void settle(job, () => sendControl({ ...job, onChecking: () => setProblem(CHECKING) })),
    reset: () => {
      setProblem(null)
      setRecheck(null)
    },
  }
}

export type Control = ReturnType<typeof useControl>
