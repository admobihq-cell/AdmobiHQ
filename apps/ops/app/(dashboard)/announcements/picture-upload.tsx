"use client"

import { useEffect, useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ImagePlus, Loader2 } from "lucide-react"

import { OPS_PICTURE_ALT_MAX, OPS_PICTURE_NAME_MAX, pictureNameFromFile, pictureSaveProblem, withinPictureLimit, type OpsPictureDto } from "@workspace/ops-contracts"
import { formatApiError } from "@workspace/ops-api-client"

import { Button } from "@workspace/ui/components/button"
import { DialogFooter } from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"
import { cn } from "@workspace/ui/lib/utils"

import { useOpsClient } from "@/lib/ops-client"

export const PICTURES_KEY = ["ops-pictures"] as const
/** Counted with `queryClient.isMutating`: a dialog stays open while a picture is being saved. */
export const PICTURE_UPLOAD = { mutationKey: ["ops-picture-upload"] } as const

// The 2:1 banner phones show, the same as in the ops phone app.
const TARGET_WIDTH = 1200
const TARGET_HEIGHT = 600
const TARGET_ASPECT = TARGET_WIDTH / TARGET_HEIGHT

async function autoCropToTarget(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = bitmap
    const crop =
      width / height > TARGET_ASPECT
        ? { sx: (width - height * TARGET_ASPECT) / 2, sy: 0, sw: height * TARGET_ASPECT, sh: height }
        : { sx: 0, sy: (height - width / TARGET_ASPECT) / 2, sw: width, sh: width / TARGET_ASPECT }

    const canvas = document.createElement("canvas")
    canvas.width = TARGET_WIDTH
    canvas.height = TARGET_HEIGHT
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas unavailable")
    ctx.drawImage(bitmap, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, TARGET_WIDTH, TARGET_HEIGHT)

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Failed to encode image"))), "image/jpeg", 0.85)
    })
  } finally {
    bitmap.close()
  }
}

/** The name and description of a picture, for adding one and for changing one. */
export function PictureWords({ name, alt, onName, onAlt }: { name: string; alt: string; onName: (next: string) => void; onAlt: (next: string) => void }) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="picture-name">Name</Label>
        <Input id="picture-name" value={name} onChange={(e) => onName(e.target.value)} maxLength={OPS_PICTURE_NAME_MAX} placeholder="Jamhuri Day flag" required />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="picture-alt">What it shows</Label>
        <Textarea
          id="picture-alt"
          value={alt}
          onChange={(e) => onAlt(e.target.value)}
          maxLength={OPS_PICTURE_ALT_MAX}
          rows={2}
          placeholder="The Kenyan flag over Nairobi at sunrise"
          aria-describedby="picture-alt-hint"
          required
        />
        <p id="picture-alt-hint" className="text-xs text-muted-foreground">
          For people who can&apos;t see it, and for inboxes that hide pictures.
        </p>
      </div>
    </>
  )
}

/** Adds a picture to the library: cropped here, then saved with a name and a description. */
export function PictureUpload({ onSaved, onCancel }: { onSaved: (picture: OpsPictureDto) => void; onCancel: () => void }) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [cropped, setCropped] = useState<{ blob: Blob; url: string } | null>(null)
  const [name, setName] = useState("")
  const [alt, setAlt] = useState("")
  const [cropping, setCropping] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  // Lets go of the one before when another is chosen, and of the last one on closing.
  useEffect(() => () => {
    if (cropped) URL.revokeObjectURL(cropped.url)
  }, [cropped])

  const save = useMutation({
    ...PICTURE_UPLOAD,
    // Offline it fails at once, instead of waiting in a dialog that can't be closed.
    networkMode: "always",
    mutationFn: () => withinPictureLimit(client.pictures.upload(new File([cropped!.blob], "picture.jpg", { type: "image/jpeg" }), { name: name.trim(), alt: alt.trim() })),
    // Also after an error: it may have been saved.
    onSettled: () => void queryClient.invalidateQueries({ queryKey: PICTURES_KEY }),
  })

  async function choose(file: File | undefined) {
    if (!file) return
    save.reset()
    setProblem(null)
    setCropping(true)
    try {
      const blob = await autoCropToTarget(file)
      setCropped({ blob, url: URL.createObjectURL(blob) })
      setName((now) => now || pictureNameFromFile(file.name))
    } catch {
      setProblem("We couldn't use that file. Choose a JPEG, PNG or WebP picture.")
    } finally {
      setCropping(false)
      if (input.current) input.current.value = ""
    }
  }

  const busy = cropping || save.isPending
  const error = problem ?? (save.isError ? pictureSaveProblem(save.error, formatApiError(save.error)) : null)

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        // It can be open over a message's own form.
        e.stopPropagation()
        if (!busy && cropped && name.trim() && alt.trim()) save.mutate(undefined, { onSuccess: onSaved }) // Not called once this is gone.
      }}
    >
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        aria-label="Picture file"
        disabled={busy}
        onChange={(e) => void choose(e.target.files?.[0])}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          void choose(e.dataTransfer.files?.[0])
        }}
        className={cn(
          "relative flex aspect-[2/1] w-full items-center justify-center overflow-hidden rounded-lg border text-center transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none",
          !cropped && "border-dashed hover:bg-muted/50",
          dragging && "border-primary bg-primary/5",
        )}
      >
        {cropped ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
            <img src={cropped.url} alt="" className="absolute inset-0 size-full object-cover" />
            <span className="absolute right-2 bottom-2 rounded-md bg-background px-2.5 py-1 text-xs font-medium shadow-xs">{cropping ? "Cropping…" : "Choose another"}</span>
          </>
        ) : (
          <span className="flex flex-col items-center gap-1 p-4">
            {cropping ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : <ImagePlus className="size-5 text-muted-foreground" />}
            <span className="text-sm font-medium">{cropping ? "Cropping…" : "Drop a picture or browse"}</span>
            <span className="text-xs text-muted-foreground">
              JPEG, PNG or WebP. Cropped to {TARGET_WIDTH} × {TARGET_HEIGHT}.
            </span>
          </span>
        )}
      </button>
      <PictureWords name={name} alt={alt} onName={setName} onAlt={setAlt} />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={save.isPending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !cropped || !name.trim() || !alt.trim()} loading={save.isPending} loadingText="Saving…">
          {save.isError ? "Try again" : "Add picture"}
        </Button>
      </DialogFooter>
    </form>
  )
}
