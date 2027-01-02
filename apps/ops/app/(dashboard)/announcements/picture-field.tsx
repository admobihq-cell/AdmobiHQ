"use client"

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Images } from "lucide-react"

import { messagePictureProblem, pictureSaveProblem, withinPictureLimit, type OpsMediaAssetDto, type PickedPicture } from "@workspace/ops-contracts"
import { formatApiError } from "@workspace/ops-api-client"

import { Button } from "@workspace/ui/components/button"
import { DialogFooter } from "@workspace/ui/components/dialog"

import { DescriptionField } from "@/components/media/media-details-dialog"
import { OpsMediaPreview } from "@/components/media/ops-media-grid"
import { OpsMediaPicker } from "@/components/media/ops-media-picker"
import { useOpsClient } from "@/lib/ops-client"
import { OPS_MEDIA_KEY } from "@/lib/use-ops-media"

import { Picture } from "./picture"

/** The picture of a message: chosen from the Media Manager, or added to it here. */
export function PictureField({ value, onChange, disabled = false }: { value: PickedPicture | null; onChange: (next: PickedPicture | null) => void; disabled?: boolean }) {
  const [choosing, setChoosing] = useState(false)

  return (
    <div role="group" aria-labelledby="picture-field-label" className="flex flex-col gap-1.5">
      <p id="picture-field-label" className="text-sm leading-none font-medium">
        Picture <span className="font-normal text-muted-foreground">(optional)</span>
      </p>
      {value ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border p-2">
          <Picture src={value.url} alt="" className="w-20 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 basis-32">
            {value.name ? <p className="truncate text-sm font-medium">{value.name}</p> : null}
            <p className="line-clamp-2 text-xs text-muted-foreground">{value.alt ?? "No description"}</p>
          </div>
          <div className="flex">
            <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setChoosing(true)}>
              Change
            </Button>
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" disabled={disabled} onClick={() => onChange(null)}>
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" className="self-start" disabled={disabled} onClick={() => setChoosing(true)}>
          <Images data-icon="inline-start" />
          Choose a picture
        </Button>
      )}
      <p className="text-xs text-muted-foreground">Some phones and inboxes hide pictures, so say everything in the message too.</p>

      {choosing ? (
        <MessagePicturePicker
          onClose={() => setChoosing(false)}
          onPicked={(picture) => {
            onChange(picture)
            setChoosing(false)
          }}
        />
      ) : null}
    </div>
  )
}

/** Choosing makes the public copy the message shows. A file without a description gets one first. */
function MessagePicturePicker({ onPicked, onClose }: { onPicked: (picture: PickedPicture) => void; onClose: () => void }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [describing, setDescribing] = useState<OpsMediaAssetDto | null>(null)
  const [alt, setAlt] = useState("")
  const use = useMutation({
    // Offline it fails at once, instead of waiting in a dialog that can't be closed.
    networkMode: "always",
    mutationFn: (file: { id: number; alt?: string }) => withinPictureLimit(client.media.messagePicture(file.id, file.alt)),
    onSuccess: onPicked,
    onSettled: () => void queryClient.invalidateQueries({ queryKey: OPS_MEDIA_KEY }),
  })
  const problem = use.isError ? (
    <p role="alert" className="text-sm text-destructive">
      {pictureSaveProblem(use.error, formatApiError(use.error))}
    </p>
  ) : null

  return (
    <OpsMediaPicker
      title={describing ? "Describe the picture" : "Choose a picture"}
      description={describing ? "You do this once. The description stays with the file." : "Messages show a copy cut to 1200 by 600, around the middle."}
      accept={[".png", ".jpg", ".jpeg"]}
      check={(asset) => {
        const why = messagePictureProblem(asset)
        return why ? { level: "fail", label: "Not for messages", why } : { level: "ok", label: "Ready for messages" }
      }}
      onPick={(asset) => {
        use.reset()
        if (asset.alt) return use.mutateAsync({ id: asset.id }).catch(() => null)
        setAlt("")
        setDescribing(asset)
      }}
      onClose={() => !use.isPending && onClose()}
      notice={problem}
    >
      {describing ? (
        // Not a form: it sits over the message's own, which would take its submit for a send.
        <div className="flex flex-col gap-5">
          <div className="aspect-[2/1] overflow-hidden rounded-lg border bg-muted/50">
            <OpsMediaPreview asset={describing} className="h-full" />
          </div>
          <DescriptionField value={alt} onChange={setAlt} />
          {problem}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={use.isPending} onClick={() => setDescribing(null)}>
              Back
            </Button>
            <Button type="button" disabled={!alt.trim()} loading={use.isPending} loadingText="Adding…" onClick={() => use.mutate({ id: describing.id, alt: alt.trim() })}>
              Use this picture
            </Button>
          </DialogFooter>
        </div>
      ) : null}
    </OpsMediaPicker>
  )
}
