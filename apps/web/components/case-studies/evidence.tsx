import { ResilientImage } from "@/components/blog/resilient-image"
import { compactCount, flightDays, hasImpressions } from "@/lib/case-studies/display"
import { getMediaAlt, getMediaImageSrc } from "@/lib/payload/media-url"
import type { CaseStudyDoc } from "@/lib/payload/types"
import { cn } from "@workspace/ui/lib/utils"

export const VEHICLE_NOUN = { taxi_top: "cars", delivery_bike: "bikes", both: "vehicles" } as const
const count = (n: number) => n.toLocaleString("en-KE")

/** Logo (when there is one), then the brand and its descriptor, or the descriptor alone when anonymous. */
export function ClientLine({ study, logoClassName = "h-9 w-20" }: { study: CaseStudyDoc; logoClassName?: string }) {
  const logo = study.logo ? getMediaImageSrc(study.logo, "thumbnail") : null
  const brand = study.brandName?.trim()

  return (
    <div className="flex min-w-0 items-center gap-3">
      {logo ? (
        <span className={cn("relative shrink-0", logoClassName)}>
          <ResilientImage src={logo} alt={getMediaAlt(study.logo)} fill className="object-contain object-left" sizes="80px" />
        </span>
      ) : null}
      <p className="min-w-0 text-sm">
        {brand ? <span className="font-medium text-foreground">{brand} </span> : null}
        <span className="text-muted-foreground">{brand ? `(${study.clientDescriptor})` : study.clientDescriptor}</span>
      </p>
    </div>
  )
}

/**
 * The story's claim, said once as a sentence: what was counted, on what, for how long, where.
 * The estimate is a separate, quieter sentence that says it's modelled.
 */
export function Evidence({ study, size = "lg" }: { study: CaseStudyDoc; size?: "lg" | "md" }) {
  const days = flightDays(study.flightStart, study.flightEnd)

  return (
    <div className={size === "lg" ? "max-w-3xl space-y-4" : "space-y-2"}>
      <p
        className={cn(
          "text-balance font-medium tracking-tight text-foreground",
          size === "lg" ? "text-2xl leading-snug sm:text-[2rem] sm:leading-[1.2]" : "text-lg leading-snug sm:text-xl",
        )}
      >
        <span className="font-semibold tabular-nums text-primary">{count(study.playsCounted)} plays</span> counted
        {study.vehicles ? ` on ${count(study.vehicles)} ${VEHICLE_NOUN[study.format]}` : ""} over {days}{" "}
        {days === 1 ? "day" : "days"} in {study.markets}.
        {study.screenHours ? <> That&apos;s {count(study.screenHours)} hours on screen.</> : null}
      </p>
      {hasImpressions(study.impressions) ? (
        <p className={cn("text-muted-foreground", size === "lg" ? "max-w-2xl text-lg leading-relaxed" : "text-sm leading-relaxed")}>
          Traffic data puts the audience at{" "}
          <span className="text-foreground underline decoration-muted-foreground/60 decoration-dashed underline-offset-4">
            about {compactCount(study.impressions.likely)} impressions
          </span>
          , somewhere between {compactCount(study.impressions.low)} and {compactCount(study.impressions.high)}. That figure
          is modelled, not counted.
        </p>
      ) : null}
    </div>
  )
}
