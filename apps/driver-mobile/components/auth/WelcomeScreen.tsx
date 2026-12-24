import { useAuth } from "@clerk/expo"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Image, ScrollView, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { Button, DISPLAY, EDGE, LoadError, Text, type, useUi } from "@workspace/mobile-ui"

import { AuthHandoff } from "@/components/AuthHandoff"
import { AuthLegalLine } from "@/components/auth/AuthLegalLine"
import { GoogleButton } from "@/components/auth/GoogleButton"
import { clerkErrorMessage } from "@/lib/auth/clerk-error"
import { useGoogleSignIn } from "@/lib/auth/use-google-sign-in"

/** The way in for new and returning people: pick Google or email, then only that path shows. */
export function WelcomeScreen() {
  const ui = useUi()
  const router = useRouter()
  const { isLoaded } = useAuth()
  const signInWithGoogle = useGoogleSignIn()
  const [withGoogle, setWithGoogle] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function continueWithGoogle() {
    if (withGoogle) return
    setError(null)
    setWithGoogle(true)
    try {
      const result = await signInWithGoogle()
      // Stays on the "Signing you in" screen until the gate moves on to Home.
      if (result === "signed-in") return
      if (result === "incomplete") {
        setError("Google didn't finish signing you in. Try again, or use your email.")
      }
      setWithGoogle(false)
    } catch (err) {
      setError(clerkErrorMessage(err, "Google sign-in didn't work. Try again, or use your email."))
      setWithGoogle(false)
    }
  }

  // Up for the whole trip. When Google closes there are still a few calls to make, and coming back
  // to an idle-looking form is what made this feel stuck.
  if (withGoogle) return <AuthHandoff message="Signing you in with Google" />

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: ui.ground }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE, paddingBottom: 12 }}>
        <View style={{ flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 14, paddingVertical: 32 }}>
          <View
            style={{
              width: 152,
              height: 152,
              marginBottom: 18,
              borderRadius: 32,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: ui.moneySoft,
            }}
          >
            <Image
              source={require("@/assets/images/logo-mark.png")}
              style={{ width: 98, height: 54 }}
              resizeMode="contain"
              accessibilityLabel="Admobi"
            />
          </View>
          <Text
            accessibilityRole="header"
            style={{ ...type.heading, fontFamily: DISPLAY, fontSize: 32, lineHeight: 37, textAlign: "center" }}
          >
            Get paid for{"\n"}the drive
          </Text>
          <Text style={{ ...type.body, color: ui.muted, textAlign: "center", maxWidth: 300 }}>
            Your payouts, routes and help in one place. Sign in, or create an account to start driving with Admobi.
          </Text>
        </View>
        <View style={{ gap: 12 }}>
          {error ? <LoadError message={error} /> : null}
          <GoogleButton label="Continue with Google" disabled={!isLoaded} onPress={() => void continueWithGoogle()} />
          <Button label="Continue with email" icon="mail" onPress={() => router.push("/sign-in/email")} />
          <View style={{ paddingTop: 8 }}>
            <AuthLegalLine />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}
