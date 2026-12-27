"use client"

import { useEffect } from "react"

/**
 * Coming back from Paystack with the browser's Back button restores this page exactly as it was left,
 * with its button still on "Opening payment…". Start it over.
 */
export function useResetOnReturn(reset: () => void) {
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) reset()
    }
    window.addEventListener("pageshow", onShow)
    return () => window.removeEventListener("pageshow", onShow)
  }, [reset])
}
