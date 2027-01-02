"use client"

import { Eye, EyeOff } from "lucide-react"
import * as React from "react"
import { HIDDEN, hideAmounts, lastFour } from "@workspace/ops-contracts/private-amounts"
import { formatCompact } from "@workspace/ops-contracts/format"

import { Button } from "@workspace/ui/components/button"

const KEY = "admobi-hide-amounts"
const CHANGED = "admobi-hide-amounts-change"

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1"
  } catch {
    return false
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener(CHANGED, onChange)
    window.removeEventListener("storage", onChange)
  }
}

const same = (text: string) => text
const dots = () => HIDDEN

/** `hide` for words with "KES 1,200" among them, `hideAll` for an amount written without its KES. */
export function useHideAmounts() {
  const hidden = React.useSyncExternalStore(subscribe, read, () => false)
  return { hidden, hide: hidden ? hideAmounts : same, hideAll: hidden ? dots : same }
}

/** A chart's number formatter, with money hidden while the person has amounts hidden. */
export function useMoneyFormatter(format: (value: number) => string): (value: number) => string {
  const { hidden } = useHideAmounts()
  return hidden ? (value) => hideAmounts(format(value)) : format
}

/** For a chart whose money is written short, without KES ("1.2M"). */
export function useCompactMoney(): (value: number) => string {
  const { hidden } = useHideAmounts()
  return hidden ? dots : formatCompact
}

/**
 * Shows an amount, or dots while the person has amounts hidden. Put it round every amount on a page, except where
 * one is typed or approved: nobody should confirm a payment they can't see. `plain` is for a number without its KES.
 */
export function Money({ children, plain = false }: { children: React.ReactNode; plain?: boolean }) {
  const { hidden, hide } = useHideAmounts()
  if (!hidden) return <>{children}</>
  if (plain) return <>{HIDDEN}</>
  return <>{React.Children.map(children, (child) => (typeof child === "string" ? hide(child) : child))}</>
}

/** The eye in the top bar. Hides or shows every amount, and remembers the choice on this device. */
export function AmountsToggle() {
  const { hidden } = useHideAmounts()
  const label = hidden ? "Show amounts" : "Hide amounts"
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      onClick={() => {
        try {
          if (hidden) localStorage.removeItem(KEY)
          else localStorage.setItem(KEY, "1")
        } catch {
          // storage blocked: the button does nothing rather than break the page
        }
        window.dispatchEvent(new Event(CHANGED))
      }}
    >
      {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </Button>
  )
}

/** An ID, PIN or account number: the last four digits, and an eye that shows the rest. */
export function Secret({ value, label }: { value: string | null | undefined; label: string }) {
  const [open, setOpen] = React.useState(false)
  if (!value) return <>—</>
  return (
    <span className="inline-flex items-center gap-1.5">
      <span>{open ? value : lastFour(value)}</span>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={`${open ? "Hide" : "Show"} ${label}`}
        className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {open ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </span>
  )
}
