"use client"

import Image, { type ImageProps } from "next/image"
import { useState } from "react"

const MAX_RETRIES = 2
const RETRY_DELAY_MS = 1200

/**
 * next/image that survives a cold optimizer: a failed load is retried (remount,
 * same URL) a couple of times, and if it still fails the image is hidden so the
 * parent's placeholder background shows instead of a broken-image icon with
 * alt text.
 */
export function ResilientImage(props: Omit<ImageProps, "onError">) {
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)

  return (
    <Image
      key={attempt}
      {...props}
      className={`${props.className ?? ""}${failed ? " invisible" : ""}`}
      onError={() => {
        if (attempt < MAX_RETRIES) {
          window.setTimeout(() => setAttempt((n) => n + 1), RETRY_DELAY_MS)
        } else {
          setFailed(true)
        }
      }}
    />
  )
}
