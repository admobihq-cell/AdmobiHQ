import { useSession } from "@clerk/expo"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Button, LoadError, Sheet, Text, TextInput, radii, type, useUi } from "@workspace/mobile-ui"

import { OtpCodeInput } from "@/components/auth/OtpCodeInput"
import { clerkErrorMessage } from "@/lib/auth/clerk-error"
import type { GetToken } from "@/lib/auth/use-token-getter"

const CODE_LENGTH = 6

/** Taken from the SDK, whose own copy of Clerk's types is the one that matches. */
type Check = Awaited<ReturnType<NonNullable<ReturnType<typeof useSession>["session"]>["startVerification"]>>
type Method = "email_code" | "totp" | "phone_code" | "backup_code"
/** What to type and where to find it. `to` is the masked address or number the code went to. */
type Ask = { method: Method; to?: string; hasBackup?: boolean }

const PROMPT: Record<Method, (to?: string) => string> = {
  email_code: (to) => `Enter the 6-digit code we sent to ${to}.`,
  phone_code: (to) => `Enter the 6-digit code we texted to ${to}.`,
  totp: () => "Enter the 6-digit code from your authenticator app.",
  backup_code: () => "Enter one of the backup codes you saved. Each one works once.",
}

export class IdentityCheckCancelled extends Error {}

/**
 * Asks someone to prove it's them, for what the API refuses otherwise: a data download, new payout
 * details, deleting an account or an organization. An emailed code, or their second step (an
 * authenticator app, a text message or a backup code) when they have one, which is the API's own rule. The web uses Clerk's own dialog; the phone SDK
 * has none. The API makes the decision, this only gets a session it will accept.
 *
 * `confirm()` resolves with a token getter to use for the request: it asks for a new token, because
 * the old one still says the person wasn't checked. Render `sheet` once on the screen.
 */
export function useIdentityCheck(): { confirm: () => Promise<GetToken>; sheet: ReactNode } {
  const { session } = useSession()
  const [open, setOpen] = useState(false)
  const waiting = useRef<{ resolve: (getToken: GetToken) => void; reject: (error: Error) => void } | null>(null)

  const confirm = useCallback(
    () =>
      new Promise<GetToken>((resolve, reject) => {
        waiting.current?.reject(new IdentityCheckCancelled())
        waiting.current = { resolve, reject }
        setOpen(true)
      }),
    [],
  )

  const sheet = open ? (
    <IdentitySheet
      onClose={() => {
        setOpen(false)
        waiting.current?.reject(new IdentityCheckCancelled())
        waiting.current = null
      }}
      onVerified={() => {
        setOpen(false)
        waiting.current?.resolve(async () => (await session?.getToken({ skipCache: true })) ?? null)
        waiting.current = null
      }}
    />
  ) : null

  return { confirm, sheet }
}

function IdentitySheet({ onClose, onVerified }: { onClose: () => void; onVerified: () => void }) {
  const ui = useUi()
  const { session } = useSession()
  const [ask, setAsk] = useState<Ask | null>(null)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /** Asks for whatever Clerk still needs, sending a code when that step has one. */
  const next = useCallback(
    async (check: Check) => {
      if (check.status === "complete") return onVerified()
      setCode("")
      if (check.status === "needs_first_factor") {
        const factor = check.supportedFirstFactors?.find((f) => f.strategy === "email_code")
        if (factor?.strategy !== "email_code") {
          return setError("Your account has no email we can send a code to. Contact support and we'll help.")
        }
        await session!.prepareFirstFactorVerification({ strategy: "email_code", emailAddressId: factor.emailAddressId })
        return setAsk({ method: "email_code", to: factor.safeIdentifier })
      }
      const factors = check.supportedSecondFactors ?? []
      const hasBackup = factors.some((f) => f.strategy === "backup_code")
      if (factors.some((f) => f.strategy === "totp")) return setAsk({ method: "totp", hasBackup })
      const phone = factors.find((f) => f.strategy === "phone_code")
      if (phone?.strategy === "phone_code") {
        await session!.prepareSecondFactorVerification({ strategy: "phone_code", phoneNumberId: phone.phoneNumberId })
        return setAsk({ method: "phone_code", to: phone.safeIdentifier, hasBackup })
      }
      if (hasBackup) return setAsk({ method: "backup_code" })
      setError("Your account needs a second step we can't show here. Do this from the web app instead.")
    },
    [session, onVerified],
  )

  const start = useCallback(async () => {
    setError(null)
    setCode("")
    try {
      if (!session) throw new Error("no session")
      // "second_factor" is what the API checks: Clerk falls back to the emailed code for people without one.
      await next(await session.startVerification({ level: "second_factor" }))
    } catch (err) {
      setError(clerkErrorMessage(err, "We couldn't start the check. Look at your connection and try again."))
    }
  }, [session, next])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void start()
  }, [start])

  const method = ask?.method
  const ready = method === "backup_code" ? code.trim().length > 0 : code.length === CODE_LENGTH

  async function verify(value: string) {
    if (!session || !method || busy || !value.trim()) return
    setBusy(true)
    setError(null)
    try {
      await next(
        method === "email_code"
          ? await session.attemptFirstFactorVerification({ strategy: method, code: value })
          : await session.attemptSecondFactorVerification({ strategy: method, code: value.trim() }),
      )
    } catch (err) {
      setCode("")
      setError(clerkErrorMessage(err, "That code didn't work. Check it and try again."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      visible
      onClose={onClose}
      title="Confirm it's you"
      footer={
        <>
          <Button label="Confirm" loading={busy} disabled={!ready} onPress={() => void verify(code)} />
          {method === "totp" || method === "backup_code" ? null : (
            <Button kind="text" label={ask ? "Send a new code" : "Try again"} disabled={busy} onPress={() => void start()} />
          )}
          {ask?.hasBackup ? (
            <Button
              kind="text"
              label="Use a backup code"
              disabled={busy}
              onPress={() => {
                setError(null)
                setCode("")
                setAsk({ method: "backup_code" })
              }}
            />
          ) : null}
        </>
      }
    >
      <Text style={{ ...type.body, color: ui.muted }}>
        {ask ? PROMPT[ask.method](ask.to) : error ? "We need to check it's you first." : "One moment…"}
      </Text>
      {method === "backup_code" ? (
        <TextInput
          accessibilityLabel="Backup code"
          value={code}
          onChangeText={setCode}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          editable={!busy}
          onSubmitEditing={() => void verify(code)}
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
      ) : (
        <OtpCodeInput
          key={method}
          value={code}
          onChange={setCode}
          length={CODE_LENGTH}
          disabled={busy || !ask}
          onComplete={(value) => void verify(value)}
        />
      )}
      {error ? <LoadError message={error} /> : null}
    </Sheet>
  )
}
