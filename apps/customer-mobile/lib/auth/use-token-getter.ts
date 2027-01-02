import { useAuth } from "@clerk/expo"

export type GetToken = (options?: { skipCache?: boolean }) => Promise<string | null>

/** Clerk session getToken — always available under root ClerkProvider. */
export function useTokenGetter(): GetToken {
  const { getToken } = useAuth()
  return getToken
}
