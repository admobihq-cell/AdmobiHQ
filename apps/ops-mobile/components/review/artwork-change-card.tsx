import { Button, Card, Icon, Notice, Pill, Sheet, Text, radii, type as typeScale, useUi, type Tone } from "@workspace/mobile-ui"
import type { CreativeChangeReviewInput, OpsCampaignDto } from "@workspace/ops-contracts"
import {
  LOADED_QUESTION,
  SECOND_PRESS_MS,
  artworkMoved,
  opsArtworkProblem,
  opsArtworkState,
  outcomeUnknown,
  readUntilSeen,
  type ArtworkOnScreen,
  type SendCheck,
} from "@workspace/ops-contracts/campaign-change-format"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { Pressable, View } from "react-native"

import { PhotoViewer, PrivateImage, type OpenPhoto } from "@/components/app/private-image"
import { Field, Label } from "@/components/ui"
import { ORG_SUSPENDED_APPROVE_ARTWORK } from "@workspace/ops-contracts/account-control-ui"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"

const TONES: Record<"good" | "warning" | "serious" | "neutral", Tone> = { good: "good", warning: "review", serious: "bad", neutral: "neutral" }

type Action = CreativeChangeReviewInput["action"]

const SHEETS: Record<Action, { title: string; confirm: string }> = {
  approve: { title: "Approve the new artwork?", confirm: "Approve" },
  reject: { title: "Reject the new artwork", confirm: "Send to advertiser" },
  loaded: { title: "Is the new artwork on the screens?", confirm: "Yes, it's playing" },
}

/** The latest new artwork on an approved campaign: check it, then say when it's playing. Nothing when there is none. */
export function ArtworkChangeCard({ campaign }: { campaign: OpsCampaignDto }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState<Action | null>(null)
  const [reason, setReason] = useState("")
  const [check, setCheck] = useState<SendCheck>("checking")
  const [photo, setPhoto] = useState<OpenPhoto | null>(null)
  const openedAt = useRef(0)
  const state = opsArtworkState(campaign)
  const changeId = state?.change.id

  const detailKey = ["campaigns", "detail", campaign.id]
  async function readAgain(lost: boolean) {
    setCheck("checking")
    try {
      const answered = (c: OpsCampaignDto) => {
        const now = opsArtworkState(c)
        return now?.change.id !== changeId || now?.step !== state?.step
      }
      queryClient.setQueryData(detailKey, await readUntilSeen(() => client.campaigns.get(campaign.id), (c) => !lost || answered(c)))
      setCheck("checked")
    } catch {
      setCheck("unchecked")
    }
  }

  const mutationKey = ["artwork-review", campaign.id]
  const review = useMutation({
    mutationKey,
    networkMode: "always",
    mutationFn: ({ changeId: id, body }: { changeId: number; body: CreativeChangeReviewInput }) =>
      client.campaigns.reviewCreativeChange(campaign.id, id, body),
    onSuccess: (saved) => {
      queryClient.setQueryData(detailKey, saved)
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] })
    },
    // Also after a refusal: someone else may have decided first, or the advertiser withdrew it.
    onError: (e) => void readAgain(outcomeUnknown(e)),
    // The sheet closes either way, so what happened is read on the card, next to where it stands now.
    onSettled: () => setAsking(null),
  })

  // What was on the card when they last looked. If it moves on, by a live update or a colleague, an open step closes:
  // a decision about one file must never land on the next.
  const onScreen: ArtworkOnScreen | null = state ? { changeId: state.change.id, name: state.change.new_name, step: state.step } : null
  const [was, setWas] = useState(onScreen)
  const [moved, setMoved] = useState<string | null>(null)
  if (!review.isPending && (was?.changeId !== onScreen?.changeId || was?.step !== onScreen?.step)) {
    setWas(onScreen)
    const note = was && artworkMoved(was, state, asking !== null)
    if (note) {
      setMoved(note)
      setAsking(null)
      setReason("")
    }
  }
  // A press just after other artwork took its place was meant for the one before.
  const replacedAt = useRef(0)
  const lastId = useRef(changeId)
  useEffect(() => {
    if (lastId.current !== undefined && lastId.current !== changeId) replacedAt.current = Date.now()
    lastId.current = changeId
  }, [changeId])

  if (!state || changeId === undefined) return null
  const { change } = state
  const file = change.new_file
  const old = campaign.creatives.find((c) => c.id === change.old_creative_id)
  // An error about the artwork before this one says nothing about this one.
  const error = review.variables?.changeId === changeId ? review.error : null
  // Until we know where it stands, nothing is pressed again.
  const unsure = error !== null && outcomeUnknown(error) && check !== "checked"
  const busy = review.isPending || unsure
  // Read at the press, not at the last render, so a fast second press finds the first.
  const taken = () => busy || queryClient.isMutating({ mutationKey }) > 0 || Date.now() - replacedAt.current < SECOND_PRESS_MS
  const needsReason = asking === "reject" && reason.trim().length < 3

  const ask = (next: Action) => {
    if (taken()) return
    setMoved(null)
    review.reset()
    setReason("")
    openedAt.current = Date.now()
    setAsking(next)
  }
  const close = () => {
    if (!review.isPending) setAsking(null)
  }
  const send = () => {
    // A quick second tap on the button that opened the sheet lands here.
    if (!asking || taken() || needsReason || Date.now() - openedAt.current < SECOND_PRESS_MS) return
    review.mutate({ changeId, body: asking === "reject" ? { action: "reject", reason: reason.trim() } : { action: asking } })
  }

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <Text style={typeScale.row} accessibilityRole="header">
          New artwork
        </Text>
        <Pill label={state.label} tone={TONES[state.tone]} />
      </View>
      <Text style={typeScale.body}>{state.detail}</Text>
      {state.reason ? <Notice tone="neutral" icon="message-square" title={state.reason} /> : null}

      {file && state.step ? (
        <View style={{ flexDirection: "row", gap: 12 }}>
          {old ? (
            <Side
              label="On the campaign now"
              name={change.old_name}
              isVideo={old.resource_type === "video"}
              uri={client.campaigns.creativeFileUrl(campaign.id, old.id)}
              onOpen={setPhoto}
            />
          ) : null}
          <Side
            label="New"
            name={[change.new_name, file.duration_seconds ? `${Number(file.duration_seconds).toFixed(1)}s` : null].filter(Boolean).join(" · ")}
            isVideo={file.resource_type === "video"}
            uri={client.campaigns.creativeChangeFileUrl(campaign.id, change.id)}
            onOpen={setPhoto}
          />
        </View>
      ) : null}
      {file?.resource_type === "video" && state.step === "review" ? (
        <Text style={{ ...typeScale.meta, color: ui.muted }}>Watch the new video before you approve it.</Text>
      ) : null}

      {moved ? (
        <View accessibilityLiveRegion="polite">
          <Notice tone="review" title={moved} />
        </View>
      ) : null}
      {error ? (
        <View style={{ gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          <Notice tone="review" title={opsArtworkProblem(error, formatOpsError(error, API_URL), check)} />
          {unsure && check === "unchecked" ? <Button kind="secondary" size="medium" label="Check again" onPress={() => void readAgain(true)} /> : null}
        </View>
      ) : null}

      {state.step === "review" && campaign.org_suspended ? <Notice tone="review" icon="slash" title={ORG_SUSPENDED_APPROVE_ARTWORK} /> : null}
      {state.step === "review" ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button label="Reject" kind="dangerSoft" size="medium" disabled={busy} onPress={() => ask("reject")} />
          <Button label="Approve" size="medium" style={{ flex: 1 }} disabled={busy || campaign.org_suspended} onPress={() => ask("approve")} />
        </View>
      ) : state.step === "load" ? (
        <Button label="Mark as loaded" size="medium" disabled={busy} onPress={() => ask("loaded")} />
      ) : null}

      <Sheet
        visible={asking !== null}
        onClose={close}
        title={asking ? SHEETS[asking].title : ""}
        footer={
          asking ? (
            <>
              <Button
                sends
                label={SHEETS[asking].confirm}
                kind={asking === "reject" ? "danger" : "primary"}
                loading={review.isPending}
                disabled={needsReason || busy}
                onPress={send}
              />
              <Button label={asking === "loaded" ? "Not yet" : "Cancel"} kind="text" disabled={review.isPending} onPress={close} />
            </>
          ) : undefined
        }
      >
        {asking === "reject" ? (
          <>
            <Notice tone="review" icon="info" title="The advertiser will see this reason word for word. The old artwork stays on." />
            <View>
              <Label>Reason</Label>
              <Field
                value={reason}
                onChangeText={setReason}
                placeholder="Why can't this artwork be used?"
                accessibilityLabel="Reason"
                autoCapitalize="sentences"
                maxLength={2000}
                multiline
                editable={!review.isPending}
              />
            </View>
          </>
        ) : (
          <Text style={typeScale.body}>
            {asking === "loaded"
              ? LOADED_QUESTION
              : `"${change.new_name}" can then be loaded on the screens in place of "${change.old_name}". The old artwork stays on until you mark the new one as loaded.`}
          </Text>
        )}
      </Sheet>
      <PhotoViewer photo={photo} onClose={() => setPhoto(null)} />
    </Card>
  )
}

function Side({ label, name, uri, isVideo, onOpen }: { label: string; name: string; uri: string; isVideo: boolean; onOpen: (photo: OpenPhoto) => void }) {
  const ui = useUi()
  const frame = { height: 96, borderRadius: radii.compact, borderWidth: 1, borderColor: ui.border, backgroundColor: ui.fill, overflow: "hidden" } as const
  return (
    <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
      <Text style={{ ...typeScale.meta, fontWeight: "600" }}>{label}</Text>
      {isVideo ? (
        <Pressable
          onPress={() => onOpen({ uri, label: name, video: true })}
          accessibilityRole="button"
          accessibilityLabel={`${label}. Play video`}
          style={{ ...frame, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="play-circle" size={28} color={ui.muted} />
        </Pressable>
      ) : (
        <Pressable onPress={() => onOpen({ uri, label: name })} accessibilityRole="imagebutton" accessibilityLabel={`${label}. Open full size`} style={frame}>
          <PrivateImage key={uri} uri={uri} label={name} contentFit="contain" style={{ flex: 1 }} />
        </Pressable>
      )}
      <Text style={{ ...typeScale.meta, color: ui.muted }} numberOfLines={2}>
        {name}
      </Text>
    </View>
  )
}
