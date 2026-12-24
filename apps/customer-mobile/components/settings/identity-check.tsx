import { useSession } from "@clerk/clerk-expo"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Button, LoadError, Sheet, Text, type, useUi } from "@workspace/mobile-ui"

import { OtpCodeInput } from "@/components/auth/OtpCodeInput"
import { clerkErrorMessage } from "@/lib/auth/clerk-error"
import type { GetToken } from "@/lib/auth/use-token-getter"

const CODE_LENGTH = 6

export class IdentityCheckCancelled extends Error {}

/**
 * Asks someone to prove it's them with an emailed code, for what the API refuses otherwise: a data
 * download, deleting an account or an organization. The web uses Clerk's own dialog; the phone SDK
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
        // iOS drops a sheet opened while another is still closing, as the type-DELETE one is here.
        setTimeout(() => setOpen(true), 400)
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
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = useCallback(async () => {
    setError(null)
    setCode("")
    try {
      if (!session) throw new Error("no session")
      const check = await session.startVerification({ level: "first_factor" })
      const factor = check.supportedFirstFactors?.find((f) => f.strategy === "email_code")
      if (!factor || factor.strategy !== "email_code") {
        setError("Your account has no email we can send a code to. Contact support and we'll help.")
        return
      }
      await session.prepareFirstFactorVerification({ strategy: "email_code", emailAddressId: factor.emailAddressId })
      setSentTo(factor.safeIdentifier)
    } catch (err) {
      setError(clerkErrorMessage(err, "We couldn't send your code. Check your connection and try again."))
    }
  }, [session])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void send()
  }, [send])

  async function verify(value: string) {
    if (!session || busy || value.length < CODE_LENGTH) return
    setBusy(true)
    setError(null)
    try {
      const check = await session.attemptFirstFactorVerification({ strategy: "email_code", code: value })
      if (check.status === "complete") return onVerified()
      setError("Your account needs a second step we can't show here. Do this from the web app instead.")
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
          <Button label="Confirm" loading={busy} disabled={code.length < CODE_LENGTH} onPress={() => void verify(code)} />
          <Button kind="text" label="Send a new code" disabled={busy} onPress={() => void send()} />
        </>
      }
    >
      <Text style={{ ...type.body, color: ui.muted }}>
        {sentTo ? `Enter the 6-digit code we sent to ${sentTo}.` : error ? "We need to check it's you first." : "Sending you a code…"}
      </Text>
      <OtpCodeInput
        value={code}
        onChange={setCode}
        length={CODE_LENGTH}
        disabled={busy || !sentTo}
        onComplete={(value) => void verify(value)}
      />
      {error ? <LoadError message={error} /> : null}
    </Sheet>
  )
}
