"use client"

import { useRef } from "react"
import { SECOND_PRESS_MS } from "@workspace/ops-contracts/campaign-change-format"

/**
 * For a dialog that asks before something is sent. A double click, or an Enter held down, on the button that opened
 * it must not answer the question too: focus starts on the dialog instead of its first button, and the confirm button
 * should do nothing while `tooSoon()`. Closing gives focus back, which a dialog without a trigger doesn't do itself.
 */
export function useConfirmStep() {
  const openedFrom = useRef<HTMLElement | null>(null)
  const openedAt = useRef(0)
  const arm = () => {
    openedAt.current = Date.now()
  }
  return {
    contentProps: {
      onOpenAutoFocus: (event: Event) => {
        openedFrom.current = document.activeElement as HTMLElement | null
        arm()
        event.preventDefault()
        ;(event.currentTarget as HTMLElement).focus()
      },
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault()
        openedFrom.current?.focus()
      },
    },
    /** Call when a new step replaces the one on screen. */
    arm,
    tooSoon: () => Date.now() - openedAt.current < SECOND_PRESS_MS,
  }
}
