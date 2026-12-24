type ClerkErrors = { errors: { code?: string; message?: string }[] }

function firstError(err: unknown) {
  return err && typeof err === "object" && "errors" in err ? (err as ClerkErrors).errors[0] : undefined
}

export function clerkErrorMessage(err: unknown, fallback: string): string {
  return firstError(err)?.message ?? fallback
}

/** The address has no account yet, so carry on by creating one. */
export function isUnknownAccount(err: unknown): boolean {
  return firstError(err)?.code === "form_identifier_not_found"
}
