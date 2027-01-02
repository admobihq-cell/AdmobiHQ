"use client"

import { useMutation } from "@tanstack/react-query"
import type { UnsubscribeDto } from "@workspace/ops-contracts"
import { inboxCopy } from "@workspace/ops-contracts/notification-choices"
import { publicLinkProblem } from "@workspace/ops-contracts/public-links"

import { Button } from "@workspace/ui/components/button"

import { PublicMessage, PublicPage, usePublicLink } from "@/components/public-links/public-page"
import { publicLinkFetch, statusOf } from "@/lib/public-links-client"

/** What stays in the app, before and after the emails are turned off. */
const INBOX_NOTE = {
  always: ["You'll still get these messages in your Admobi inbox. ", " You still get them in your Admobi inbox."],
  sometimes: ["Messages we also send in the app stay in your inbox. ", " Messages we also send in the app stay in your inbox."],
  never: ["", ""],
} as const

export function PublicUnsubscribe({ token }: { token: string }) {
  const resource = `unsubscribe/${token}`
  const query = usePublicLink<UnsubscribeDto>("unsubscribe", resource)
  const turnOff = useMutation({ mutationFn: () => publicLinkFetch<UnsubscribeDto>(resource, {}) })
  const status = statusOf(turnOff.error)

  return (
    <PublicPage page="unsubscribe" query={query}>
      {({ type, label, subscribed, inSettings }) =>
        !subscribed || turnOff.isSuccess ? (
          <PublicMessage
            title="These emails are off"
            body={`We won't email you "${label}" any more.${INBOX_NOTE[inboxCopy(type)][1]}${inSettings === false ? "" : " You can turn the emails on again in the app, in Settings."}`}
          />
        ) : (
          <PublicMessage
            title={`Stop "${label}" emails?`}
            body={`${INBOX_NOTE[inboxCopy(type)][0]}We'll still email you about important things, like payments and security.`}
          >
            <Button className="h-11 justify-self-start" loading={turnOff.isPending} loadingText="Turning them off…" onClick={() => turnOff.mutate()}>
              Turn off these emails
            </Button>
            <p role="alert" className="text-sm text-destructive empty:hidden">
              {!turnOff.isError
                ? null
                : status === 404 || status === 429
                  ? `${publicLinkProblem("unsubscribe", status).title}. ${publicLinkProblem("unsubscribe", status).body}`
                  : "We don't know if that worked, so these emails may still be on. Please try again."}
            </p>
          </PublicMessage>
        )
      }
    </PublicPage>
  )
}
