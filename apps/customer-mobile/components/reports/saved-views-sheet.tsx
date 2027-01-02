import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { Alert, Switch, View } from "react-native"
import { Button, Card, Divided, EmptyState, IconButton, LoadError, Row, Sheet, SkeletonRows, Text, type, useUi } from "@workspace/mobile-ui"
import { MAX_SAVED_VIEWS_PER_PAGE, type ListFilters, type SavedViewDto } from "@workspace/ops-contracts"

import { Field } from "@/components/ui/field"
import type { useSavedViews } from "@/lib/use-saved-views"

type Saved = ReturnType<typeof useSavedViews>

/** Your saved Reports filters: open one, save what's on screen, or rename, delete and choose the one that opens by itself. */
export function SavedViewsSheet({
  saved,
  shown,
  isOpen,
  onOpen,
  onClose,
}: {
  saved: Saved
  /** What is on screen now. Null while it's still being checked. */
  shown: ListFilters | null
  isOpen: (view: SavedViewDto) => boolean
  onOpen: (view: SavedViewDto) => void
  onClose: () => void
}) {
  const ui = useUi()
  const [editing, setEditing] = useState<SavedViewDto | "new" | null>(null)
  const full = saved.views.length >= MAX_SAVED_VIEWS_PER_PAGE

  if (editing) {
    return <ViewForm saved={saved} view={editing === "new" ? null : editing} shown={shown} onBack={() => setEditing(null)} />
  }
  return (
    <Sheet
      visible
      onClose={onClose}
      title="Saved views"
      footer={
        <Button icon="bookmark" label="Save what's on screen" disabled={!shown || full || saved.loading || saved.failed} onPress={() => setEditing("new")} />
      }
    >
      {saved.failed ? (
        <LoadError message="We couldn't load your views. Check your connection." onRetry={saved.retry} />
      ) : saved.loading ? (
        <Card flush>
          <SkeletonRows count={2} />
        </Card>
      ) : saved.views.length === 0 ? (
        <Card>
          <EmptyState icon="bookmark" title="No saved views yet" detail="Choose a tab, period and filters, then save them to open them again in one tap." />
        </Card>
      ) : (
        <>
          <Card flush>
            <Divided>
              {saved.views.map((view) => (
                <View key={view.id} style={{ flexDirection: "row", alignItems: "center", paddingRight: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Row
                      title={view.name}
                      detail={[isOpen(view) ? "Open now" : null, view.isDefault ? "Opens by itself" : null].filter(Boolean).join(" · ") || undefined}
                      trailing={<View />}
                      onPress={() => onOpen(view)}
                    />
                  </View>
                  <IconButton icon="edit-2" label={`Change ${view.name}`} size={44} onPress={() => setEditing(view)} />
                </View>
              ))}
            </Divided>
          </Card>
          <Text style={{ ...type.meta, color: ui.muted }}>
            {full ? `You have ${MAX_SAVED_VIEWS_PER_PAGE} views, the most you can keep. Delete one to save another.` : "Only you can see your views."}
          </Text>
        </>
      )}
    </Sheet>
  )
}

function ViewForm({ saved, view, shown, onBack }: { saved: Saved; view: SavedViewDto | null; shown: ListFilters | null; onBack: () => void }) {
  const ui = useUi()
  const [name, setName] = useState(view?.name ?? "")
  const [isDefault, setIsDefault] = useState(view?.isDefault ?? false)
  const save = useMutation({
    mutationFn: () => {
      const input = { name: name.trim(), isDefault }
      return view ? saved.change(view, input) : saved.save({ ...input, query: shown ?? {} })
    },
    onSuccess: onBack,
  })
  const remove = useMutation({ mutationFn: () => saved.remove(view!), onSuccess: onBack })
  const busy = save.isPending || remove.isPending
  const problem = save.error ?? remove.error
  const changed = !view || name.trim() !== view.name || isDefault !== view.isDefault

  return (
    <Sheet
      visible
      onClose={() => {
        if (!busy) onBack()
      }}
      title={view ? "Change view" : "Save this view"}
      footer={
        <>
          <Button sends label="Save view" disabled={!name.trim() || !changed || remove.isPending} loading={save.isPending} onPress={() => save.mutate()} />
          {view ? (
            <Button
              sends
              kind="dangerSoft"
              label="Delete view"
              disabled={save.isPending}
              loading={remove.isPending}
              onPress={() =>
                Alert.alert(`Delete ${view.name}?`, "Your reports stay as they are.", [
                  { text: "Keep it", style: "cancel" },
                  { text: "Delete", style: "destructive", onPress: () => remove.mutate() },
                ])
              }
            />
          ) : null}
        </>
      }
    >
      {problem ? <LoadError message={problem.message} /> : null}
      <Field label="Name" value={name} onChangeText={setName} maxLength={60} placeholder="Westlands, last 7 days" editable={!busy} />
      <Card flush>
        <Row
          title="Open by itself"
          detail="Reports starts with this view"
          trailing={
            <Switch
              accessibilityLabel="Open by itself when I go to Reports"
              disabled={busy}
              value={isDefault}
              onValueChange={setIsDefault}
              trackColor={{ true: ui.good, false: ui.border }}
              thumbColor={ui.card}
              ios_backgroundColor={ui.border}
            />
          }
        />
      </Card>
    </Sheet>
  )
}
