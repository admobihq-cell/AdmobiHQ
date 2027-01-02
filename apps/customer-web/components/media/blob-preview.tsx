"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"

import { MediaPreview } from "@workspace/ui/components/media/media-preview"

/**
 * Preview of a private file fetched through an authenticated proxy. Used by a
 * campaign's creative tiles and by the Media Library grid.
 *
 * `lazy` waits for a click before fetching. The library grid sets it for
 * video: a page of 24 creatives could otherwise pull down 24 files of up to
 * 50MB each just to draw the grid.
 */
export function BlobPreview({
  queryKey,
  load,
  isVideo,
  alt,
  lazy = false,
  className,
}: {
  queryKey: readonly unknown[]
  load: () => Promise<Blob>
  isVideo: boolean
  alt: string
  lazy?: boolean
  /** Sizes the preview. Defaults to a 32-tall strip. */
  className?: string
}) {
  const [wanted, setWanted] = useState(!lazy)
  const blobQuery = useQuery({ queryKey, queryFn: load, enabled: wanted })

  return (
    <MediaPreview
      blob={blobQuery.data}
      failed={blobQuery.isError}
      onRetry={() => void blobQuery.refetch()}
      onWant={wanted ? undefined : () => setWanted(true)}
      isVideo={isVideo}
      alt={alt}
      className={className}
    />
  )
}
