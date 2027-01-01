"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Images } from "lucide-react"

import type { PickedPicture } from "@workspace/ops-contracts"

import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"

import { Picture, PictureGrid } from "./picture-library"
import { PICTURE_UPLOAD, PictureUpload } from "./picture-upload"

/** The picture of a message: chosen from the library, or added to it here. */
export function PictureField({ value, onChange, disabled = false }: { value: PickedPicture | null; onChange: (next: PickedPicture | null) => void; disabled?: boolean }) {
  const queryClient = useQueryClient()
  const [step, setStep] = useState<"library" | "add" | null>(null)
  const pick = ({ url, alt, name }: PickedPicture) => {
    onChange({ url, alt, name })
    setStep(null)
  }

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
            <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setStep("library")}>
              Change
            </Button>
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" disabled={disabled} onClick={() => onChange(null)}>
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" className="self-start" disabled={disabled} onClick={() => setStep("library")}>
          <Images data-icon="inline-start" />
          Choose a picture
        </Button>
      )}
      <p className="text-xs text-muted-foreground">Some phones and inboxes hide pictures, so say everything in the message too.</p>

      <Dialog open={step !== null} onOpenChange={(open) => !open && !queryClient.isMutating(PICTURE_UPLOAD) && setStep(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{step === "add" ? "Add a picture" : "Choose a picture"}</DialogTitle>
            <DialogDescription>{step === "add" ? "It goes on this message, and into the library for next time." : "Pictures your team has added."}</DialogDescription>
          </DialogHeader>
          {step === "add" ? (
            <PictureUpload onSaved={pick} onCancel={() => setStep("library")} />
          ) : (
            <PictureGrid onAdd={() => setStep("add")}>
              {(picture) => (
                <button
                  type="button"
                  aria-pressed={picture.url === value?.url}
                  onClick={() => pick(picture)}
                  className="group block w-full rounded-lg text-left outline-none"
                >
                  <Picture
                    src={picture.url}
                    alt={picture.alt}
                    className="w-full rounded-lg border group-hover:border-primary group-focus-visible:ring-[3px] group-focus-visible:ring-ring/50 group-aria-pressed:border-primary group-aria-pressed:ring-2 group-aria-pressed:ring-primary"
                  />
                  <span className="mt-1.5 block truncate text-sm font-medium">{picture.name}</span>
                </button>
              )}
            </PictureGrid>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
