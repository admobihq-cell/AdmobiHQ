"use client"

import { useState } from "react"
import { useAuth } from "@clerk/nextjs"
import { QueryClientProvider } from "@tanstack/react-query"
import { ReactQueryDevtools } from "@tanstack/react-query-devtools"

import { createQueryClient } from "./client"

/** One cache per account: signing out, or in as someone else, starts empty instead of showing the last person's data. */
export function QueryProvider({ children }: { children: React.ReactNode }) {
  const { userId } = useAuth()
  const [account, setAccount] = useState({ id: userId, cache: 0 })
  // `undefined` is Clerk still loading, not a change of account.
  if (userId !== undefined && userId !== account.id) {
    setAccount({ id: userId, cache: account.cache + (account.id ? 1 : 0) })
  }
  return <AccountCache key={account.cache}>{children}</AccountCache>
}

function AccountCache({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => createQueryClient())

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {process.env.NODE_ENV === "development" ? (
        <ReactQueryDevtools initialIsOpen={false} />
      ) : null}
    </QueryClientProvider>
  )
}
