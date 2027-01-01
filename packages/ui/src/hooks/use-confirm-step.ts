"use client"

import { useRef } from "react"
import { SECOND_PRESS_MS } from "@workspace/ops-contracts/campaign-change-format"

/**
 * For a dialog that asks before something is sent. A double click, or an Enter held down, on the button that opened
 * it must not answer the question too: focus starts on the dialog instead of its first button, and the confirm button
 * should do nothing while `tooSoon()`. Closing gives focus back, which a dialog without a trigger doesn't do itself.
 */
export function useConfirmStep() {
  const openedFrom = useRef<(HTMLElement | null)[]>([])
  const openedAt = useRef(0)
  const arm = () => {
    openedAt.current = Date.now()
  }
  return {
    contentProps: {
      onOpenAutoFocus: (event: Event) => {
        const opener = document.activeElement as HTMLElement | null
        // The button may be gone or off by the time this closes, so its card and the page's heading stand in for it.
        openedFrom.current = [opener, opener?.closest<HTMLElement>("[data-slot=card], section") ?? null, document.querySelector<HTMLElement>("h1")]
        arm()
        event.preventDefault()
        ;(event.currentTarget as HTMLElement).focus()
      },
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault()
        const [opener, ...nearby] = openedFrom.current
        if (opener?.isConnected && !opener.matches(":disabled")) return opener.focus()
        const place = nearby.find((element) => element?.isConnected)
        if (!place) return
        place.tabIndex = -1
        place.style.outline = "none"
        place.focus({ preventScroll: true })
      },
    },
    /** Call when a new step replaces the one on screen. */
    arm,
    tooSoon: () => Date.now() - openedAt.current < SECOND_PRESS_MS,
  }
}
