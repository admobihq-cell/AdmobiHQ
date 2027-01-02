"use client"

import { useState } from "react"
import { ImageOff } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

/** A picture that can't be loaded leaves its name and description, not a broken frame. */
export function Picture({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null)
  return brokenSrc === src ? (
    <span role="img" aria-label={alt} className={cn("flex aspect-[2/1] items-center justify-center bg-muted text-muted-foreground", className)}>
      <ImageOff className="size-4" aria-hidden />
    </span>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- already small, and served from the public store
    <img src={src} alt={alt} loading="lazy" onError={() => setBrokenSrc(src)} className={cn("aspect-[2/1] bg-muted object-cover", className)} />
  )
}
