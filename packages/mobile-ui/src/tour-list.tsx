import { useState, type ReactNode } from "react"
import { View } from "react-native"

import { Button } from "./controls"
import { Card, Divided, EmptyState, Row } from "./surfaces"
import { SkeletonRows } from "./skeleton"
import { Text } from "./text"
import { type } from "./tokens"
import { useTour } from "./tour"
import { searchChapters, type TourChapter } from "./tour-model"

function Chapters({ title, items, onPlay }: { title: string; items: TourChapter[]; onPlay: (chapter: TourChapter) => void }) {
  if (items.length === 0) return null
  return (
    <View style={{ gap: 8 }}>
      <Text style={type.section} accessibilityRole="header">
        {title}
      </Text>
      <Card flush>
        <Divided>
          {items.map((chapter) => (
            <Row key={chapter.key} title={chapter.title} detail={chapter.summary} onPress={() => onPlay(chapter)} />
          ))}
        </Divided>
      </Card>
    </View>
  )
}

/** Every chapter of the product tour, to play whenever. Goes inside the app's own `Screen`. */
export function TourList({
  loading,
  searchField,
  onIntro,
  help,
}: {
  /** Which chapters they get isn't known yet. */
  loading: boolean
  /** The app's own search field. */
  searchField: (value: string, onChange: (value: string) => void) => ReactNode
  /** Shows the slides from the first time the app was opened. */
  onIntro: () => void
  /** Where to go when no chapter matches. */
  help?: { label: string; onPress: () => void }
}) {
  const { chapters, play } = useTour()
  const [search, setSearch] = useState("")
  const found = loading ? [] : searchChapters(chapters, search)
  const first = found.filter((c) => c.firstRun)
  return (
    <>
      {searchField(search, setSearch)}
      {loading ? (
        <Card flush>
          <SkeletonRows count={6} />
        </Card>
      ) : found.length === 0 ? (
        <Card>
          <EmptyState
            icon="search"
            title="Nothing matches"
            detail={help ? "Try another word, or ask our team." : "Try another word."}
            action={help}
          />
        </Card>
      ) : null}
      <Chapters title="Start here" items={first} onPlay={(c) => play([c])} />
      {first.length > 1 && !search.trim() ? (
        <Button kind="secondary" icon="play-circle" label="Play these from the start" onPress={() => play(first)} />
      ) : null}
      <Chapters title="How do I…" items={found.filter((c) => !c.firstRun)} onPlay={(c) => play([c])} />
      {search.trim() ? null : (
        <Card flush>
          <Row icon="image" title="Watch the introduction" detail="The slides from when you first opened the app" onPress={onIntro} />
        </Card>
      )}
    </>
  )
}
