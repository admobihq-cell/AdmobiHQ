import { useUser } from "@clerk/expo"
import { useMutation } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button, Card, Divided, InfoRow, Sheet, Text, TourTarget, type, useUi } from "@workspace/mobile-ui"

import { AskToChange } from "@/components/settings/ask-to-change"
import { ProfileState } from "@/components/settings/profile-state"
import { UserAvatar } from "@/components/settings/user-avatar"
import { Field } from "@/components/ui/field"
import { clerkErrorMessage } from "@/lib/auth/clerk-error"
import { canEditProfile } from "@/lib/driver-profile"

export default function PersonalInfoScreen() {
  const ui = useUi()
  const router = useRouter()
  const { user } = useUser()
  const [editing, setEditing] = useState(false)
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const save = useMutation({
    mutationFn: () => user!.update({ firstName: firstName.trim(), lastName: lastName.trim() }),
    onSuccess: () => setEditing(false),
  })
  const email = user?.primaryEmailAddress?.emailAddress

  return (
    <>
      <ProfileState>
        {(profile) => {
          const name = user?.fullName || profile.full_name
          return (
            <>
              <TourTarget id="profile-name" style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 4 }}>
                <UserAvatar imageUrl={user?.imageUrl} name={name ?? email} size={56} solid />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={type.section}>{name ?? "Add your name"}</Text>
                  <Text style={{ ...type.meta, color: ui.muted }}>The name we greet you with</Text>
                </View>
                <Button
                  kind="secondary"
                  size="medium"
                  label="Edit"
                  accessibilityHint="Changes the name shown in the app"
                  disabled={!user}
                  onPress={() => {
                    setFirstName(user?.firstName ?? "")
                    setLastName(user?.lastName ?? "")
                    save.reset()
                    setEditing(true)
                  }}
                />
              </TourTarget>
              <Card flush>
                <Divided>
                  <InfoRow label="Name on your ID" value={profile.full_name ?? "Not added"} />
                  <InfoRow label="Phone" value={profile.phone ?? "Not added"} />
                  <InfoRow label="City" value={profile.city ?? "Not added"} />
                  <InfoRow label="Email" value={email ?? "Not added"} />
                  {user?.createdAt ? (
                    <InfoRow label="Member since" value={user.createdAt.toLocaleDateString("en-KE", { month: "long", year: "numeric" })} />
                  ) : null}
                </Divided>
              </Card>
              {canEditProfile(profile) ? (
                <Button label="Edit your details" onPress={() => router.push("/profile-setup/profile")} />
              ) : (
                <AskToChange
                  category="driver"
                  subject="Change my personal details"
                  detail="The team has checked these against your ID, so tell us what's new and we'll update them."
                />
              )}
            </>
          )
        }}
      </ProfileState>
      <Sheet
        visible={editing}
        onClose={() => setEditing(false)}
        title="Your name"
        footer={
          <Button label="Save" loading={save.isPending} disabled={!firstName.trim() || !lastName.trim()} onPress={() => save.mutate()} />
        }
      >
        <Field label="First name" value={firstName} onChangeText={setFirstName} autoComplete="given-name" />
        <Field
          label="Last name"
          value={lastName}
          onChangeText={setLastName}
          autoComplete="family-name"
          problem={save.error ? clerkErrorMessage(save.error, "We couldn't save that. Check your connection and try again.") : null}
        />
      </Sheet>
    </>
  )
}
