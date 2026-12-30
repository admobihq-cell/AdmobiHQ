import type { ReactElement } from "react"

import type { CompanySeller } from "@workspace/ops-contracts"

import { latin1 } from "@/lib/pdf/latin1"
import {
  BrandHeader,
  BrandPage,
  HAIRLINE,
  INK,
  LABEL,
  MUTED,
  TABLE_CELL,
  TABLE_HEAD_CELL,
} from "@/lib/pdf/primitives/brand"

export type ExportField = { label: string; value: string }

export type ExportBlock =
  | { kind: "fields"; items: ExportField[] }
  | { kind: "table"; caption?: string; headers: string[]; rows: string[][]; empty?: string }
  | { kind: "text"; text: string }
  /** Stacked titled entries — the processing notice's data categories. */
  | { kind: "entries"; items: { title: string; lines: ExportField[] }[] }

export type ExportSection = { title: string; intro?: string; blocks: ExportBlock[] }

export type PersonalDataExportPdfProps = {
  company: CompanySeller
  subtitle: string
  preparedFor: ExportField[]
  sections: ExportSection[]
  footnote: string
}

function Fields({ items }: { items: ExportField[] }): ReactElement {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", width: "100%" }}>
      {items.map((item, i) => (
        <div key={i} style={{ display: "flex", flexDirection: "column", width: "50%", paddingRight: 16, marginBottom: 12 }}>
          <span style={{ ...LABEL, color: MUTED, marginBottom: 4 }}>{latin1(item.label)}</span>
          <span style={{ fontWeight: 700 }}>{item.value === "" ? "—" : latin1(item.value)}</span>
        </div>
      ))}
    </div>
  )
}

function Table({ block }: { block: Extract<ExportBlock, { kind: "table" }> }): ReactElement {
  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100%", marginBottom: 14 }}>
      {block.caption ? (
        <span style={{ ...LABEL, color: MUTED, marginBottom: 8 }}>{latin1(block.caption)}</span>
      ) : null}
      {block.rows.length === 0 ? (
        <span style={{ color: MUTED, paddingBottom: 6 }}>{latin1(block.empty ?? "Nothing on record.")}</span>
      ) : (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {block.headers.map((header, j) => (
                <th key={j} style={{ ...TABLE_HEAD_CELL, textAlign: "left" }}>
                  {latin1(header)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, i) => (
              <tr key={i} style={{ breakInside: "avoid" }}>
                {row.map((cell, j) => (
                  <td key={j} style={{ ...TABLE_CELL, fontWeight: j === 0 ? 700 : 400 }}>
                    {cell === "" ? "—" : latin1(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function Entries({ items }: { items: { title: string; lines: ExportField[] }[] }): ReactElement {
  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
      {items.map((entry, i) => (
        <div
          key={i}
          style={{
            display: "flex",
            flexDirection: "column",
            paddingBottom: 12,
            marginBottom: 12,
            borderBottom: `1px solid ${HAIRLINE}`,
            breakInside: "avoid",
          }}
        >
          <span style={{ fontWeight: 700, fontSize: 11.5, marginBottom: 6 }}>{latin1(entry.title)}</span>
          {entry.lines.map((line, j) => (
            <div key={j} style={{ display: "flex", marginTop: 3, lineHeight: 1.5 }}>
              <span style={{ ...LABEL, color: MUTED, width: 90, flexShrink: 0, paddingTop: 2 }}>{latin1(line.label)}</span>
              <span style={{ flex: 1 }}>{latin1(line.value)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/**
 * The personal data export (DPA 2019 s.26 right of access) a user downloads
 * from Settings → Your data. Invoice letterhead, but laid out as numbered
 * sections of fields and tables rather than one money table.
 *
 * Every string goes through latin1() here, in one place: the PDF font is
 * Latin-1 only and one emoji in a campaign name would otherwise throw.
 */
export function PersonalDataExportPdf({ company, subtitle, preparedFor, sections, footnote }: PersonalDataExportPdfProps): ReactElement {
  return (
    <BrandPage>
      <BrandHeader company={company} title="Your data" subtitle={latin1(subtitle)} />

      <span style={{ ...LABEL, marginBottom: 10 }}>Prepared for</span>
      <Fields items={preparedFor} />

      {sections.map((section, i) => (
        <div key={i} style={{ display: "flex", flexDirection: "column", width: "100%", marginTop: 18 }}>
          <div
            style={{
              display: "flex",
              alignItems: "baseline",
              backgroundColor: INK,
              color: "#ffffff",
              borderRadius: 4,
              padding: "8px 12px",
              marginBottom: 12,
            }}
          >
            <span style={{ fontSize: 10, fontWeight: 700, color: "rgba(255,255,255,0.6)", marginRight: 10 }}>
              {String(i + 1).padStart(2, "0")}
            </span>
            <span style={{ fontSize: 13, fontWeight: 800, color: "#ffffff" }}>{latin1(section.title)}</span>
          </div>
          {section.intro ? (
            <span style={{ color: MUTED, lineHeight: 1.5, marginBottom: 12 }}>{latin1(section.intro)}</span>
          ) : null}
          {section.blocks.map((block, j) => {
            switch (block.kind) {
              case "fields":
                return <Fields key={j} items={block.items} />
              case "table":
                return <Table key={j} block={block} />
              case "entries":
                return <Entries key={j} items={block.items} />
              case "text":
                return (
                  <span key={j} style={{ lineHeight: 1.5, marginBottom: 10 }}>
                    {latin1(block.text)}
                  </span>
                )
            }
          })}
        </div>
      ))}

      <span style={{ fontSize: 9, color: MUTED, marginTop: 20, lineHeight: 1.5 }}>{latin1(footnote)}</span>
    </BrandPage>
  )
}
