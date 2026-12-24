import { radii, useUi } from "@workspace/mobile-ui"
import type { SafetyIncidentPhotoDto } from "@workspace/ops-contracts"
import { useState } from "react"
import { Pressable, ScrollView } from "react-native"

import { PhotoViewer, PrivateImage, type OpenPhoto } from "@/components/app/private-image"
import { useOpsClient } from "@/lib/ops-client"

/** The photos a driver attached to an SOS. Tap one to see it full size. */
export function IncidentPhotos({ incidentId, photos }: { incidentId: number; photos: SafetyIncidentPhotoDto[] }) {
  const ui = useUi()
  const client = useOpsClient()
  const [open, setOpen] = useState<OpenPhoto | null>(null)
  if (photos.length === 0) return null
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {photos.map((photo, i) => {
          const uri = client.safety.photoFileUrl(incidentId, photo.id)
          const label = `Photo ${i + 1} of ${photos.length}`
          return (
            <Pressable key={photo.id} onPress={() => setOpen({ uri, label })} accessibilityRole="imagebutton" accessibilityLabel={`${label}. Open full size`}>
              <PrivateImage
                uri={uri}
                label={label}
                style={{ width: 112, height: 112, borderRadius: radii.button, borderWidth: 1, borderColor: ui.border, backgroundColor: ui.fill }}
              />
            </Pressable>
          )
        })}
      </ScrollView>
      <PhotoViewer photo={open} onClose={() => setOpen(null)} />
    </>
  )
}
