import { Chip, Notice } from "@workspace/mobile-ui"
import { droppedFiltersNote, filterLabels, filterOptions, filterValueLabel, OPS_LISTS } from "@workspace/ops-contracts"
import { useState, type ReactNode } from "react"

import { FilterMenus, type FilterMenu } from "@/components/app/filter-menus"
import { openView, SavedViewsSheet } from "@/components/app/saved-views-sheet"
import { budgetLabel, sentence } from "@/lib/sentence"
import type { ListView } from "@/lib/use-list-view"

/** Chips are short: a long view name would push the filters off the screen. */
const short = (text: string) => (text.length > 24 ? `${text.slice(0, 23).trimEnd()}…` : text)
const valueLabel = (name: string, value: string) => (name === "budget" ? budgetLabel(value) : sentence(filterValueLabel(name, value)))

/**
 * Saved views, then a menu for each of the list's filters. Every filter in force shows here, in `lead` or in a
 * tag: a saved view can hold one the screen has no menu for, and a hidden filter reads as "nothing waiting".
 */
export function ListFilterBar({
  list,
  lead,
  chips = {},
  menus = true,
  children,
}: {
  list: ListView
  /** The screen's main filter, such as a status: the first dropdown in the row. */
  lead?: FilterMenu
  /** Filters the screen shows itself, such as in `lead`, with the values it covers. */
  chips?: Record<string, readonly string[]>
  /** False when the rows on screen aren't a filtered list. */
  menus?: boolean
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const names = menus ? Object.keys(OPS_LISTS[list.key].filters).filter((name) => name !== "search" && !(name in list.fixed)) : []
  const withMenu = names.filter((name) => !(name in chips) && OPS_LISTS[list.key].filters[name])
  const value = (name: string) => list.filters[name] ?? null
  /** Set by a saved view, with no menu or chip of their own. */
  const tags = names.filter((name) => value(name) !== null && !withMenu.includes(name) && !chips[name]?.includes(value(name)!))
  /** The order hides nothing, so clearing leaves it alone. */
  const set = [...withMenu.filter((name) => name !== "sort" && value(name) !== null), ...tags]
  const current = menus ? openView(list) : undefined
  const dropped = droppedFiltersNote(list.dropped)
  const off: Record<string, null> = Object.fromEntries(set.map((name) => [name, null]))

  return (
    <>
      <FilterMenus
        lead={lead}
        before={
          <>
            <Chip menu label={current ? `View: ${short(current.name)}` : "Views"} selected={current !== undefined} onPress={() => setOpen(true)} />
            {tags.map((name) => (
              <Chip
                key={name}
                selected
                label={`${filterLabels(name).name}${OPS_LISTS[list.key].filters[name] || name === "actor_email" ? `: ${short(valueLabel(name, value(name)!))}` : ""} ×`}
                onPress={() => list.change({ [name]: null })}
              />
            ))}
          </>
        }
        menus={withMenu.map((name) => ({
          label: filterLabels(name).name,
          all: name === "sort" ? filterLabels(name).all : name === "period" ? "Any time" : undefined,
          options: filterOptions(list.key, name, list.filters[name]).map((option) => ({ value: option.value, label: valueLabel(name, option.value) })),
          value: value(name),
          onChange: (next) => list.change({ [name]: next }),
        }))}
      >
        {children}
        {set.length > 1 ? <Chip label="Clear these" onPress={() => list.change(off)} /> : null}
      </FilterMenus>
      {dropped ? <Notice tone="review" title="Some filters were left out" detail={dropped} /> : null}
      <SavedViewsSheet list={list} visible={open} onClose={() => setOpen(false)} />
    </>
  )
}
