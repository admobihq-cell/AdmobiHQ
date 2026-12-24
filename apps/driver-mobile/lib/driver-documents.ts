import { useAuth } from "@clerk/expo"
import { useQuery } from "@tanstack/react-query"

import { authedFetch } from "@/lib/driver-profile"

export const DOCUMENT_LABELS: Record<string, string> = {
  national_id: "National ID (front)",
  profile_photo: "Profile photo",
  kra_pin_certificate: "KRA PIN certificate",
  payout_proof: "Payout proof",
}

/** "•••• 5678": enough to recognise a number without showing it to whoever is looking over. */
export const lastFour = (value: string | null | undefined) => (value ? `•••• ${value.slice(-4)}` : "Not added")

/** An uploaded document as an image. The file needs the driver's session, so it can't be a plain URL. */
export function useDocumentPreview(id: number | undefined) {
  const { getToken } = useAuth()
  return useQuery({
    queryKey: ["driver-document-preview", id],
    enabled: id !== undefined,
    // A picture of someone's ID: never written to the saved copy on the phone.
    meta: { persist: false },
    queryFn: async () => {
      // React Native has no AbortSignal.timeout(), so the 15 seconds are counted by hand.
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15_000)
      try {
        const res = await authedFetch(getToken, `/v1/driver/documents/${id}/file`, { signal: controller.signal })
        const blob = await res.blob()
        return await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result as string)
          reader.onerror = () => reject(reader.error ?? new Error("Couldn't read the file"))
          reader.readAsDataURL(blob)
        })
      } finally {
        clearTimeout(timer)
      }
    },
  })
}
