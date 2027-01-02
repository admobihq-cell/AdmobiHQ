import { useRef, useState } from "react"
import { useLocalSearchParams, useRouter } from "expo-router"
import { View } from "react-native"
import { Button, Card, Divided, Notice, Row, Sheet, Text, type, useUi, type IconName, useBlockedReason } from "@workspace/mobile-ui"
import {
  CAMPAIGN_COPY_LABELS,
  CAMPAIGN_COPY_MODES,
  campaignCopyModes,
  type CampaignCopyDto,
  type CampaignCopyMode,
  type CampaignDto,
} from "@workspace/ops-contracts"
import { COPY_HINTS, SECOND_PRESS_MS, copyStep, requestedCopyMode } from "@workspace/ops-contracts/campaign-change-format"
import { shortTimestamp } from "@workspace/ops-contracts/campaign-flight"

import { useFlagState } from "@/lib/flags"
import { useCopyCampaign } from "@/lib/use-campaign-changes"
import { useOrgPermissions } from "@/lib/use-org"

const ICONS: Record<CampaignCopyMode, IconName> = { duplicate: "copy", extend: "calendar", add_budget: "plus-circle" }

/** What went wrong with a copy, and how to find out more. */
function CopyProblem({ copier, onOpen }: { copier: ReturnType<typeof useCopyCampaign>; onOpen: (id: number) => void }) {
  if (!copier.problem) return null
  return (
    <View style={{ gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Notice tone="review" title={copier.problem} />
      {copier.drafts.length > 0 ? (
        <Card flush>
          <Divided>
            {copier.drafts.map((draft) => (
              <Row key={draft.id} title={`Draft #${draft.id}`} detail={`Made ${shortTimestamp(draft.created_at)}`} onPress={() => onOpen(draft.id)} />
            ))}
          </Divided>
        </Card>
      ) : null}
      {copier.checkAgain ? <Button kind="secondary" size="medium" label="Check again" onPress={copier.checkAgain} /> : null}
    </View>
  )
}

/**
 * Duplicate, Extend and Add budget. Each asks first, then opens the normal booking steps on the new draft. A link with
 * `?copy=duplicate` opens the question too, and never makes a copy by itself.
 */
export function CampaignCopy({ campaign }: { campaign: CampaignDto }) {
  const ui = useUi()
  const router = useRouter()
  const requested = requestedCopyMode(useLocalSearchParams<{ copy?: string }>().copy)
  const { can, isLoading } = useOrgPermissions()
  const flag = useFlagState("campaign_copies")
  const copier = useCopyCampaign(campaign)
  const blocked = useBlockedReason() !== null
  const [pressed, setPressed] = useState<CampaignCopyMode | null>(null)
  const [made, setMade] = useState<CampaignCopyDto | null>(null)
  const openedAt = useRef(0)

  // Until both are known, nothing is offered or refused.
  if (isLoading || flag.pending) return null
  if (!flag.on || !can("campaigns:write")) {
    return requested ? (
      <Notice
        tone="neutral"
        icon="info"
        title={
          flag.on
            ? "Your role can't make campaigns. Ask an admin to run this one again."
            : "Campaigns can't be copied right now. Create a new one instead."
        }
      />
    ) : null
  }

  const modes = campaignCopyModes(campaign)
  const mode = pressed ?? (requested && modes.includes(requested) ? requested : requested && "duplicate")
  const words = mode && copyStep(mode, can("campaigns:submit"))

  function close() {
    if (copier.copying) return
    setPressed(null)
    setMade(null)
    // Otherwise coming back from the draft would ask again.
    if (requested) router.setParams({ copy: undefined })
    copier.clear()
  }

  function openDraft(id: number) {
    setPressed(null)
    setMade(null)
    if (requested) router.setParams({ copy: undefined })
    copier.forget()
    router.push({ pathname: "/campaigns/new", params: { id: String(id) } })
  }

  return (
    <>
      {campaign.status === "draft" ? null : (
        <View style={{ gap: 10 }}>
          <Text style={type.card} accessibilityRole="header">
            Run more of this campaign
          </Text>
          <Card flush>
            <Divided>
              {CAMPAIGN_COPY_MODES.filter((m) => modes.includes(m)).map((m) => (
                <Row
                  key={m}
                  icon={ICONS[m]}
                  title={CAMPAIGN_COPY_LABELS[m]}
                  detail={COPY_HINTS[m]}
                  onPress={
                    copier.busy || blocked
                      ? undefined
                      : () => {
                          openedAt.current = Date.now()
                          setPressed(m)
                        }
                  }
                />
              ))}
            </Divided>
          </Card>
          {/* Closing the question doesn't answer it, and the rows stay off until it is answered. */}
          {mode === null ? <CopyProblem copier={copier} onOpen={openDraft} /> : null}
          {campaign.flight_phase === "completed" ? (
            <Text style={{ ...type.meta, color: ui.muted }}>This campaign has ended, so it can&apos;t be extended.</Text>
          ) : null}
        </View>
      )}

      <Sheet
        visible={mode !== null}
        onClose={close}
        title={made ? (made.existing ? "You already have a draft for this" : "Your draft is ready") : (words?.title ?? "")}
        footer={
          made ? (
            <>
              <Button label="Open the draft" onPress={() => openDraft(made.campaign.id)} />
              <Button kind="text" label="Later" onPress={close} />
            </>
          ) : mode && words ? (
            <>
              <Button
                sends
                label={copier.mode === mode && copier.drafts.length > 0 ? "Make another copy" : words.confirm}
                disabled={copier.busy}
                loading={copier.copying}
                onPress={() => {
                  // A quick second tap on the row lands here.
                  if (Date.now() - openedAt.current < SECOND_PRESS_MS) return
                  copier.copy(mode, (result) => {
                    if (result.existing || result.warnings.length > 0) setMade(result)
                    else openDraft(result.campaign.id)
                  })
                }}
              />
              <Button kind="text" label="Cancel" disabled={copier.copying} onPress={close} />
            </>
          ) : undefined
        }
      >
        {made ? (
          <>
            <Text style={type.body}>
              {made.existing ? `We didn't make another. "${made.campaign.name}" is still open.` : `"${made.campaign.name}" is in your campaigns.`}
              {made.warnings.length > 0 ? " Check this before you send it:" : ""}
            </Text>
            {made.warnings.map((warning) => (
              <Notice key={warning} tone="review" title={warning} />
            ))}
          </>
        ) : (
          <>
            {words?.body.map((line) => (
              <Text key={line} style={type.body}>
                {line}
              </Text>
            ))}
            {copier.mode === mode ? <CopyProblem copier={copier} onOpen={openDraft} /> : null}
          </>
        )}
      </Sheet>
    </>
  )
}
