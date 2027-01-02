import { Button, Card, Divided, Icon, IconButton, Notice, Row, SkeletonRows, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { createInFlightGuard, mayHaveDefaultView, readListFilters, sameFilters, type SavedViewDto } from "@workspace/ops-contracts"
import { useRef, useState } from "react"
import { Pressable, Switch, View } from "react-native"

import { Field, Label } from "@/components/ui"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import type { ListView } from "@/lib/use-list-view"

const NAME_MAX = 60
const SHARED_DEFAULT = "Drivers and advertisers share one default, so setting one here clears it for the other."

/** The view that is exactly what the list shows now. */
export const openView = (list: ListView) => list.views.items.find((view) => sameFilters(readListFilters(list.key, view.query).filters, list.filters))

/** Your own saved filters: open one, save the ones chosen now, rename, delete, or pick the one the list opens with. */
export function SavedViewsSheet({ list, visible, onClose }: { list: ListView; visible: boolean; onClose: () => void }) {
  const ui = useUi()
  const client = useOpsClient()
  const { views } = list
  const mayHaveDefault = mayHaveDefaultView(list.key)
  /** The form: a view being changed, or a new one. Null shows the list. */
  const [form, setForm] = useState<SavedViewDto | "new" | null>(null)
  const [name, setName] = useState("")
  const [isDefault, setIsDefault] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A second tap lands before `busy` re-renders.
  const guard = useRef(createInFlightGuard()).current

  const show = (next: SavedViewDto | "new" | null) => {
    setForm(next)
    setName(next === null || next === "new" ? "" : next.name)
    setIsDefault(next !== null && next !== "new" && next.isDefault)
    setDeleting(false)
    setError(null)
  }
  const close = () => {
    if (busy) return
    onClose()
    show(null)
  }

  const send = async (work: () => Promise<(items: SavedViewDto[]) => SavedViewDto[]>) => {
    if (!guard.tryStart()) return
    setBusy(true)
    setError(null)
    // A change of default must not replace the list being looked at.
    list.stay()
    try {
      views.changed(await work())
      show(null)
    } catch (e) {
      setError(formatOpsError(e, API_URL))
      views.changed()
    } finally {
      guard.finish()
      setBusy(false)
    }
  }
  /** One default a list, and names in order, as the API answers. */
  const put = (saved: SavedViewDto) => (items: SavedViewDto[]) =>
    [...items.filter((view) => view.id !== saved.id).map((view) => (saved.isDefault ? { ...view, isDefault: false } : view)), saved].sort((a, b) =>
      a.name.localeCompare(b.name),
    )
  const submit = () =>
    void send(async () => {
      const wanted = { name: name.trim(), isDefault }
      return put(
        form === "new"
          ? await client.savedViews.create({ page: list.key, query: list.filters, ...wanted })
          : await client.savedViews.update((form as SavedViewDto).id, mayHaveDefault ? wanted : { name: wanted.name }),
      )
    })
  const remove = (view: SavedViewDto) =>
    void send(async () => {
      await client.savedViews.delete(view.id)
      return (items) => items.filter((item) => item.id !== view.id)
    })

  const problem = error ? <Notice title="That wasn't saved" detail={error} /> : null

  if (form !== null && form !== "new" && deleting) {
    return (
      <Sheet
        visible={visible}
        onClose={close}
        title={`Delete "${form.name}"?`}
        footer={
          <>
            <Button kind="danger" label="Delete this view" loading={busy} onPress={() => remove(form)} />
            <Button kind="text" label="Keep" disabled={busy} onPress={() => setDeleting(false)} />
          </>
        }
      >
        <Text style={{ ...typeScale.body, color: ui.muted }}>Only the saved filters go. Nothing in the list changes.</Text>
        {error ? <Notice title="That wasn't deleted" detail={error} /> : null}
      </Sheet>
    )
  }

  if (form !== null) {
    return (
      <Sheet
        visible={visible}
        onClose={close}
        title={form === "new" ? "Save these filters" : "Change this view"}
        footer={
          <>
            <Button label={form === "new" ? "Save view" : "Save"} loading={busy} disabled={!name.trim()} onPress={submit} />
            {form === "new" ? null : <Button kind="dangerSoft" label="Delete" disabled={busy} onPress={() => setDeleting(true)} />}
            <Button kind="text" label="Back" disabled={busy} onPress={() => show(null)} />
          </>
        }
      >
        <View>
          <Label>Name</Label>
          <Field
            value={name}
            onChangeText={setName}
            maxLength={NAME_MAX}
            placeholder="Westlands to review"
            accessibilityLabel="Name of the view"
            autoCapitalize="sentences"
            editable={!busy}
            error={error !== null}
          />
        </View>
        {mayHaveDefault ? (
          <Card flush>
            <Row
              title="Open this list with these filters"
              detail={list.key === "users" ? SHARED_DEFAULT : undefined}
              trailing={<Switch value={isDefault} onValueChange={setIsDefault} disabled={busy} accessibilityLabel="Open this list with these filters" />}
            />
          </Card>
        ) : null}
        {problem}
      </Sheet>
    )
  }

  const current = openView(list)
  return (
    <Sheet
      visible={visible}
      onClose={close}
      title="Your views"
      footer={<Button label="Save these filters" disabled={!list.filtered} onPress={() => show("new")} />}
    >
      {views.loading ? (
        <Card flush>
          <SkeletonRows count={2} />
        </Card>
      ) : views.failed ? (
        <Notice title="Couldn't load your views" detail="Tap to try again." onPress={views.retry} />
      ) : views.items.length === 0 ? null : (
        <Card flush>
          <Divided>
            {views.items.map((view) => {
              const selected = view.id === current?.id
              return (
                // Side by side, not one in the other: a screen reader can't reach a button inside a button.
                <View key={view.id} style={{ flexDirection: "row", alignItems: "center", paddingRight: 8 }}>
                  <Pressable
                    onPress={() => {
                      list.open(view.query)
                      close()
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={({ pressed }) => ({
                      flex: 1,
                      minWidth: 0,
                      minHeight: 52,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      backgroundColor: pressed ? ui.hairline : undefined,
                    })}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ ...typeScale.row, fontWeight: selected ? "700" : "500" }}>{view.name}</Text>
                      {mayHaveDefault && view.isDefault ? <Text style={{ ...typeScale.meta, color: ui.muted }}>Opens by itself</Text> : null}
                    </View>
                    {selected ? <Icon name="check" size={18} /> : null}
                  </Pressable>
                  <IconButton icon="edit-2" label={`Change ${view.name}`} onPress={() => show(view)} />
                </View>
              )
            })}
          </Divided>
        </Card>
      )}
      <Text style={{ ...typeScale.meta, color: ui.muted }}>
        {list.filtered
          ? "Only you can see your views. Opening one shows today's results."
          : "Choose a filter or search first, then save it here. Only you can see your views."}
        {mayHaveDefault ? "" : " This list always opens with every report."}
      </Text>
    </Sheet>
  )
}
