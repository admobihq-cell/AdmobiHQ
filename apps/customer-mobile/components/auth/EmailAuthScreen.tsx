import { useAuth } from "@clerk/expo"
import { useSignIn, useSignUp } from "@clerk/expo/legacy"
import { usePreventRemove } from "@react-navigation/native"
import { useNavigation, useRouter } from "expo-router"
import { useRef, useState, type ReactNode, type RefObject } from "react"
import { View, type TextInput as NativeTextInput, type TextInputProps } from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { SafeAreaView } from "react-native-safe-area-context"
import { Button, EDGE, IconButton, LoadError, Text, TextInput, radii, type, useUi } from "@workspace/mobile-ui"

import { OtpCodeInput } from "@/components/auth/OtpCodeInput"
import { clerkErrorMessage, isUnknownAccount } from "@/lib/auth/clerk-error"

const CODE_LENGTH = 6

type Step = "email" | "details" | "code"

/**
 * Sign in with an emailed code. An address we don't know goes on to create an account, so nobody
 * has to know beforehand which one they need.
 */
export function EmailAuthScreen() {
  const { isLoaded, signIn, setActive } = useSignIn()
  const { signUp } = useSignUp()
  const { isSignedIn } = useAuth()
  const router = useRouter()
  const navigation = useNavigation()

  const [step, setStep] = useState<Step>("email")
  /** Which Clerk attempt the emailed code belongs to. */
  const [isNew, setIsNew] = useState(false)
  const [email, setEmail] = useState("")
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const lastNameField = useRef<NativeTextInput>(null)
  const [company, setCompany] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const address = email.trim()

  function go(next: Step) {
    setError(null)
    setCode("")
    setStep(next)
  }
  const back = () => {
    if (step !== "email") go("email")
    else if (router.canGoBack()) router.back()
    else router.replace("/sign-in")
  }

  // The edge swipe and Android's back return to the address first, then to the two choices. Not once signed in, or this
  // also stops the gate from moving on to Home.
  usePreventRemove(step !== "email" && !isSignedIn, ({ data }) => {
    if (data.action.type === "GO_BACK" || data.action.type === "POP") go("email")
    else navigation.dispatch(data.action)
  })

  async function run(action: () => Promise<void>, fallback: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(clerkErrorMessage(err, fallback))
    } finally {
      setBusy(false)
    }
  }

  const sendCode = () =>
    run(async () => {
      if (!signIn || !address) return
      try {
        const attempt = await signIn.create({ identifier: address })
        const factor = attempt.supportedFirstFactors?.find((f) => f.strategy === "email_code")
        if (!factor || !("emailAddressId" in factor)) {
          return setError("This account can't sign in with an emailed code. Try Google instead.")
        }
        await signIn.prepareFirstFactor({ strategy: "email_code", emailAddressId: factor.emailAddressId })
        setIsNew(false)
        go("code")
      } catch (err) {
        if (!isUnknownAccount(err)) throw err
        go("details")
      }
    }, "We couldn't send your code. Check your connection and try again.")

  const createAccount = () =>
    run(async () => {
      if (!signUp || !firstName.trim() || !lastName.trim()) return
      await signUp.create({
        emailAddress: address,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        // Names the organization we set up for them, as on the web.
        ...(company.trim() ? { unsafeMetadata: { companyName: company.trim() } } : {}),
      })
      await signUp.prepareEmailAddressVerification({ strategy: "email_code" })
      setIsNew(true)
      go("code")
    }, "We couldn't create your account. Check your connection and try again.")

  const verify = (value = code) =>
    run(async () => {
      if (!signIn || !signUp || !setActive || value.length < CODE_LENGTH) return
      try {
        const attempt = isNew
          ? await signUp.attemptEmailAddressVerification({ code: value })
          : await signIn.attemptFirstFactor({ strategy: "email_code", code: value })
        if (attempt.status === "complete" && attempt.createdSessionId) {
          return await setActive({ session: attempt.createdSessionId })
        }
        setError("We couldn't finish signing you in. Ask for a new code and try again.")
      } catch (err) {
        setCode("")
        throw err
      }
    }, "That code didn't work. Check it and try again.")

  if (step === "email") {
    return (
      <FormStep
        title="What's your email?"
        detail="We'll email you a 6-digit code. No password to remember."
        error={error}
        onBack={back}
        action={
          <Button
            label="Send me a code"
            loading={busy}
            disabled={!isLoaded || !address}
            onPress={() => void sendCode()}
          />
        }
      >
        <Field
          label="Work email"
          value={email}
          onChangeText={setEmail}
          placeholder="you@company.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          autoFocus
          returnKeyType="go"
          onSubmitEditing={() => void sendCode()}
        />
      </FormStep>
    )
  }

  if (step === "details") {
    return (
      <FormStep
        title="Create your account"
        detail={`${address} is new here. Tell us who you are and we'll email you a code.`}
        error={error}
        onBack={back}
        action={
          <Button
            label="Create account"
            loading={busy}
            disabled={!firstName.trim() || !lastName.trim()}
            onPress={() => void createAccount()}
          />
        }
      >
        <Field label="First name" value={firstName} onChangeText={setFirstName} autoComplete="given-name" autoFocus returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => lastNameField.current?.focus()} />
        <Field inputRef={lastNameField} label="Last name" value={lastName} onChangeText={setLastName} autoComplete="family-name" returnKeyType="done" onSubmitEditing={() => void createAccount()} />
        <Field
          label="Company or organization (optional)"
          value={company}
          onChangeText={setCompany}
          autoComplete="organization"
        />
      </FormStep>
    )
  }

  return (
    <FormStep
      title="Check your email"
      detail={`Enter the 6-digit code we sent to ${address}.`}
      error={error}
      onBack={back}
      action={
        <>
          <Button label="Continue" loading={busy} disabled={code.length < CODE_LENGTH} onPress={() => void verify()} />
          <Button
            kind="text"
            label="Send a new code"
            disabled={busy}
            onPress={() => void (isNew ? createAccount() : sendCode())}
          />
        </>
      }
    >
      <OtpCodeInput
        value={code}
        onChange={setCode}
        length={CODE_LENGTH}
        disabled={busy}
        onComplete={(v) => void verify(v)}
      />
    </FormStep>
  )
}

function FormStep({
  title,
  detail,
  error,
  onBack,
  action,
  children,
}: {
  title: string
  detail: string
  error: string | null
  onBack: () => void
  action: ReactNode
  children: ReactNode
}) {
  const ui = useUi()
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: ui.ground }}>
      <KeyboardAwareScrollView
        bottomOffset={96}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: 12, gap: 20 }}
      >
        <IconButton icon="chevron-left" label="Back" onPress={onBack} />
        <View style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={type.heading}>
            {title}
          </Text>
          <Text style={{ ...type.body, color: ui.muted }}>{detail}</Text>
        </View>
        {children}
        {error ? <LoadError message={error} /> : null}
        <View style={{ gap: 4 }}>{action}</View>
      </KeyboardAwareScrollView>
    </SafeAreaView>
  )
}

function Field({ label, inputRef, ...input }: { label: string; inputRef?: RefObject<NativeTextInput | null> } & TextInputProps) {
  const ui = useUi()
  return (
    <View style={{ gap: 8 }}>
      <Text style={type.label}>{label}</Text>
      <TextInput
        ref={inputRef}
        accessibilityLabel={label}
        placeholderTextColor={ui.muted}
        {...input}
        style={{
          height: 56,
          paddingHorizontal: 14,
          fontSize: 17,
          borderRadius: radii.button,
          borderWidth: 1,
          borderColor: ui.border,
          backgroundColor: ui.card,
          color: ui.text,
        }}
      />
    </View>
  )
}
