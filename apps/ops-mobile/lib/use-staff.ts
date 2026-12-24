import { useUser } from "@clerk/clerk-expo"

import { getPrimaryEmail } from "@/lib/auth"

/** The signed-in person's name and email, for headers, greetings and the Account screen. */
export function useStaff(): { firstName: string; fullName: string; email: string | null; initials: string } {
  const { user } = useUser()
  const email = getPrimaryEmail(user?.emailAddresses, user?.primaryEmailAddressId)
  const raw = user?.firstName?.trim() || email?.split("@")[0] || "there"
  const firstName = raw.charAt(0).toUpperCase() + raw.slice(1)
  const lastName = user?.lastName?.trim() ?? ""
  return {
    firstName,
    fullName: [firstName, lastName].filter(Boolean).join(" "),
    email,
    initials: `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase(),
  }
}
