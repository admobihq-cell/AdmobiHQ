"use client"

import { useEffect } from "react"

export default function MarketingError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // Only log. Calling reset() here retries an error that persists in an endless loop.
    console.error("[MarketingError] Render error:", error)
  }, [error])

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold text-foreground mb-4">Something went wrong</h1>
        <p className="text-muted-foreground mb-6">
          We&apos;re having trouble loading the page. Please try refreshing.
        </p>
        <button
          type="button"
          onClick={reset}
          className="rounded-md bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          Try again
        </button>
      </div>
    </div>
  )
}
