import * as Clipboard from "expo-clipboard"
import { useRef, useState, useSyncExternalStore } from "react"
import { Share, View } from "react-native"
import { BlockableButton, Button, Card, Divided, LoadError, Notice, Pill, Sheet, SkeletonRows, Text, type, useBlockedReason, useUi } from "@workspace/mobile-ui"
import { SECOND_PRESS_MS } from "@workspace/ops-contracts/campaign-change-format"
import { CANCEL_QUESTION, COPY_NOW, SHARE_INTRO, canShareReport, shareLinkRows } from "@workspace/ops-contracts/report-sharing-ui"

import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { uiTone } from "@/lib/campaign-view"
import { usePlatformFlag } from "@/lib/flags"
import { reportSharing } from "@/lib/report-share-client"
import { useOrgPermissions } from "@/lib/use-org"

/** Links that let someone without an account open this report. */
export function ReportShare({ campaign }: { campaign: { id: number; name: string; status: string; startsOn: string | null; endsOn: string | null } }) {
  const on = usePlatformFlag("campaign_reports")
  const { can } = useOrgPermissions()
  if (!on || !canShareReport(campaign) || !can("reports:read")) return null
  return <ShareLinks key={campaign.id} campaign={campaign} canChange={can("campaigns:write")} />
}

function ShareLinks({ campaign, canChange }: { campaign: { id: number; name: string }; canChange: boolean }) {
  const ui = useUi()
  const blocked = useBlockedReason()
  const getToken = useTokenGetter()
  const [store] = useState(() => reportSharing(getToken, campaign.id))
  const state = useSyncExternalStore(store.subscribe, store.get, store.get)
  const [open, setOpen] = useState(false)
  /** The link they're asked about: it takes over the sheet, because two sheets can't be open at once on iOS. */
  const [asking, setAsking] = useState<number | null>(null)
  /** About copying or sharing one link, so it goes away when there is another. */
  const [told, setTold] = useState<{ id: number; text: string } | null>(null)
  const shownAt = useRef(0)
  const step = () => {
    shownAt.current = Date.now()
  }
  // The second tap of a double tap lands on whatever has taken the first one's place.
  const tooSoon = () => Date.now() - shownAt.current < SECOND_PRESS_MS
  const rows = shareLinkRows(state.links, new Date(), { suspended: blocked !== null })
  const made = state.made
  const url = made?.url
  const note = told && told.id === made?.id ? told.text : null

  function close() {
    if (state.cancelling !== null) return
    setOpen(false)
    setAsking(null)
    setTold(null)
  }

  async function make() {
    if (tooSoon()) return
    await store.make()
    step()
  }

  async function cancel() {
    if (asking === null || tooSoon()) return
    await store.cancel(asking)
    setAsking(null)
    step()
  }

  return (
    <>
      <Button
        kind="secondary"
        icon="link"
        label="Share link"
        onPress={() => {
          step()
          store.clearProblem()
          void store.load()
          setOpen(true)
        }}
      />
      <Sheet
        visible={open}
        onClose={close}
        title={asking === null ? "Share this report" : CANCEL_QUESTION.title}
        footer={
          asking !== null ? (
            <>
              <Button sends kind="danger" label={CANCEL_QUESTION.confirm} loading={state.cancelling !== null} onPress={() => void cancel()} />
              <Button kind="text" label={CANCEL_QUESTION.keep} disabled={state.cancelling !== null} onPress={() => !tooSoon() && setAsking(null)} />
            </>
          ) : canChange && state.status === "ready" ? (
            <BlockableButton
              sends
              kind={url ? "secondary" : "primary"}
              label={url ? "Make another link" : "Make a link"}
              loading={state.busy && !state.unsure}
              disabled={state.unsure}
              onPress={() => void make()}
            />
          ) : undefined
        }
      >
        {asking !== null ? (
          <Text style={type.body}>{CANCEL_QUESTION.body}</Text>
        ) : (
          <>
            <Text style={{ ...type.body, color: ui.muted }}>{SHARE_INTRO}</Text>
            {canChange && blocked ? <Notice tone="neutral" icon="info" title={blocked} detail="You can still cancel a link." /> : null}
            {made ? (
              <Card>
                <Text style={type.row}>Your link is ready</Text>
                <Text style={{ ...type.meta, color: ui.muted }}>{COPY_NOW}</Text>
                <Text selectable style={type.meta}>
                  {made.url}
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button
                    size="medium"
                    icon="copy"
                    label={note === "Copied" ? "Copied" : "Copy link"}
                    onPress={() =>
                      void Clipboard.setStringAsync(made.url).then(
                        () => setTold({ id: made.id, text: "Copied" }),
                        () => setTold({ id: made.id, text: "We couldn't copy it. Hold the address to select it, or use Share." }),
                      )
                    }
                  />
                  <Button
                    size="medium"
                    kind="secondary"
                    icon="share-2"
                    label="Share"
                    onPress={() =>
                      void Share.share({ message: made.url }).catch(() =>
                        setTold({ id: made.id, text: "We couldn't open sharing. Copy the link instead." }),
                      )
                    }
                  />
                </View>
                {note && note !== "Copied" ? <Text style={{ ...type.meta, color: ui.muted }}>{note}</Text> : null}
              </Card>
            ) : null}
            {state.problem ? (
              <View style={{ gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                <Notice tone="review" title={state.problem} />
                {state.unsure ? (
                  <Button kind="secondary" size="medium" label="Check again" loading={state.busy} onPress={() => void store.checkAgain()} />
                ) : null}
              </View>
            ) : null}
            {state.status === "error" ? (
              <LoadError message="We couldn't load the links." onRetry={() => void store.load()} />
            ) : (
              <View style={{ gap: 8 }}>
                <Text style={type.card} accessibilityRole="header">
                  Links
                </Text>
                {state.status === "loading" ? (
                  <Card flush>
                    <SkeletonRows count={2} lead="none" />
                  </Card>
                ) : rows.length === 0 ? (
                  <Text style={{ ...type.body, color: ui.muted }}>No links yet.</Text>
                ) : (
                  <Card flush>
                    <Divided>
                      {rows.map((row) => (
                        <View key={row.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10, minHeight: 64 }}>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text style={type.body}>{row.title}</Text>
                            <Text style={{ ...type.meta, color: ui.muted }}>{row.detail}</Text>
                          </View>
                          {row.active && canChange ? (
                            <Button
                              kind="secondary"
                              size="medium"
                              label="Cancel"
                              accessibilityHint={`Cancels the link ${row.title.toLowerCase()}`}
                              onPress={() => {
                                step()
                                store.clearProblem()
                                setAsking(row.id)
                              }}
                            />
                          ) : (
                            <Pill tone={uiTone(row.tone)} label={row.label} />
                          )}
                        </View>
                      ))}
                    </Divided>
                  </Card>
                )}
                {canChange ? null : (
                  <Text style={{ ...type.meta, color: ui.muted }}>Your role can see these links, but can&apos;t make or cancel them.</Text>
                )}
              </View>
            )}
          </>
        )}
      </Sheet>
    </>
  )
}
