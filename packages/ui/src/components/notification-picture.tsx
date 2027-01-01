"use client"

import * as React from "react"

/** A message's small picture. Without one, or when it can't be loaded, `fallback` (the icon) takes its place. */
export function NotificationPicture({
  src,
  alt,
  className,
  fallback,
}: {
  src?: string | null
  alt?: string | null
  className?: string
  fallback: React.ReactNode
}) {
  const [brokenSrc, setBrokenSrc] = React.useState<string | null>(null)
  if (!src || src === brokenSrc) return fallback
  // Plain img: remote CDN thumbnail, no Next Image in this shared package.
  return <img src={src} alt={alt ?? ""} className={className} onError={() => setBrokenSrc(src)} />
}
