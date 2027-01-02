"use client"

import { useEffect, useState } from "react"
import { FileVideo } from "lucide-react"

import { ImageLightbox } from "@workspace/ui/components/image-lightbox"
import { cn } from "@workspace/ui/lib/utils"
import { LedPanel } from "@workspace/ui/components/media/media-skeletons"

/** Draws a private file the app fetched, and its "Load preview", waiting and failed states. */
export function MediaPreview({
  blob,
  failed,
  onRetry,
  onWant,
  isVideo,
  alt,
  className,
}: {
  blob: Blob | undefined
  failed: boolean
  onRetry: () => void
  /** Set while the app waits for a click before fetching. */
  onWant?: () => void
  isVideo: boolean
  alt: string
  /** Sizes the preview. Defaults to a 32-tall strip. */
  className?: string
}) {
  const box = cn("h-32 w-full", className)

  // The Blob is cached; the object URL derived from it is not — it's revoked
  // on unmount, so caching the URL string would let a revoked URL leak into
  // another consumer of the same cache entry. Made here rather than in render
  // so each effect run owns the URL its cleanup revokes: a remount that finds
  // the Blob already cached must not reuse a URL that has been revoked.
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) return
    const objectUrl = URL.createObjectURL(blob)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [blob])

  if (onWant) {
    return (
      <button
        type="button"
        onClick={onWant}
        aria-label={`Load preview of ${alt}`}
        className={cn(
          "flex flex-col items-center justify-center gap-1 rounded-md text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          box,
        )}
      >
        <FileVideo className="size-10" strokeWidth={1.5} aria-hidden />
        <span className="font-medium">Load preview</span>
      </button>
    )
  }

  if (url) {
    return isVideo ? (
      <video src={url} controls className={cn("rounded-md bg-black object-contain", box)} />
    ) : (
      <ImageLightbox src={url} alt={alt} className={box}>
        <img src={url} alt={alt} className="size-full object-contain" />
      </ImageLightbox>
    )
  }

  if (failed) {
    return (
      <button
        type="button"
        onClick={onRetry}
        className={cn(
          "flex flex-col items-center justify-center gap-1 rounded-md text-xs text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          box,
        )}
      >
        <span>Couldn&apos;t load preview</span>
        <span className="font-medium text-foreground">Click to retry</span>
      </button>
    )
  }

  return <LedPanel className={box} />
}
