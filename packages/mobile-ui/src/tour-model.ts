/** The parts of the product tour that don't draw anything. */

export type TourStep = {
  title: string
  description: string
  /** The page the step is about. The tour opens it first. Must be a path with no parameters. */
  route?: string
  /** `TourTarget` id to light up, or several to try in order. Without one, or if it never shows, the card stands alone. */
  target?: string | string[]
  /** Permission the step's page or control needs. Without it the step is left out. */
  needs?: string
}

export type TourChapter = {
  key: string
  title: string
  summary: string
  /** Part of the tour that plays once by itself. The rest wait in the chapter list. */
  firstRun?: boolean
  /** Permission the whole chapter needs. */
  needs?: string
  steps: TourStep[]
}

export type Rect = { x: number; y: number; width: number; height: number }

/** What this person can follow: steps they lack the permission for go, and so do chapters left empty. */
export function chaptersFor(chapters: TourChapter[], can: (permission: string) => boolean): TourChapter[] {
  const allowed = (needs?: string) => !needs || can(needs)
  return chapters
    .filter((chapter) => allowed(chapter.needs))
    .map((chapter) => ({ ...chapter, steps: chapter.steps.filter((step) => allowed(step.needs)) }))
    .filter((chapter) => chapter.steps.length > 0)
}

/** Every word typed has to appear somewhere in the chapter, including its steps, as on the web. */
export function searchChapters(chapters: TourChapter[], search: string): TourChapter[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  return chapters.filter((chapter) => {
    const text = [chapter.title, chapter.summary, ...chapter.steps.flatMap((s) => [s.title, s.description])].join(" ").toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

/**
 * Which end of the screen the card fits without covering what it describes. `null` when neither
 * does, or the target is past the bottom and has to be scrolled to first. `card` is the card's height with its margins, `top` and `bottom` the safe area.
 */
export function cardEnd(rect: Rect, screen: { height: number; top: number; bottom: number }, card: number): "top" | "bottom" | null {
  if (rect.y + rect.height <= screen.height - screen.bottom - card) return "bottom"
  if (rect.y >= screen.top + card && rect.y + rect.height <= screen.height) return "top"
  return null
}
