import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Button, Card, EmptyState, LoadError, Notice, Sheet, SkeletonRows, Text, radii, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OPS_PICTURE_ALT_MAX, OPS_PICTURE_NAME_MAX, createInFlightGuard, pictureNameFromFile, pictureSaveProblem, removePictureNote, withinPictureLimit, type OpsPictureDto, type PickedPicture } from "@workspace/ops-contracts"
import { Image } from "expo-image"
import * as ImagePicker from "expo-image-picker"
import { useMemo, useState } from "react"
import { Pressable, View } from "react-native"

import { Field, Label } from "@/components/ui"
import { SearchBox } from "@/components/ui/search-box"
import { ANNOUNCEMENT_IMAGE_ASPECT, isAnnouncementImageCropAvailable, prepareAnnouncementImage } from "@/lib/announcement-image"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { useSearch } from "@/lib/use-search"

const PICTURES_KEY = ["ops-pictures"] as const
/** Counted with `queryClient.isMutating`: a sheet stays open while a picture is being saved. */
const PICTURE_SAVE = { mutationKey: ["ops-picture-save"] } as const

/** The library's pictures, newest first. */
export function usePictures(search: string, enabled = true) {
  const client = useOpsClient()
  return useInfiniteQuery({
    queryKey: [...PICTURES_KEY, search],
    queryFn: ({ pageParam }) => client.pictures.list({ page: pageParam, search: search || undefined }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
    enabled,
  })
}

/** Adds a picture (`null`), or changes one's name and description. It brings its own buttons, to fit inside any sheet. */
function PictureForm({ picture, onSaved, onCancel, cancelLabel = "Cancel" }: { picture: OpsPictureDto | null; onSaved: (saved: OpsPictureDto) => void; onCancel: () => void; cancelLabel?: string }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  const [file, setFile] = useState<string | null>(null)
  const [name, setName] = useState(picture?.name ?? "")
  const [alt, setAlt] = useState(picture?.alt ?? "")
  const [cropping, setCropping] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const save = useMutation({
    ...PICTURE_SAVE,
    // Offline it fails at once, instead of waiting in a sheet that can't be closed.
    networkMode: "always",
    mutationFn: () => {
      const words = { name: name.trim(), alt: alt.trim() }
      return withinPictureLimit(picture ? client.pictures.update(picture.id, words) : client.pictures.upload({ uri: file!, name: "picture.jpg", type: "image/jpeg" }, words))
    },
    onError: (error) => setProblem(pictureSaveProblem(error, formatOpsError(error, API_URL))),
    onSettled: () => {
      guard.finish()
      void queryClient.invalidateQueries({ queryKey: PICTURES_KEY })
    },
  })
  const busy = cropping || save.isPending

  async function pick() {
    setProblem(null)
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) return setProblem("Allow access to your photos in Settings to add a picture.")
    // An older build has no cropper of its own, so the phone's editor does it.
    const canCrop = isAnnouncementImageCropAvailable()
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: canCrop ? 1 : 0.85, allowsEditing: !canCrop, aspect: canCrop ? undefined : [2, 1] })
    const asset = result.canceled ? null : result.assets[0]
    if (!asset) return
    setCropping(true)
    try {
      setFile((await prepareAnnouncementImage(asset)).uri)
      // Photos straight from a phone's camera have names like IMG_1234, which help nobody.
      const given = pictureNameFromFile(asset.fileName ?? "")
      setName((now) => now || (/^(img|dsc|pxl|image)?[\s\d]*$/i.test(given) ? "" : given))
    } catch {
      setProblem("We couldn't use that picture. Try another one.")
    } finally {
      setCropping(false)
    }
  }

  const submit = () => {
    const found = !picture && !file ? "Choose a picture first." : !name.trim() ? "Give the picture a name." : !alt.trim() ? "Say what the picture shows." : null
    setProblem(found)
    if (!found && !busy && guard.tryStart()) save.mutate(undefined, { onSuccess: onSaved }) // Not called once this is gone.
  }

  const shown = file ?? picture?.url
  return (
    <View style={{ gap: 14 }}>
      {shown ? (
        <Image source={{ uri: shown }} accessibilityLabel={alt || "The picture you chose"} contentFit="cover" style={{ width: "100%", aspectRatio: ANNOUNCEMENT_IMAGE_ASPECT, borderRadius: radii.card, backgroundColor: ui.fill }} />
      ) : null}
      {picture ? null : (
        <View style={{ gap: 6 }}>
          <Button kind="secondary" icon="image" label={file ? "Choose another" : "Choose from your photos"} loading={cropping} disabled={busy} onPress={() => void pick()} />
          <Text style={{ ...typeScale.meta, color: ui.muted }}>Cut to twice as wide as it is tall.</Text>
        </View>
      )}
      <View>
        <Label>Name</Label>
        <Field value={name} onChangeText={setName} placeholder="Jamhuri Day flag" accessibilityLabel="Name" maxLength={OPS_PICTURE_NAME_MAX} editable={!busy} />
      </View>
      <View style={{ gap: 6 }}>
        <View>
          <Label>What it shows</Label>
          <Field value={alt} onChangeText={setAlt} placeholder="The Kenyan flag over Nairobi at sunrise" accessibilityLabel="What it shows" maxLength={OPS_PICTURE_ALT_MAX} multiline editable={!busy} />
        </View>
        <Text style={{ ...typeScale.meta, color: ui.muted }}>For people who can&apos;t see it, and for inboxes that hide pictures.</Text>
      </View>
      {problem ? <Notice title={problem} /> : null}
      <Button label={picture ? "Save changes" : "Add picture"} loading={save.isPending} disabled={busy} onPress={submit} />
      <Button kind="text" label={cancelLabel} disabled={save.isPending} onPress={onCancel} />
    </View>
  )
}

/** One picture in the library: change its words, or remove it. `"new"` adds one. */
export function PictureSheet({ picture, onClose }: { picture: OpsPictureDto | "new" | null; onClose: () => void }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  // Asked in this sheet, not a second one on top of it.
  const [asking, setAsking] = useState(false)
  const own = picture === "new" ? null : picture
  const remove = useMutation({
    mutationFn: (id: number) => client.pictures.remove(id),
    onSuccess: onClose,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: PICTURES_KEY }),
  })
  return (
    <Sheet
      visible={picture !== null}
      onClose={() => {
        if (!remove.isPending && !queryClient.isMutating(PICTURE_SAVE)) onClose()
      }}
      title={asking && own ? `Remove “${own.name}”?` : own ? "Picture" : "Add a picture"}
    >
      {picture === null ? null : asking && own ? (
        <View style={{ gap: 14 }}>
          <Text style={{ ...typeScale.body, color: ui.muted }}>{removePictureNote(own)}</Text>
          {remove.isError ? <Notice title={formatOpsError(remove.error, API_URL)} /> : null}
          <Button kind="danger" label="Remove" loading={remove.isPending} disabled={remove.isPending} onPress={() => remove.mutate(own.id)} />
          <Button kind="text" label="Back" disabled={remove.isPending} onPress={() => setAsking(false)} />
        </View>
      ) : (
        <>
          <PictureForm picture={own} onSaved={onClose} onCancel={onClose} />
          {own ? <Button kind="text" label="Remove from the library" onPress={() => setAsking(true)} /> : null}
        </>
      )}
    </Sheet>
  )
}

/** The picture of a message: chosen from the library, or added to it here. */
export function PictureField({ value, onChange, disabled }: { value: PickedPicture | null; onChange: (next: PickedPicture | null) => void; disabled?: boolean }) {
  const ui = useUi()
  const queryClient = useQueryClient()
  const [step, setStep] = useState<"library" | "add" | null>(null)
  const pick = ({ url, alt, name }: PickedPicture) => {
    onChange({ url, alt, name })
    setStep(null)
  }
  return (
    <View>
      <Label>Picture (optional)</Label>
      <View style={{ gap: 8 }}>
        {value ? (
          <>
            <Image source={{ uri: value.url }} accessibilityLabel={value.alt ?? "The picture you chose"} contentFit="cover" style={{ width: "100%", aspectRatio: ANNOUNCEMENT_IMAGE_ASPECT, borderRadius: radii.card, backgroundColor: ui.fill }} />
            <Text style={{ ...typeScale.meta, color: ui.muted }}>{value.alt ?? "No description"}</Text>
          </>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button size="medium" kind="secondary" icon="image" label={value ? "Change" : "Choose a picture"} disabled={disabled} onPress={() => setStep("library")} />
          {value ? <Button size="medium" kind="text" label="Remove" disabled={disabled} onPress={() => onChange(null)} /> : null}
        </View>
        <Text style={{ ...typeScale.meta, color: ui.muted }}>Some phones and inboxes hide pictures, so say everything in the message too.</Text>
      </View>
      <Sheet
        visible={step !== null}
        onClose={() => {
          if (!queryClient.isMutating(PICTURE_SAVE)) setStep(null)
        }}
        title={step === "add" ? "Add a picture" : "Choose a picture"}
      >
        {step === "add" ? (
          <PictureForm picture={null} onSaved={pick} onCancel={() => setStep("library")} cancelLabel="Back to the library" />
        ) : step === "library" ? (
          <PictureChoices value={value} onPick={pick} onAdd={() => setStep("add")} />
        ) : null}
      </Sheet>
    </View>
  )
}

function PictureChoices({ value, onPick, onAdd }: { value: PickedPicture | null; onPick: (picture: OpsPictureDto) => void; onAdd: () => void }) {
  const ui = useUi()
  const search = useSearch()
  const query = usePictures(search.query)
  const items = query.data?.pages.flatMap((page) => page.items) ?? []
  return (
    <View style={{ gap: 12 }}>
      <SearchBox value={search.text} onChange={search.setText} placeholder="Name or description">
        <Button size="medium" icon="plus" label="Add" onPress={onAdd} />
      </SearchBox>
      {query.isError ? <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} /> : null}
      {query.isPending ? (
        <Card flush>
          <SkeletonRows count={4} />
        </Card>
      ) : items.length === 0 && !query.isError ? (
        <EmptyState icon={search.query ? "search" : "image"} title={search.query ? "No matches" : "No pictures yet"} detail={search.query ? "Try other words." : "Add one to use it in announcements and holiday greetings."} />
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {items.map((picture) => {
            const chosen = picture.url === value?.url
            return (
              <Pressable
                key={picture.id}
                onPress={() => onPick(picture)}
                accessibilityRole="button"
                accessibilityState={{ selected: chosen }}
                accessibilityLabel={`${picture.name}. ${picture.alt}`}
                style={({ pressed }) => ({ width: "47%", flexGrow: 1, gap: 4, opacity: pressed ? 0.7 : 1 })}
              >
                <Image source={{ uri: picture.url }} contentFit="cover" style={{ width: "100%", aspectRatio: ANNOUNCEMENT_IMAGE_ASPECT, borderRadius: radii.compact, borderWidth: chosen ? 3 : 1, borderColor: chosen ? ui.text : ui.border, backgroundColor: ui.fill }} />
                <Text numberOfLines={1} style={{ ...typeScale.meta, color: ui.text }}>
                  {picture.name}
                </Text>
              </Pressable>
            )
          })}
          {/* Keeps the last picture of an odd number the size of the others. */}
          {items.length % 2 === 1 ? <View style={{ width: "47%", flexGrow: 1 }} /> : null}
        </View>
      )}
      {query.hasNextPage ? <Button kind="secondary" label="Show more" loading={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} /> : null}
    </View>
  )
}
