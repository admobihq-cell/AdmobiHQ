"use client"

import { useEffect, useState } from "react"
import { useAuth } from "@clerk/nextjs"

import { ImageLightbox } from "@workspace/ui/components/image-lightbox"
import { Skeleton } from "@workspace/ui/components/skeleton"

/** An advertiser's picture or video, fetched with the token from a route behind the ops login. */
export function FilePreview({ url: source, isVideo, alt }: { url: string; isVideo: boolean; alt: string }) {
  const { getToken } = useAuth()
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let objectUrl: string | null = null
    let cancelled = false
    setFailed(false)

    async function load() {
      try {
        const token = await getToken()
        const res = await fetch(source, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          // Video is bigger than a driver document, so this budget is looser
          // than the 15s that route's preview uses.
          signal: AbortSignal.timeout(45000),
        })
        if (cancelled) return
        if (!res.ok) {
          setFailed(true)
          return
        }
        const blob = await res.blob()
        objectUrl = URL.createObjectURL(blob)
        if (!cancelled) setUrl(objectUrl)
      } catch (error) {
        console.error("[FilePreview] failed to load:", error)
        if (!cancelled) setFailed(true)
      }
    }
    void load()

    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [source, getToken, attempt])

  if (url) {
    return isVideo ? (
      <video src={url} controls className="h-44 w-full rounded-lg border border-border bg-black object-contain" />
    ) : (
      <ImageLightbox src={url} alt={alt}>
        {/* eslint-disable-next-line @next/next/no-img-element -- object URL from an authenticated blob, not a remote asset */}
        <img src={url} alt={alt} className="h-44 w-full rounded-lg border border-border object-contain" />
      </ImageLightbox>
    )
  }
  return failed ? (
    <button
      type="button"
      onClick={() => setAttempt((n) => n + 1)}
      className="flex h-44 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-xs text-muted-foreground hover:bg-muted"
    >
      <span>Couldn&apos;t load preview</span>
      <span className="font-medium text-foreground">Click to retry</span>
    </button>
  ) : (
    <Skeleton className="h-44 w-full rounded-lg" />
  )
}
