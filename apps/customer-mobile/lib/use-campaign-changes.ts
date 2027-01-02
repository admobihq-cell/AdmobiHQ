import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
import type { CampaignCopyDto, CampaignCopyMode, CampaignDto, CreativeChangeDto } from "@workspace/ops-contracts"
import {
  artworkProblem,
  copyProblem,
  notSent,
  openChangeOf,
  outcomeUnknown,
  readUntilSeen,
  sameNameDrafts,
  type SendCheck,
} from "@workspace/ops-contracts/campaign-change-format"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import {
  cancelCreativeChange,
  copyCampaign,
  createCreativeChange,
  getCampaign,
  listCampaigns,
  timeoutSignal,
  uploadToStorage,
  type PickedCreative,
} from "@/lib/campaigns-client"
import { CAMPAIGNS_QUERY_KEY, detailKey, useInvalidate } from "@/lib/use-campaigns"

/**
 * New artwork on an approved campaign, and copies of a campaign. A lost connection doesn't say whether either went
 * through, so what they changed is read again first, and nothing can be pressed until that is done.
 *
 * The same as apps/customer-web/lib/use-campaign-changes.ts.
 */

const READ_MS = 20_000
// Offline a request fails now. Waiting for a connection would send it long after the press.
const networkMode = "always" as const

export type NewArtwork = { creativeId: number } & ({ file: PickedCreative } | { mediaAssetId: number })

export function useArtworkChange(campaignId: number) {
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const invalidate = useInvalidate()
  const mutationKey = ["artwork-change", campaignId]
  // `found` is kept from that reading: the change can move on while the message about it is still on the screen.
  const [reading, setReading] = useState<{ check: SendCheck; found: CreativeChangeDto | null }>({ check: "checking", found: null })

  /** `withdrawing`: the change they tried to withdraw. Otherwise they sent a new one. */
  async function readAgain(withdrawing?: number) {
    const isOpen = (c: CampaignDto) => {
      const open = openChangeOf(c)
      return withdrawing === undefined ? open !== null : open?.id === withdrawing
    }
    setReading({ check: "checking", found: null })
    try {
      const fresh = await readUntilSeen(
        () => getCampaign(getToken, campaignId, timeoutSignal(READ_MS)),
        (c) => isOpen(c) === (withdrawing === undefined),
      )
      queryClient.setQueryData(detailKey(campaignId), fresh)
      const found = withdrawing === undefined ? openChangeOf(fresh) : fresh.creative_changes?.find((c) => c.id === withdrawing)
      setReading({ check: "checked", found: found ?? null })
    } catch {
      setReading({ check: "unchecked", found: null })
    }
  }

  const shared = {
    mutationKey,
    networkMode,
    onSuccess: (saved: CreativeChangeDto) => {
      queryClient.setQueryData<CampaignDto>(detailKey(campaignId), (campaign) =>
        campaign && { ...campaign, creative_changes: [saved, ...(campaign.creative_changes ?? []).filter((c) => c.id !== saved.id)] },
      )
      invalidate(campaignId)
    },
    onError: (error: Error, sent: NewArtwork | number) => {
      if (outcomeUnknown(error)) void readAgain(typeof sent === "number" ? sent : undefined)
      // A refusal often means that the page is behind.
      else invalidate(campaignId)
    },
  }
  const send = useMutation({
    ...shared,
    mutationFn: async (input: NewArtwork) => {
      if ("mediaAssetId" in input) return createCreativeChange(getToken, campaignId, input)
      const upload = await uploadToStorage(getToken, input.file).catch((error: unknown) => {
        throw notSent(error)
      })
      return createCreativeChange(getToken, campaignId, { creativeId: input.creativeId, ...upload })
    },
  })
  const withdraw = useMutation({ ...shared, mutationFn: (changeId: number) => cancelCreativeChange(getToken, campaignId, changeId) })

  const error = send.error ?? withdraw.error
  const unsure = error !== null && outcomeUnknown(error) && reading.check !== "checked"
  // Counted across the app, so leaving the screen and coming back doesn't free the buttons.
  const running = useIsMutating({ mutationKey }) > 0
  const busy = running || unsure
  // Read at the press, not at the last render, so a fast second click finds the first.
  const taken = () => busy || queryClient.isMutating({ mutationKey }) > 0
  return {
    busy,
    sending: running && !withdraw.isPending,
    withdrawing: withdraw.isPending,
    problem: error && artworkProblem(error, send.error ? "send" : "withdraw", reading.check, reading.found),
    /** Set when the campaign couldn't be read again. */
    checkAgain: unsure && reading.check === "unchecked" ? () => void readAgain(send.error ? undefined : withdraw.variables) : null,
    clear: () => {
      if (busy) return
      send.reset()
      withdraw.reset()
    },
    send: (input: NewArtwork, onDone: () => void) => {
      if (taken()) return
      withdraw.reset()
      send.mutate(input, { onSuccess: onDone })
    },
    withdraw: (changeId: number, onDone: () => void) => {
      if (taken()) return
      send.reset()
      withdraw.mutate(changeId, { onSuccess: onDone })
    },
  }
}

export function useCopyCampaign(source: CampaignDto) {
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const invalidate = useInvalidate()
  const mutationKey = ["campaign-copy", source.id]
  const [reading, setReading] = useState<{ check: SendCheck; drafts: CampaignDto[] }>({ check: "checking", drafts: [] })
  // The campaigns there before sending: an older copy has the same name, and must not pass for the new one. Kept while
  // an answer is lost, so a second try still recognises the first one's copy.
  const before = useRef<ReadonlySet<number> | undefined>(undefined)

  async function readAgain() {
    setReading({ check: "checking", drafts: [] })
    try {
      const all = await readUntilSeen(
        () => listCampaigns(getToken, timeoutSignal(READ_MS)),
        (list) => sameNameDrafts(list, source, before.current).length > 0,
      )
      queryClient.setQueryData(CAMPAIGNS_QUERY_KEY, all)
      setReading({ check: "checked", drafts: sameNameDrafts(all, source, before.current) })
    } catch {
      setReading({ check: "unchecked", drafts: [] })
    }
  }

  const copy = useMutation({
    mutationKey,
    networkMode,
    mutationFn: async (mode: CampaignCopyMode) => {
      if (mode === "duplicate" && !before.current) {
        // Read now, because the list on hand can be old. Without an answer, that list is the best there is.
        const there = await listCampaigns(getToken, timeoutSignal(5_000)).catch(() => queryClient.getQueryData<CampaignDto[]>(CAMPAIGNS_QUERY_KEY))
        before.current = new Set(there?.map((c) => c.id))
      }
      return copyCampaign(getToken, source.id, mode)
    },
    onMutate: () => setReading({ check: "checking", drafts: [] }),
    onSuccess: ({ campaign }) => {
      before.current = undefined
      invalidate(campaign.id)
      invalidate(source.id)
    },
    onError: (error, mode) => {
      if (!outcomeUnknown(error)) {
        before.current = undefined
        invalidate(source.id)
      } else if (mode === "duplicate") void readAgain()
      // The API hands back the open draft of a linked kind, so there is nothing to look for.
      else setReading({ check: "checked", drafts: [] })
    },
  })

  const unsure = copy.error !== null && outcomeUnknown(copy.error) && reading.check !== "checked"
  const running = useIsMutating({ mutationKey }) > 0
  // Also after it worked, until the draft is open: a second press would make a second copy.
  const busy = running || unsure || copy.isSuccess
  return {
    busy,
    copying: running,
    /** The kind that `problem` is about. */
    mode: copy.error ? copy.variables : null,
    problem: copy.error && copyProblem(copy.error, copy.variables, reading.check, reading.drafts.length),
    /** After a lost connection: drafts that may be the copy. */
    drafts: reading.drafts,
    checkAgain: unsure && reading.check === "unchecked" ? () => void readAgain() : null,
    /** Starts over, for when they come back to the screen. Keeps an answer that is still unsure. */
    clear: () => {
      if (!running && !unsure) copy.reset()
    },
    /** For when a draft opens over this screen, which stays mounted underneath. */
    forget: () => copy.reset(),
    copy: (mode: CampaignCopyMode, onDone: (made: CampaignCopyDto) => void) => {
      if (busy || queryClient.isMutating({ mutationKey })) return
      copy.mutate(mode, { onSuccess: onDone })
    },
  }
}
