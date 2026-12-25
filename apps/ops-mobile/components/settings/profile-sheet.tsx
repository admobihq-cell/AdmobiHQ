import { useUser } from "@clerk/clerk-expo"
import { useMutation } from "@tanstack/react-query"
import { Button, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import * as ImagePicker from "expo-image-picker"
import { useState } from "react"
import { View } from "react-native"

import { Avatar } from "@/components/app/header-actions"
import { Field, Label } from "@/components/ui"
import { clerkErrorMessage } from "@/lib/clerk-error"
import { useStaff } from "@/lib/use-staff"

const NO_PHOTOS = "Allow access to your photos in Settings to choose a picture."

/** Your own name and picture. The email is how you sign in, so it isn't changed here. Mounted only while open. */
export function ProfileSheet({ onClose }: { onClose: () => void }) {
  const ui = useUi()
  const { user } = useUser()
  const { email, initials, imageUrl } = useStaff()
  const [firstName, setFirstName] = useState(user?.firstName ?? "")
  const [lastName, setLastName] = useState(user?.lastName ?? "")

  const save = useMutation({
    mutationFn: () => user!.update({ firstName: firstName.trim(), lastName: lastName.trim() }),
    onSuccess: onClose,
  })
  const photo = useMutation({
    mutationFn: async (remove: boolean) => {
      if (remove) return void (await user!.setProfileImage({ file: null }))
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
      if (!permission.granted) throw new Error(NO_PHOTOS)
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.7, base64: true })
      const asset = result.canceled ? null : result.assets[0]
      if (asset?.base64) await user!.setProfileImage({ file: `data:${asset.mimeType ?? "image/jpeg"};base64,${asset.base64}` })
    },
  })
  const busy = save.isPending || photo.isPending
  const problem = save.error
    ? clerkErrorMessage(save.error, "We couldn't save that. Check your connection and try again.")
    : photo.error
      ? photo.error.message === NO_PHOTOS
        ? NO_PHOTOS
        : clerkErrorMessage(photo.error, "We couldn't change your picture. Try another one.")
      : null

  return (
    <Sheet
      visible
      onClose={() => {
        if (!busy) onClose()
      }}
      title="Your profile"
      footer={
        <>
          {problem ? <Notice title={problem} /> : null}
          <Button label="Save" loading={save.isPending} disabled={!user || photo.isPending || !firstName.trim() || !lastName.trim()} onPress={() => save.mutate()} />
        </>
      }
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <Avatar initials={initials} imageUrl={imageUrl} size={64} />
        <View style={{ flex: 1, gap: 8 }}>
          <Button
            kind="secondary"
            size="medium"
            label={imageUrl ? "Change picture" : "Add a picture"}
            loading={photo.isPending && !photo.variables}
            disabled={!user || busy}
            onPress={() => photo.mutate(false)}
          />
          {imageUrl ? (
            <Button kind="text" size="medium" label="Remove picture" loading={photo.isPending && photo.variables} disabled={busy} onPress={() => photo.mutate(true)} />
          ) : null}
        </View>
      </View>
      <View>
        <Label>First name</Label>
        <Field value={firstName} onChangeText={setFirstName} autoCapitalize="words" autoComplete="given-name" editable={!busy} accessibilityLabel="First name" />
      </View>
      <View>
        <Label>Last name</Label>
        <Field value={lastName} onChangeText={setLastName} autoCapitalize="words" autoComplete="family-name" editable={!busy} accessibilityLabel="Last name" />
      </View>
      {email ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{`You sign in with ${email}. Ask an admin if that has to change.`}</Text> : null}
    </Sheet>
  )
}
