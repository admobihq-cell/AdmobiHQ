import { Fragment } from "react"

import { legalTextParts, type LegalBlock, type LegalDocument } from "@workspace/ops-contracts/legal"

import { Container } from "@/components/landing/container"
import { GridBackground } from "@/components/landing/grid-background"

function slugify(heading: string): string {
  return heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")
}

function LinkedText({ children }: { children: string }) {
  return legalTextParts(children).map((part, i) =>
    part.href ? (
      <a
        key={i}
        href={part.href}
        className="font-medium text-foreground underline underline-offset-4"
        {...(part.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
      >
        {part.text}
      </a>
    ) : (
      part.text
    ),
  )
}

function Block({ block }: { block: LegalBlock }) {
  switch (block.kind) {
    case "text":
      return (
        <p>
          <LinkedText>{block.text}</LinkedText>
        </p>
      )
    case "list":
      return (
        <ul className="list-disc space-y-1.5 pl-5">
          {block.items.map((item) => (
            <li key={item.term}>
              <span className="font-medium text-foreground">{item.term}</span> —{" "}
              <LinkedText>{item.text}</LinkedText>
            </li>
          ))}
        </ul>
      )
    case "groups":
      return (
        <div className="space-y-6">
          {block.items.map((item) => (
            <div key={item.title} className="space-y-2 border-l-2 border-border pl-4">
              <p className="font-semibold text-foreground">
                {item.title}{" "}
                <span className="text-xs font-normal text-muted-foreground">· {item.note}</span>
              </p>
              <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[8rem_1fr]">
                {item.entries.map((entry) => (
                  <Fragment key={entry.term}>
                    <dt className="font-medium text-foreground">{entry.term}</dt>
                    <dd>{entry.text}</dd>
                  </Fragment>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-foreground">
                {block.columns.map((column) => (
                  <th key={column} className="py-2 pr-4 font-semibold">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row[0]} className="border-b border-border/60 align-top">
                  {row.map((cell, i) => (
                    <td key={i} className={i === 0 ? "py-2 pr-4 font-medium text-foreground" : "py-2 pr-4"}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

/** One of the shared legal documents. The text itself lives in ops-contracts, which the apps read too. */
export function LegalPage({ document }: { document: LegalDocument }) {
  const { title, intro, sections } = document
  return (
    <div className="relative border-b border-border py-12 sm:py-20">
      <GridBackground />

      <Container className="flex max-w-4xl items-start gap-10">
        <nav className="sticky top-24 hidden w-48 shrink-0 lg:block">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            On this page
          </p>
          <ul className="mt-3 space-y-2 border-l border-border pl-3">
            {sections.map(({ heading }) => (
              <li key={heading}>
                <a
                  href={`#${slugify(heading)}`}
                  className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                >
                  {heading}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-[2rem]">
            {title}
          </h1>
          <p className="text-muted-foreground mt-4 text-base leading-relaxed">{intro}</p>
          <div className="mt-10 space-y-8">
            {sections.map(({ heading, blocks }) => (
              <section key={heading} id={slugify(heading)} className="scroll-mt-24">
                <h2 className="text-lg font-semibold text-foreground">{heading}</h2>
                <div className="text-muted-foreground mt-2 space-y-4 text-sm leading-relaxed sm:text-base">
                  {blocks.map((block, i) => (
                    <Block key={i} block={block} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </Container>
    </div>
  )
}
