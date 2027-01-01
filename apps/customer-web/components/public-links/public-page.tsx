"use client"

import { useQuery } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { publicLinkProblem, type PublicLinkPage } from "@workspace/ops-contracts/public-links"

import { Logo } from "@workspace/ui/brand/logo"
import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { publicLinkFetch, statusOf } from "@/lib/public-links-client"

const SUPPORT_EMAIL = "support@admobihq.com"

/** Reading never changes anything, because mail scanners open these links too. */
export function usePublicLink<T>(page: PublicLinkPage, resource: string) {
  return useQuery({
    queryKey: ["public-link", page, resource],
    queryFn: () => publicLinkFetch<T>(resource),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

/** The page around a link from an email: loading, a link that doesn't work, or its content. For people without an account. */
export function PublicPage<T>({
  page,
  query,
  children,
}: {
  page: PublicLinkPage
  query: Pick<ReturnType<typeof usePublicLink<T>>, "data" | "error" | "isFetching" | "refetch">
  children: (data: T) => ReactNode
}) {
  const problem = publicLinkProblem(page, statusOf(query.error))
  return (
    <div className="min-h-dvh bg-background">
      <header className="flex h-14 items-center border-b px-4 sm:px-8">
        <Logo markHeight={18} wordmarkClassName="text-sm font-semibold leading-none" />
      </header>
      <main className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
        {query.data !== undefined ? (
          children(query.data)
        ) : query.error ? (
          <PublicMessage title={problem.title} body={problem.body}>
            {problem.retry ? (
              <Button className="h-11 justify-self-start" loading={query.isFetching} onClick={() => void query.refetch()}>
                Try again
              </Button>
            ) : null}
          </PublicMessage>
        ) : (
          <div className="grid gap-4" role="status" aria-label="Loading">
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        )}
      </main>
      <footer className="mx-auto w-full max-w-xl px-4 pb-24 text-sm text-muted-foreground">
        Questions? Email{" "}
        <a className="font-medium text-foreground underline underline-offset-4" href={`mailto:${SUPPORT_EMAIL}`}>
          {SUPPORT_EMAIL}
        </a>
        .
      </footer>
    </div>
  )
}

export function PublicMessage({ title, body, children }: { title: string; body: ReactNode; children?: ReactNode }) {
  return (
    <div className="grid gap-3" role="status">
      <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">{title}</h1>
      <p className="text-muted-foreground wrap-anywhere">{body}</p>
      {children}
    </div>
  )
}
