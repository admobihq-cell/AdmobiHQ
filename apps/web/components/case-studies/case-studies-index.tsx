import Link from "next/link"

import { CaseStudyBand } from "@/components/case-studies/case-study-band"
import { Container } from "@/components/landing/container"
import type { CaseStudyDoc } from "@/lib/payload/types"
import { Button } from "@workspace/ui/components/button"

export function CaseStudiesIndex({ studies }: { studies: CaseStudyDoc[] }) {
  return (
    <div className="border-b border-border">
      <section className="border-b border-border bg-foreground py-14 text-background sm:py-20">
        <Container>
          <div className="max-w-2xl space-y-4">
            <p className="text-[0.7rem] font-medium uppercase tracking-[0.2em] text-background/65 sm:text-xs">
              Case studies
            </p>
            <h1 className="text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-[2.75rem]">
              Taxi-top advertising case studies, every play on the record.
            </h1>
            <p className="max-w-[58ch] text-lg leading-relaxed text-background/82">
              Real campaigns, counted from the vehicles. Estimates are labelled as estimates.
            </p>
          </div>
        </Container>
      </section>

      <section className="py-12 sm:py-16">
        <Container>
          {studies.length > 0 ? (
            <div className="space-y-12">
              {studies.map((study) => (
                <CaseStudyBand key={study.id} study={study} />
              ))}
            </div>
          ) : (
            <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
              Our first case studies are on the way.
            </p>
          )}
        </Container>
      </section>

      <section className="border-t border-border py-12 sm:py-16">
        <Container className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">Plan your campaign</h2>
            <p className="text-muted-foreground">Pick your city and dates, and see the price before you book.</p>
          </div>
          <Button asChild size="lg">
            <Link href="/start-campaign">Start a campaign</Link>
          </Button>
        </Container>
      </section>
    </div>
  )
}
