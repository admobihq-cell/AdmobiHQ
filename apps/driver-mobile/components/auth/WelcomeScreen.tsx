import { useAuth } from "@clerk/expo"
import { useRouter } from "expo-router"
import { StatusBar } from "expo-status-bar"
import { useState } from "react"
import { Image, ScrollView, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import Svg, { Path } from "react-native-svg"
import { Button, DISPLAY, EDGE, LoadError, Text, UiProvider, darkUi, type } from "@workspace/mobile-ui"

import { AuthHandoff } from "@/components/AuthHandoff"
import { AuthLegalLine } from "@/components/auth/AuthLegalLine"
import { EmergencyLine } from "@/components/auth/EmergencyLine"
import { GoogleButton } from "@/components/auth/GoogleButton"
import { RoofSign } from "@/components/auth/roof-sign"
import { clerkErrorMessage } from "@/lib/auth/clerk-error"
import { useGoogleSignIn } from "@/lib/auth/use-google-sign-in"

/** The way in for new and returning people: pick Google or email, then only that path shows. */
export function WelcomeScreen() {
  const insets = useSafeAreaInsets()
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

  // Night in both themes: the sign has to glow.
  return (
    <UiProvider mode="dark">
      <StatusBar style="light" />
      <ScrollView bounces={false} style={{ backgroundColor: darkUi.ground }} contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ flexGrow: 1, minHeight: 264, alignItems: "center", justifyContent: "flex-end" }}>
          <Image
            source={require("@/assets/images/nairobi-dusk.jpg")}
            style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]}
            resizeMode="cover"
            accessible={false}
          />
          <Image
            source={require("@/assets/images/logo-on-dark.png")}
            style={{ position: "absolute", top: insets.top + 20, width: 150, height: 23 }}
            resizeMode="contain"
            accessibilityLabel="Admobi"
          />
          {/* The car's roof, which the rest of the screen sits on. */}
          <Svg width="100%" height={56} viewBox="0 0 390 56" preserveAspectRatio="none" style={StyleSheet.flatten({ position: "absolute", bottom: -1 })}>
            <Path d="M0 56V40Q195 -8 390 40V56Z" fill={darkUi.ground} />
            <Path d="M0 40Q195 -8 390 40" fill="none" stroke="#C7613F" strokeOpacity={0.7} strokeWidth={1.5} />
          </Svg>
          <View style={{ marginBottom: 32 }}>
            <RoofSign />
          </View>
        </View>
        <View style={{ alignItems: "center", gap: 10, paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: 28 }}>
          <Text
            accessibilityRole="header"
            style={{ ...type.heading, fontFamily: DISPLAY, fontSize: 34, lineHeight: 39, textAlign: "center" }}
          >
            Get paid for{"\n"}the drive
          </Text>
          <Text style={{ ...type.body, color: darkUi.muted, textAlign: "center", maxWidth: 300 }}>
            Sign in or create an account to see your payouts, routes and help.
          </Text>
        </View>
        <View style={{ gap: 12, paddingHorizontal: EDGE, paddingBottom: insets.bottom + 12 }}>
          {error ? <LoadError message={error} /> : null}
          <GoogleButton label="Continue with Google" disabled={!isLoaded} onPress={() => void continueWithGoogle()} />
          <Button label="Continue with email" icon="mail" onPress={() => router.push("/sign-in/email")} />
          <EmergencyLine />
          <View style={{ paddingTop: 8 }}>
            <AuthLegalLine />
          </View>
        </View>
      </ScrollView>
    </UiProvider>
  )
}
