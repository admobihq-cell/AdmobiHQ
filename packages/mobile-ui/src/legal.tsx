import type { ReactNode } from "react"
import { Linking, View } from "react-native"

import { Card } from "./surfaces"
import { Text } from "./text"
import { useUi } from "./theme"
import { type } from "./tokens"

type Entry = { term: string; text: string }

/** Shaped like `LegalDocument` in ops-contracts, so this kit needs no dependency on it. */
export type LegalText = {
  title: string
  intro: string
  sections: {
    heading: string
    blocks: (
      | { kind: "text"; text: string }
      | { kind: "list"; items: Entry[] }
      | { kind: "groups"; items: { title: string; note: string; entries: Entry[] }[] }
      | { kind: "table"; columns: string[]; rows: string[][] }
    )[]
  }[]
}

/** A legal document, readable offline. Tables become cards: three columns don't fit a phone. */
export function LegalView({
  document,
  parts,
}: {
  document: LegalText
  /** Splits a paragraph into plain and tappable pieces. */
  parts: (text: string) => { text: string; href?: string }[]
}) {
  const ui = useUi()
  const Body = ({ children }: { children: string }) => (
    <Text style={{ ...type.body, color: ui.muted }}>
      {parts(children).map((part, i) =>
        part.href ? (
          <Text
            key={i}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(part.href!)}
            style={{ color: ui.text, fontWeight: "600", textDecorationLine: "underline" }}
          >
            {part.text}
          </Text>
        ) : (
          part.text
        ),
      )}
    </Text>
  )
  const Labelled = ({ term, children }: { term: string; children: ReactNode }) => (
    <View style={{ gap: 1 }}>
      <Text style={type.label}>{term}</Text>
      <Text style={{ ...type.body, fontSize: 14, lineHeight: 20, color: ui.muted }}>{children}</Text>
    </View>
  )

  return (
    <View style={{ gap: 26 }}>
      <Text style={{ ...type.body, color: ui.muted }}>{document.intro}</Text>
      {document.sections.map((section) => (
        <View key={section.heading} style={{ gap: 10 }}>
          <Text style={type.section} accessibilityRole="header">
            {section.heading}
          </Text>
          {section.blocks.map((block, i) => {
            if (block.kind === "text") return <Body key={i}>{block.text}</Body>
            if (block.kind === "list") {
              return block.items.map((item) => (
                <Labelled key={item.term} term={item.term}>
                  {item.text}
                </Labelled>
              ))
            }
            if (block.kind === "groups") {
              return block.items.map((item) => (
                <Card key={item.title}>
                  <View>
                    <Text style={type.card}>{item.title}</Text>
                    <Text style={{ ...type.meta, color: ui.muted }}>{item.note}</Text>
                  </View>
                  {item.entries.map((entry) => (
                    <Labelled key={entry.term} term={entry.term}>
                      {entry.text}
                    </Labelled>
                  ))}
                </Card>
              ))
            }
            return block.rows.map((row) => (
              <Card key={row[0]}>
                <Text style={type.card}>{row[0]}</Text>
                {block.columns.slice(1).map((column, c) => (
                  <Labelled key={column} term={column}>
                    {row[c + 1]}
                  </Labelled>
                ))}
              </Card>
            ))
          })}
        </View>
      ))}
    </View>
  )
}
