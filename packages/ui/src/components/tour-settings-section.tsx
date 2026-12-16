"use client"

import { useMemo, useState } from "react"
import { Play, Search, Sparkles } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { useTourReplay, type TourChapter } from "@workspace/ui/components/tour-provider"

/** Every word of the query must appear somewhere in the chapter, step text
 * included, so "refund" finds the chapter whose steps mention refunds. */
export function chapterMatches(chapter: TourChapter, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = [
    chapter.title,
    chapter.summary,
    ...chapter.steps.flatMap((step) => [step.title, step.description]),
  ]
    .join(" ")
    .toLowerCase()
  return words.every((word) => haystack.includes(word))
}

function ChapterList({
  label,
  chapters,
  onPlay,
}: {
  label: string
  chapters: TourChapter[]
  onPlay: (key: string) => void
}) {
  if (chapters.length === 0) return null
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</h3>
      <Card className="shadow-none">
        <CardContent className="divide-y divide-border p-0">
          {chapters.map((chapter) => (
            <div key={chapter.key} className="flex items-start justify-between gap-4 p-4">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">{chapter.title}</p>
                <p className="text-xs text-muted-foreground">{chapter.summary}</p>
                <p className="text-xs text-muted-foreground/70 tabular-nums">
                  {chapter.steps.length} {chapter.steps.length === 1 ? "step" : "steps"}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0 gap-1.5"
                onClick={() => onPlay(chapter.key)}
              >
                <Play className="size-3.5" />
                Play
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </section>
  )
}

export function TourSettingsSection({
  title = "Product tour",
  description = "Each chapter opens the pages it covers and walks you through the task. Search for what you want to do, or replay the welcome tour.",
}: {
  title?: string
  description?: string
}) {
  const { chapters, replay, replayAll } = useTourReplay()
  const [query, setQuery] = useState("")

  const matches = useMemo(() => chapters.filter((c) => chapterMatches(c, query)), [chapters, query])
  const mainFlow = matches.filter((c) => c.firstRun)
  const tasks = matches.filter((c) => !c.firstRun)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <Button type="button" variant="outline" size="sm" className="gap-2" onClick={replayAll}>
          <Sparkles className="size-4" />
          Play every chapter
        </Button>
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="What do you want to do? Try “refund”, “invite”, “top up”…"
          aria-label="Search the product tour"
          className="pl-9"
        />
      </div>
      {matches.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No chapter covers “{query.trim()}” yet. Try a different word, or ask Support.
        </p>
      ) : (
        <>
          <ChapterList label="Start here" chapters={mainFlow} onPlay={replay} />
          <ChapterList label="How do I…" chapters={tasks} onPlay={replay} />
        </>
      )}
    </div>
  )
}
