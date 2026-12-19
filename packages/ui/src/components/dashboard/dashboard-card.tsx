import type * as React from "react"

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { cn } from "@workspace/ui/lib/utils"

/** The standard titled card. The description always says the time window or what the card means. */
export function DashboardCard({
  title,
  description,
  action,
  footer,
  children,
  className,
  contentClassName,
  tourId,
}: {
  title: React.ReactNode
  description: React.ReactNode
  action?: React.ReactNode
  footer?: React.ReactNode
  children: React.ReactNode
  className?: string
  contentClassName?: string
  /** Anchor for a product-tour step (`data-tour-id`). */
  tourId?: string
}) {
  return (
    <Card data-tour-id={tourId} className={cn("shadow-xs transition-shadow duration-200 hover:shadow-sm", className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
        {action ? <CardAction>{action}</CardAction> : null}
      </CardHeader>
      <CardContent className={cn("flex flex-col gap-3", contentClassName)}>{children}</CardContent>
      {footer ? <CardFooter className="border-t">{footer}</CardFooter> : null}
    </Card>
  )
}
