import type { ReactNode } from "react"

import { Card, CardContent } from "@workspace/ui/components/card"
import { cn } from "@workspace/ui/lib/utils"

/** --card and --background are nearly the same colour, so depth has to come from the edge and shadow. */
export const SETTINGS_SURFACE =
  "ring-1 ring-foreground/10 shadow-[0_1px_2px_oklch(0.26_0.024_262/0.06),0_12px_32px_-16px_oklch(0.26_0.024_262/0.22)]"

/**
 * The settings card: heading, body, and an optional footer bar for actions.
 * `split` puts the heading beside the body when the card is wide, for forms.
 */
export function SettingsCard({
  title,
  description,
  action,
  footer,
  children,
  bodyClassName,
  split = false,
}: {
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  footer?: ReactNode
  children?: ReactNode
  /** Pass "p-0" for edge-to-edge lists and tables. */
  bodyClassName?: string
  split?: boolean
}) {
  return (
    <Card className={cn("gap-0 rounded-lg py-0", SETTINGS_SURFACE)}>
      <CardContent className="@container p-0">
        <div className={cn(split && "@2xl:grid @2xl:grid-cols-[15rem_1fr]")}>
          <div
            className={cn(
              "flex flex-wrap items-start justify-between gap-3 px-6 pt-6",
              split && children ? "pb-0 @2xl:pb-6" : "pb-5",
            )}
          >
            <div className="min-w-0 space-y-1.5">
              <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">{title}</h3>
              {description ? (
                <p className="max-w-prose text-sm text-muted-foreground">{description}</p>
              ) : null}
            </div>
            {action}
          </div>
          {children ? <div className={cn("min-w-0 p-6", bodyClassName)}>{children}</div> : null}
        </div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-3 border-t bg-muted/60 px-6 py-3.5">
            {footer}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
