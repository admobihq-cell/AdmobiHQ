import { AskToChange } from "@/components/settings/ask-to-change"
import { ProfileState } from "@/components/settings/profile-state"
import { SubmittedDetails } from "@/components/settings/submitted-details"
import { VerificationStatus } from "@/components/profile-setup/verification-status"

export default function VerificationScreen() {
  return (
    <ProfileState>
      {(profile) => (
        <>
          <VerificationStatus profile={profile} />
          <SubmittedDetails profile={profile} />
          {profile.status === "approved" ? (
            <AskToChange
              category="driver"
              subject="Update my ID or documents"
              detail="Got a new ID or KRA PIN? Tell us, and we'll check the new one and update it."
            />
          ) : null}
        </>
      )}
    </ProfileState>
  )
}
