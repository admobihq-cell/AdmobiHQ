"use client"

import { useState } from "react"

import { OPS_PICTURE_ALT_MAX, type OpsMediaAssetDto } from "@workspace/ops-contracts"
import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"

import { useUpdateOpsMedia } from "@/lib/use-ops-media"

/** What a picture shows, for people who can't see it. */
export function DescriptionField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="media-alt">What it shows</Label>
      <Textarea
        id="media-alt"
        rows={2}
        value={value}
        maxLength={OPS_PICTURE_ALT_MAX}
        aria-describedby="media-alt-help"
        onChange={(e) => onChange(e.target.value)}
      />
      <p id="media-alt-help" className="text-xs text-muted-foreground">
        For people who can&apos;t see the picture, and for when it doesn&apos;t load.
      </p>
    </div>
  )
}

/** A file's description, and where it is used. */
export function MediaDetailsDialog({ asset, onClose }: { asset: OpsMediaAssetDto; onClose: () => void }) {
  const [alt, setAlt] = useState(asset.alt ?? "")
  const update = useUpdateOpsMedia()
  const unchanged = alt.trim() === (asset.alt ?? "")
  return (
    <Dialog open onOpenChange={(open) => !open && !update.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6 break-words">{asset.name}</DialogTitle>
          <DialogDescription>Messages already sent keep the description they went out with.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (alt.trim() && !unchanged && !update.isPending) update.mutate({ id: asset.id, alt: alt.trim() }, { onSuccess: onClose })
          }}
        >
          <DescriptionField value={alt} onChange={setAlt} />
          <div className="flex flex-col gap-1.5 text-sm">
            <p className="font-medium">Used in</p>
            {asset.used_in.length > 0 ? (
              <ul className="flex flex-col gap-1 text-muted-foreground">
                {asset.used_in.map((use, i) => (
                  <li key={i} className="break-words">
                    {USE_KIND[use.kind] ? `${USE_KIND[use.kind]}: ` : ""}
                    {use.label}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nothing yet</p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={update.isPending} onClick={onClose}>
              Close
            </Button>
            <Button type="submit" disabled={!alt.trim() || unchanged} loading={update.isPending} loadingText="Saving…">
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A booking's label says it itself, and so does a kind added later. */
const USE_KIND: Record<string, string | undefined> = { greeting: "Coming greeting", announcement: "Sent message" }
