import * as React from "react"
import { Button, Link, Text } from "react-email"

import { emailColors, emailStyles } from "../theme"

type CTAButtonProps = {
  href: string
  children: React.ReactNode
  /** `secondary` is a quiet text link for the alternative action. */
  variant?: "primary" | "dark" | "secondary"
}

export function CTAButton({ href, children, variant = "primary" }: CTAButtonProps) {
  if (variant === "secondary") {
    return (
      <Text style={{ ...emailStyles.meta, fontSize: "14px", lineHeight: "20px", margin: "12px 0 0", textAlign: "center" }}>
        <Link href={href} style={emailStyles.link}>
          {children}
        </Link>
      </Text>
    )
  }
  return (
    <Button
      href={href}
      style={{
        ...emailStyles.button,
        backgroundColor: variant === "dark" ? emailColors.ink : emailColors.primary,
      }}
    >
      {children}
    </Button>
  )
}
