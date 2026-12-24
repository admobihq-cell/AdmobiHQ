import { useSignIn, useSignUp } from "@clerk/clerk-expo"
import { Button, EDGE, IconButton, LoadError, Text, TextInput, radii, type, useUi } from "@workspace/mobile-ui"
import { ALLOWED_DOMAIN } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { BackHandler, Image, View } from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { SafeAreaView } from "react-native-safe-area-context"

import { AuthLegalLine } from "@/components/auth/auth-legal-line"
import { OtpCodeInput } from "@/components/auth/otp-code-input"
import { clerkErrorMessage, isUnknownAccount } from "@/lib/clerk-error"

const CODE_LENGTH = 6
const RESEND_COOLDOWN_SEC = 30

/** Staff sign in, or make their account, with a code sent to their work email. The only way in: no Google, no password. */
export function EmailAuthScreen({ create = false }: { create?: boolean }) {
  const ui = useUi()
  const router = useRouter()
  const { isLoaded, signIn, setActive } = useSignIn()
  const { signUp } = useSignUp()
  const [name, setName] = useState("")
  const [step, setStep] = useState<"email" | "code">("email")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resendIn, setResendIn] = useState(0)
  // The code box submits itself on the last digit, which can race a tap on the button.
  const running = useRef(false)

  // The ending is fixed, so only the name is typed. Pasting the whole address still works.
  const localPart = name.trim().toLowerCase().replace(/@.*$/, "")
  const address = `${localPart}${ALLOWED_DOMAIN}`

  useEffect(() => {
    if (resendIn <= 0) return
    const timer = setTimeout(() => setResendIn((n) => n - 1), 1000)
    return () => clearTimeout(timer)
  }, [resendIn])

  function backToEmail() {
    setStep("email")
    setCode("")
    setError(null)
  }

  // This is the first screen in the app, so Android's back would close it: return to the address instead.
  useEffect(() => {
    if (step !== "code") return
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      backToEmail()
      return true
    })
    return () => sub.remove()
  }, [step])

  async function run(action: () => Promise<void>, fallback: string) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(clerkErrorMessage(err, fallback))
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const sendCode = () =>
    run(async () => {
      if (!signIn || !signUp || !localPart) return
      if (create) {
        await signUp.create({ emailAddress: address })
        await signUp.prepareEmailAddressVerification({ strategy: "email_code" })
      } else {
        try {
          const attempt = await signIn.create({ identifier: address })
          const factor = attempt.supportedFirstFactors?.find((f) => f.strategy === "email_code")
          if (!factor || !("emailAddressId" in factor)) return setError("This account can't sign in with an emailed code. Ask an admin for help.")
          await signIn.prepareFirstFactor({ strategy: "email_code", emailAddressId: factor.emailAddressId })
        } catch (err) {
          if (!isUnknownAccount(err)) throw err
          return setError(`There's no account for ${address}. Check the spelling, or create an account if you're new.`)
        }
      }
      setCode("")
      setStep("code")
      setResendIn(RESEND_COOLDOWN_SEC)
    }, "We couldn't send your code. Check your connection and try again.")

  const verify = (value = code) =>
    run(async () => {
      if (!signIn || !signUp || !setActive || value.length < CODE_LENGTH) return
      try {
        const attempt = create
          ? await signUp.attemptEmailAddressVerification({ code: value })
          : await signIn.attemptFirstFactor({ strategy: "email_code", code: value })
        if (attempt.status === "complete" && attempt.createdSessionId) return await setActive({ session: attempt.createdSessionId })
        setError("We couldn't finish signing you in. Ask for a new code and try again.")
      } catch (err) {
        setCode("")
        throw err
      }
    }, "That code didn't work. Check it and try again.")

  const onCode = step === "code"
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: ui.ground }}>
      <KeyboardAwareScrollView
        bottomOffset={96}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: 12, gap: 20 }}
      >
        {onCode ? (
          <IconButton icon="chevron-left" label="Back" onPress={backToEmail} />
        ) : (
          <Image
            source={require("@/assets/images/icon.png")}
            style={{ width: 64, height: 64, borderRadius: radii.card, marginTop: 24 }}
            accessibilityLabel="Admobi"
          />
        )}
        <View style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={type.heading}>
            {onCode ? "Check your email" : create ? "Create your ops account" : "Sign in to Admobi Ops"}
          </Text>
          <Text style={{ ...type.body, color: ui.muted }}>
            {onCode ? `Enter the 6-digit code we sent to ${address}.` : "We'll email a 6-digit code to your work address. Staff only."}
          </Text>
        </View>
        {onCode ? (
          <OtpCodeInput value={code} onChange={setCode} length={CODE_LENGTH} disabled={busy} onComplete={(value) => void verify(value)} />
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={type.label}>Work email</Text>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                height: 56,
                paddingHorizontal: 14,
                borderRadius: radii.button,
                borderWidth: 1,
                borderColor: ui.border,
                backgroundColor: ui.card,
              }}
            >
              <TextInput
                accessibilityLabel={`Work email, the part before ${ALLOWED_DOMAIN}`}
                value={name}
                onChangeText={setName}
                placeholder="yourname"
                placeholderTextColor={ui.muted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                autoFocus
                returnKeyType="go"
                onSubmitEditing={() => void sendCode()}
                style={{ flex: 1, minWidth: 0, height: "100%", fontSize: 17, color: ui.text }}
              />
              <Text style={{ ...type.body, fontSize: 17, color: ui.muted }}>{ALLOWED_DOMAIN}</Text>
            </View>
          </View>
        )}
        {error ? <LoadError message={error} /> : null}
        <View style={{ gap: 4 }}>
          {onCode ? (
            <>
              <Button label="Continue" loading={busy} disabled={code.length < CODE_LENGTH} onPress={() => void verify()} />
              <Button
                kind="text"
                label={resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
                disabled={busy || resendIn > 0}
                onPress={() => void sendCode()}
              />
            </>
          ) : (
            <>
              <Button label="Send me a code" loading={busy} disabled={!isLoaded || !localPart} onPress={() => void sendCode()} />
              <Button
                kind="text"
                label={create ? "I already have an account" : "I'm new, create an account"}
                disabled={busy}
                onPress={() => router.replace(create ? "/sign-in" : "/sign-up")}
              />
            </>
          )}
        </View>
        {onCode ? null : (
          <View style={{ flexGrow: 1, justifyContent: "flex-end" }}>
            <AuthLegalLine />
          </View>
        )}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  )
}
