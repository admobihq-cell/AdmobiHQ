import { useEffect, useRef, useState, type ReactNode } from "react"
import { usePreventRemove } from "@react-navigation/native"
import { useMutation } from "@tanstack/react-query"
import { useNavigation, useRouter } from "expo-router"
import { Alert, Pressable, View } from "react-native"
import {
  Button,
  Card,
  Chip,
  Divided,
  Icon,
  InfoRow,
  LoadError,
  Notice,
  Screen,
  Sheet,
  StackHeader,
  Text,
  TourTarget,
  TextInput,
  radii,
  type,
  useUi,
  BlockableButton,
  useBlockedReason,
  ShowAmounts,
} from "@workspace/mobile-ui"
import {
  CAMPAIGN_FORMATS,
  CAMPAIGN_MARKETS,
  CAMPAIGN_OBJECTIVES,
  CAMPAIGN_OBJECTIVE_LABELS,
  DAYPARTS,
  DAYPART_LABELS,
  DEFAULT_SLOT_SECONDS,
  bikeSidesOptions,
  budgetLeftToBookKes,
  campaignDayparts,
  describeCampaignObjectives,
  dueNowKes,
  formatKes,
  joinCampaignList,
  missingPanels,
  nairobiDay,
  previewBooking,
  slotLengthOptions,
  splitCampaignList,
  toggleCampaignListItem,
  type CampaignDto,
  type CampaignFormat,
  type Daypart,
} from "@workspace/ops-contracts"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"
import { cleanKes, kesValue } from "@workspace/ops-contracts/wallet"

import { OrgNotice } from "@/components/account-gate"
import { BudgetResult } from "@/components/campaigns/budget-result"
import { CreativePicker, PANEL_NAME } from "@/components/campaigns/creative-picker"
import { FlightPickerSheet } from "@/components/campaigns/flight-picker-sheet"
import { FootfallPicker } from "@/components/campaigns/footfall-picker"
import { Stepper } from "@/components/campaigns/stepper"
import { AmountField } from "@/components/wallet/amount-field"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { daysBetween, parseDayIso, toDayIso } from "@/lib/campaign-calendar"
import { isSpaceRefusal } from "@/lib/campaigns-client"
import { FORMAT_NAMES } from "@/lib/campaign-view"
import { checkoutCampaign, dueKesOf, openCheckout, owedKesOf } from "@/lib/payments"
import { useFinanceSummary } from "@/lib/use-analytics"
import {
  formatCampaignError,
  useCampaign,
  useCreateCampaign,
  useSlots,
  useSubmitCampaign,
  useUpdateCampaign,
} from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

const STEPS = ["Brief", "Artwork", "Budget", "Review"] as const
const AUTOSAVE_MS = 800

const FORMAT_CHOICES: Record<CampaignFormat, { label: string; detail: string }> = {
  taxi_top: { label: "Taxi tops", detail: "Wide 3:1" },
  delivery_bike: { label: "Bikes", detail: "Square 1:1" },
  both: { label: "Both", detail: "Two artworks" },
}

/** Which steps the campaign already satisfies, so someone resuming a draft
 * lands on the first thing actually missing rather than back at step one. */
function firstIncompleteStep(campaign: CampaignDto | null): number {
  if (!campaign?.name || !campaign.market || !campaign.format) return 0
  if (missingPanels(campaign.format as CampaignFormat, campaign.creatives).length > 0) return 1
  if (!campaign.budget_kes || !campaign.starts_on || !campaign.ends_on) return 2
  return 3
}

const dayLabel = (iso: string) =>
  parseDayIso(iso).toLocaleDateString("en-KE", { weekday: "short", day: "numeric", month: "short" })

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const ui = useUi()
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
        <Text style={type.label}>{label}</Text>
        {hint ? <Text style={{ ...type.meta, color: ui.muted }}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  )
}

export function CampaignWizard({
  initialCampaign,
  initialStartsOn,
  initialEndsOn,
}: {
  initialCampaign: CampaignDto | null
  initialStartsOn?: string | null
  initialEndsOn?: string | null
}) {
  const ui = useUi()
  const router = useRouter()
  const getToken = useTokenGetter()
  const create = useCreateCampaign()
  const update = useUpdateCampaign()
  const submit = useSubmitCampaign()
  // The server enforces campaigns:submit; hiding it here stops a Member from
  // filling in the whole wizard only to be refused at the last step.
  const { can } = useOrgPermissions()
  const canSubmit = can("campaigns:submit")
  const blocked = useBlockedReason() !== null
  // Display only: the server decides, and its 402 carries the real figure.
  const finance = useFinanceSummary({ range: "30d" }, { enabled: can("billing:read") })

  const [campaign, setCampaign] = useState<CampaignDto | null>(initialCampaign)
  const [step, setStep] = useState(() => firstIncompleteStep(initialCampaign))
  const [name, setName] = useState(initialCampaign?.name ?? "")
  const [markets, setMarkets] = useState<string[]>(() => splitCampaignList(initialCampaign?.market))
  const [format, setFormat] = useState<CampaignFormat>((initialCampaign?.format as CampaignFormat) ?? "taxi_top")
  const [objectives, setObjectives] = useState<string[]>(() => splitCampaignList(initialCampaign?.objective))
  const [corridors, setCorridors] = useState(initialCampaign?.corridors ?? "")
  const [budget, setBudget] = useState(
    initialCampaign?.budget_kes ? cleanKes(String(Number(initialCampaign.budget_kes)), true) : "",
  )
  const [startsOn, setStartsOn] = useState(initialCampaign?.starts_on ?? initialStartsOn ?? "")
  const [endsOn, setEndsOn] = useState(initialCampaign?.ends_on ?? initialEndsOn ?? "")
  const [slotSeconds, setSlotSeconds] = useState(initialCampaign?.slot_seconds ?? DEFAULT_SLOT_SECONDS)
  const [dayparts, setDayparts] = useState<Daypart[]>(() => campaignDayparts(initialCampaign?.dayparts))
  const [bikes, setBikes] = useState(initialCampaign?.bikes ?? 1)
  const [bikeSides, setBikeSides] = useState(initialCampaign?.bike_sides ?? 1)
  const [problem, setProblem] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  /** Set by a 402: what's really due, and how much of it is an old debt. */
  const [serverDue, setServerDue] = useState<{ due: number; owed: number } | null>(null)
  const [paying, setPaying] = useState(false)

  const market = joinCampaignList(markets)
  const budgetKes = kesValue(budget)
  const ended = !!endsOn && endsOn < toDayIso(new Date())
  // Paying for a campaign fixes its budget; the server refuses any other figure.
  const budgetLocked = !!campaign?.funded_at

  const hasScreens = format !== "delivery_bike"
  const hasBikes = format !== "taxi_top"
  const today = nairobiDay(new Date())
  const firstDay = startsOn && startsOn < today ? today : startsOn
  const slots = useSlots({
    market: hasScreens ? market : null,
    from: firstDay,
    to: endsOn,
    campaignId: campaign?.id ?? null,
  })
  const preview = previewBooking({
    format,
    market,
    dayparts: joinCampaignList(dayparts),
    slotSeconds,
    // A paid campaign that already ran for some days has only the rest of its budget left to book.
    budgetKes: budgetLeftToBookKes({
      budgetKes: budgetKes,
      spentKes: slots.data?.spent?.kes ?? 0,
      spentDays: slots.data?.spent?.days ?? [],
      startsOn,
      endsOn,
      today,
      share: budgetLocked,
    }),
    bikes: hasBikes ? bikes : null,
    bikeSides,
    from: firstDay,
    to: endsOn,
    cells: slots.data?.cells,
  })

  // Uploads and removals refresh the detail query; the artwork shown here follows it.
  const live = useCampaign(campaign?.id ?? null)
  const creatives = live.data?.creatives ?? campaign?.creatives ?? []
  const missing = campaign ? missingPanels(format, creatives) : []
  const missingLabels = missing.map((spec) => PANEL_NAME[spec.format].toLowerCase()).join(" and ")

  // ---- Saving ---------------------------------------------------------------------------------

  /** The whole form. Empty is null (or "" for the notes), which clears the field on the server. */
  function payload(): Record<string, unknown> {
    const dated = startsOn && endsOn
    return {
      name: name.trim() || "Untitled campaign",
      format,
      market: market || null,
      objective: joinCampaignList(objectives) || null,
      corridors: corridors.trim(),
      budget_kes: budgetKes > 0 ? budgetKes : null,
      starts_on: dated ? startsOn : null,
      ends_on: dated ? endsOn : null,
      ...(hasScreens ? { slot_seconds: slotSeconds, dayparts: joinCampaignList(dayparts) || null } : null),
      bikes: hasBikes ? bikes : null,
      bike_sides: hasBikes ? bikeSides : null,
    }
  }

  const idRef = useRef(initialCampaign?.id ?? null)
  const savedRef = useRef<Record<string, unknown>>(
    // An older draft may have no bike count: the 1 shown here still has to be saved.
    initialCampaign ? { ...payload(), bikes: initialCampaign.bikes, bike_sides: initialCampaign.bike_sides } : {},
  )
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  /** Saves run one after another: two at once would create the draft twice, or land out of order. */
  function save(): Promise<boolean> {
    const run = async () => {
      const form = payload()
      // Only what changed here, so a teammate's edits to the other fields survive.
      const data = Object.fromEntries(
        Object.entries(form).filter(([key, value]) => (idRef.current ? value !== savedRef.current[key] : value)),
      )
      if (idRef.current && Object.keys(data).length === 0) return true
      try {
        const saved = idRef.current
          ? await update.mutateAsync({ id: idRef.current, data: data as never })
          : await create.mutateAsync(data as never)
        idRef.current = saved.id
        savedRef.current = form
        setCampaign(saved)
        return true
      } catch {
        return false
      }
    }
    const next = queue.current.then(run)
    queue.current = next
    return next
  }

  // Keep the server's copy current once there's a name, so closing the app loses nothing.
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })
  const draft = JSON.stringify([name, market, format, objectives, corridors, budget, startsOn, endsOn, slotSeconds, dayparts, bikes, bikeSides])
  const [firstDraft] = useState(draft)
  useEffect(() => {
    if (blocked || (!name.trim() && !idRef.current)) return
    const timer = setTimeout(() => void saveRef.current(), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [draft, name, blocked])

  /** Runs one press at a time, with the button showing it. */
  async function pressing(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }

  const leaving = useRef(false)
  const leave = () => {
    leaving.current = true
    if (router.canGoBack()) router.back()
    else router.replace("/campaigns")
  }

  const saveAndClose = () =>
    pressing(async () => {
      if (!name.trim() && !campaign) return setProblem("Give this campaign a name before saving a draft.")
      setProblem(null)
      if (await save()) leave()
    })

  /** Closing never throws work away silently: a named draft is saved on the way out, or the person decides. */
  const close = () =>
    pressing(async () => {
      if (!name.trim() && !campaign) return leave()
      if (await save()) return leave()
      Alert.alert("We couldn't save your changes", "You can stay and try again, or leave without them.", [
        { text: "Keep editing", style: "cancel" },
        { text: "Leave without saving", style: "destructive", onPress: leave },
      ])
    })

  const goBack = () => {
    // Saving or submitting: what it answers belongs to this step.
    if (busy) return
    setProblem(null)
    if (step > 0) setStep(step - 1)
    else void close()
  }
  // The edge swipe and Android's back do what the header button does: one step at a time, and out
  // of the first step only once the draft is saved. Our own exits pass straight through.
  const navigation = useNavigation()
  usePreventRemove(step > 0 || draft !== firstDraft, ({ data }) => {
    const swipedBack = data.action.type === "GO_BACK" || data.action.type === "POP"
    if (leaving.current || !swipedBack) navigation.dispatch(data.action)
    else goBack()
  })

  const next = () =>
    pressing(async () => {
      if (step === 0 && !name.trim()) return setProblem("Give this campaign a name.")
      if (step === 0 && markets.length === 0) return setProblem("Pick at least one market.")
      if (step === 2 && (!startsOn || !endsOn)) return setProblem("Pick your dates.")
      if (step === 2 && ended) return setProblem("Those dates have passed. Pick new ones.")
      if (step === 2 && !(budgetKes > 0)) return setProblem("Enter a budget.")
      if (step === 2 && markets.length === 0) return setProblem("Pick at least one area.")
      if (step === 2 && hasScreens && dayparts.length === 0) return setProblem("Pick at least one time of day.")
      if (step === 2 && preview?.refusal) return setProblem("This budget can't be booked yet. See what to change below.")
      setProblem(null)
      if (await save()) setStep(step + 1)
    })

  // ---- Submitting -----------------------------------------------------------------------------

  const available = finance.data ? (finance.data.availableKes ?? 0) : null
  // Already paid for (sent back for changes) owes nothing. Otherwise the server's figure wins;
  // without billing access we only learn it on submit.
  const funded = !!campaign?.funded_at && serverDue === null
  const due = serverDue?.due ?? (funded ? 0 : available === null ? null : dueNowKes((budgetKes || 0) - (slots.data?.spent?.kes ?? 0), available))
  const owed = serverDue?.owed ?? (funded ? 0 : Math.max(0, -(available ?? 0)))

  /** What they planned can't be booked after all, usually because the space just went: say why and show what's left. */
  function backToPlanning(error: unknown) {
    setPaying(false)
    void slots.refetch()
    setProblem(formatCampaignError(error))
    setStep(2)
  }

  const send = () =>
    pressing(async () => {
      if (!campaign || !(await save())) return
      // Always ask the server: what we know about the wallet may be out of date either way.
      try {
        await submit.mutateAsync(campaign.id)
        router.replace(`/campaigns/${campaign.id}`)
      } catch (error) {
        // The wallet doesn't cover it: show what's due and offer to pay.
        if (isSpaceRefusal(error)) return backToPlanning(error)
        const dueNow = dueKesOf(error)
        if (dueNow === null || dueNow <= 0) return
        setServerDue({ due: dueNow, owed: owedKesOf(error) })
        setPaying(true)
      }
    })

  const pay = useMutation({
    mutationFn: () => checkoutCampaign(getToken, campaign!.id),
    onSuccess: (start) => {
      setPaying(false)
      void openCheckout(router, start, { replace: true })
    },
    onError: (error) => {
      if (isSpaceRefusal(error)) backToPlanning(error)
    },
  })

  const saveError = create.error ?? update.error
  const submitError = submit.error && dueKesOf(submit.error) === null && !isSpaceRefusal(submit.error) ? submit.error : null
  const days = startsOn && endsOn ? daysBetween(startsOn, endsOn) + 1 : 0
  const ready = missing.length === 0 && budgetKes > 0 && days > 0 && !ended && !!market && !!name.trim()

  const draftButton = (
    <BlockableButton sends kind="secondary" label="Save draft" disabled={busy} onPress={() => void saveAndClose()} />
  )

  return (
    <ShowAmounts>
      <Screen
        key={step}
        header={
          <View>
            <StackHeader
              title={step === 0 ? (initialCampaign ? "Edit campaign" : "New campaign") : name.trim() || "New campaign"}
              close={step === 0}
              onBack={goBack}
            />
            <TourTarget id="wizard-steps">
              <View
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={`Step ${step + 1} of ${STEPS.length}, ${STEPS[step]}`}
                style={{ paddingHorizontal: 20, paddingBottom: 10, gap: 8 }}
              >
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {STEPS.map((label, i) => (
                    <View key={label} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= step ? ui.ink : ui.track }} />
                  ))}
                </View>
                <Text style={{ ...type.meta, color: ui.muted }}>
                  Step {step + 1} of {STEPS.length} · <Text style={{ ...type.meta, fontWeight: "700" }}>{STEPS[step]}</Text>
                </Text>
              </View>
            </TourTarget>
          </View>
        }
        footer={
          step === 3 ? (
            <>
              {draftButton}
              {canSubmit ? (
                <BlockableButton
                  sends
                  label={due !== null && due > 0 ? "Pay and submit" : "Submit for review"}
                  loading={busy}
                  disabled={!ready}
                  onPress={() => void send()}
                  style={{ flex: 1 }}
                />
              ) : null}
            </>
          ) : (
            <>
              {draftButton}
              <BlockableButton
                sends
                label={step === 1 && missing.length > 0 ? "Skip for now" : `Next · ${STEPS[step + 1]}`}
                loading={busy}
                onPress={() => void next()}
                style={{ flex: 1 }}
              />
            </>
          )
        }
      >
        <OrgNotice />
        {problem ? <Notice title={problem} /> : null}
        {saveError ? <LoadError message={formatCampaignError(saveError)} /> : null}
        {submitError ? <LoadError message={formatCampaignError(submitError)} /> : null}

        {step === 0 ? (
          <View style={{ gap: 18 }}>
            <Text style={type.heading} accessibilityRole="header">
              What are we promoting?
            </Text>
            <TourTarget id="wizard-name">
              <Field label="Campaign name">
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Kilimani launch week"
                  placeholderTextColor={ui.muted}
                  accessibilityLabel="Campaign name"
                  style={{
                    height: 56,
                    paddingHorizontal: 14,
                    fontSize: 17,
                    borderRadius: radii.button,
                    borderWidth: 1.5,
                    borderColor: ui.ink,
                    backgroundColor: ui.card,
                    color: ui.text,
                  }}
                />
              </Field>
            </TourTarget>
            <TourTarget id="wizard-format">
              <Field label="Where should it play?">
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {CAMPAIGN_FORMATS.map((option) => {
                    const on = option === format
                    return (
                      <Pressable
                        key={option}
                        onPress={() => setFormat(option)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        style={({ pressed }) => ({
                          flex: 1,
                          minHeight: 72,
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 2,
                          borderRadius: radii.button,
                          borderWidth: 1,
                          borderColor: on ? ui.ink : ui.border,
                          backgroundColor: on ? ui.ink : ui.card,
                          opacity: pressed ? 0.85 : 1,
                        })}
                      >
                        <Text style={{ ...type.label, fontWeight: "700", color: on ? ui.onInk : ui.text }}>
                          {FORMAT_CHOICES[option].label}
                        </Text>
                        <Text style={{ ...type.meta, color: on ? ui.onInk : ui.muted }}>{FORMAT_CHOICES[option].detail}</Text>
                      </Pressable>
                    )
                  })}
                </View>
              </Field>
            </TourTarget>
            <Field label="Markets" hint="Pick one or more">
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {CAMPAIGN_MARKETS.map((option) => (
                  <Chip
                    key={option}
                    check
                    label={option}
                    selected={markets.includes(option)}
                    onPress={() => setMarkets((prev) => toggleCampaignListItem(CAMPAIGN_MARKETS, prev, option))}
                  />
                ))}
              </View>
            </Field>
            <Field label="What's the goal?" hint="Pick one or more">
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {CAMPAIGN_OBJECTIVES.map((option) => (
                  <Chip
                    key={option}
                    check
                    label={CAMPAIGN_OBJECTIVE_LABELS[option]}
                    selected={objectives.includes(option)}
                    onPress={() => setObjectives((prev) => toggleCampaignListItem(CAMPAIGN_OBJECTIVES, prev, option))}
                  />
                ))}
              </View>
            </Field>
            <Field label="Corridors or routes" hint="Optional">
              <TextInput
                value={corridors}
                onChangeText={setCorridors}
                multiline
                placeholder="Anything specific your account manager should know"
                placeholderTextColor={ui.muted}
                accessibilityLabel="Corridors or routes, optional"
                style={{
                  minHeight: 88,
                  padding: 14,
                  fontSize: 16,
                  textAlignVertical: "top",
                  borderRadius: radii.button,
                  borderWidth: 1,
                  borderColor: ui.border,
                  backgroundColor: ui.card,
                  color: ui.text,
                }}
              />
            </Field>
          </View>
        ) : null}

        {step === 1 && campaign ? (
          <>
            <Text style={type.heading} accessibilityRole="header">
              Add your artwork
            </Text>
            <CreativePicker campaignId={campaign.id} format={format} creatives={creatives} disabled={blocked || !can("creatives:write")} />
            {missing.length > 0 ? (
              <Text style={{ ...type.meta, color: ui.muted }}>
                Still needed before you can submit: {missingLabels}. You can carry on and add it later.
              </Text>
            ) : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Text style={type.heading} accessibilityRole="header">
              Plan your flight
            </Text>
            <Pressable
              onPress={() => setPicking(true)}
              accessibilityRole="button"
              accessibilityLabel={days > 0 ? `Dates, ${dayLabel(startsOn)} to ${dayLabel(endsOn)}, change` : "Pick your dates"}
              style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
            >
              <Card>
                {days > 0 ? (
                  <>
                    <View style={{ flexDirection: "row", gap: 12 }}>
                      {[
                        ["Starts", startsOn],
                        ["Ends", endsOn],
                      ].map(([label, day]) => (
                        <View key={label} style={{ flex: 1, gap: 2 }}>
                          <Text style={{ ...type.meta, color: ui.muted }}>{label}</Text>
                          <Text style={{ ...type.row, fontSize: 17 }}>{dayLabel(day!)}</Text>
                        </View>
                      ))}
                      <Icon name="calendar" />
                    </View>
                    <Text style={{ ...type.meta, color: ui.muted }}>
                      {[`${days} day${days === 1 ? "" : "s"}`, market].filter(Boolean).join(" · ")}
                    </Text>
                  </>
                ) : (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <Icon name="calendar" />
                    <Text style={{ ...type.row, flex: 1 }}>Pick your dates</Text>
                    <Icon name="chevron-right" size={18} color={ui.muted} />
                  </View>
                )}
              </Card>
            </Pressable>
            {hasScreens ? (
              <>
                <Field label="Length of your ad" hint="Longer ads get fewer plays">
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {slotLengthOptions.map((option) => (
                      <Chip
                        key={option.seconds}
                        label={option.label}
                        selected={option.seconds === slotSeconds}
                        onPress={() => setSlotSeconds(option.seconds)}
                      />
                    ))}
                  </View>
                </Field>
                <FootfallPicker
                  markets={markets}
                  onToggleMarket={(option) => setMarkets((prev) => toggleCampaignListItem(CAMPAIGN_MARKETS, prev, option))}
                  dayparts={dayparts}
                  onToggleDaypart={(option) =>
                    setDayparts((prev) => DAYPARTS.filter((d) => (d === option ? !prev.includes(d) : prev.includes(d))))
                  }
                  cells={slots.data?.cells}
                  slotSeconds={slotSeconds}
                />
              </>
            ) : null}
            {hasBikes ? (
              <Card>
                <Text style={type.card}>Delivery bikes</Text>
                <Stepper label="Bikes" value={bikes} min={1} max={500} onChange={setBikes} />
                <Stepper label="Sides per bike" value={bikeSides} min={1} max={bikeSidesOptions.length} step={1} onChange={setBikeSides} />
                {format === "both" ? (
                  <Text style={{ ...type.meta, color: ui.muted }}>
                    Bikes are paid for first; the rest of the budget buys plays.
                  </Text>
                ) : null}
              </Card>
            ) : null}
            <Field label="Your budget">
              <AmountField
                label="Budget in KES"
                value={budget}
                onChange={(v) => {
                  setBudget(v)
                  setServerDue(null)
                }}
                locked={budgetLocked}
                hint={budgetLocked ? "You've already paid for this campaign, so its budget can't change." : "What you want to spend on the whole flight."}
              />
            </Field>
            <BudgetResult
              preview={preview}
              bikesOnly={!hasScreens}
              bikes={bikes}
              budgetKes={budgetKes}
              budgetLocked={budgetLocked}
              availabilityFailed={slots.isError}
              onUseBudget={(kes) => {
                setBudget(String(kes))
                setServerDue(null)
              }}
            />
          </>
        ) : null}

        {step === 3 && campaign ? (
          <>
            <View style={{ gap: 6 }}>
              <Text style={type.heading} accessibilityRole="header">
                Ready to send?
              </Text>
              <Text style={{ ...type.body, color: ui.muted }}>
                Our team checks every campaign before it runs. We&apos;ll notify you as soon as there&apos;s a decision.
              </Text>
            </View>
            <Card flush>
              <Divided>
                <InfoRow label="Where" value={FORMAT_NAMES[format] ?? format} onPress={() => setStep(0)} />
                <InfoRow label="Markets" value={markets.join(", ") || "Not set"} onPress={() => setStep(0)} />
                <InfoRow label="Goals" value={describeCampaignObjectives(joinCampaignList(objectives))} onPress={() => setStep(0)} />
                <InfoRow
                  label="Flight"
                  value={
                    ended
                      ? "Dates have passed"
                      : days > 0
                        ? `${flightRange(startsOn, endsOn)} · ${days} day${days === 1 ? "" : "s"}`
                        : "Not set"
                  }
                  tone={days > 0 && !ended ? undefined : "bad"}
                  onPress={() => setStep(2)}
                />
                {hasScreens ? (
                  <>
                    <InfoRow label="Times of day" value={dayparts.map((d) => DAYPART_LABELS[d]).join(", ") || "Not set"} onPress={() => setStep(2)} />
                    <InfoRow
                      label="Plays"
                      value={
                        preview && !preview.refusal
                          ? `${preview.plays.toLocaleString("en-KE")} of ${slotSeconds}s`
                          : "Not enough space yet"
                      }
                      tone={preview && !preview.refusal ? undefined : "bad"}
                      onPress={() => setStep(2)}
                    />
                  </>
                ) : null}
                {hasBikes ? (
                  <InfoRow
                    label="Bikes"
                    value={`${bikes}, ${bikeSidesOptions.find((o) => o.sides === bikeSides)?.label ?? "1 side"} each`}
                    onPress={() => setStep(2)}
                  />
                ) : null}
                <InfoRow
                  label="Artwork"
                  value={missing.length > 0 ? `Needs ${missingLabels}` : format === "both" ? "Both panels ready" : "Ready"}
                  tone={missing.length > 0 ? "bad" : "good"}
                  onPress={() => setStep(1)}
                />
              </Divided>
            </Card>
            <View style={{ padding: 14, gap: 10, borderRadius: radii.card, backgroundColor: ui.moneySoft }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <Text style={{ ...type.label, color: ui.onMoneySoft }}>Campaign budget</Text>
                <Text style={{ ...type.section, fontSize: 24, lineHeight: 30, fontWeight: "800", color: ui.onMoneySoft }}>
                  {budgetKes > 0 ? formatKes(budgetKes) : "Not set"}
                </Text>
              </View>
              {available !== null && budgetKes > 0 && !funded ? (
                <>
                  <View style={{ height: 1, backgroundColor: ui.onMoneySoft, opacity: 0.2 }} />
                  <MoneyLine label="Wallet available" value={formatKes(available)} />
                  {due! > 0 ? (
                    <MoneyLine label="To pay now" value={formatKes(due!)} />
                  ) : (
                    <MoneyLine label="Left after you submit" value={formatKes(available - budgetKes)} />
                  )}
                </>
              ) : null}
              {/* Submitting is what holds the money, whatever we decide afterwards. */}
              <Text style={{ ...type.meta, color: ui.onMoneySoft }}>
                {funded
                  ? "This budget is already held in your wallet, so there's nothing more to pay."
                  : "Submitting sets this budget aside in your wallet. It's only spent as your campaign runs."}
              </Text>
            </View>
            {canSubmit ? (
              <Text style={{ ...type.meta, color: ui.muted }}>You can&apos;t edit the campaign while our team is reviewing it.</Text>
            ) : (
              <Notice
                tone="review"
                icon="lock"
                title="Your role can't submit campaigns"
                detail="Save the draft and ask an organization admin to send it for review."
              />
            )}
          </>
        ) : null}
      </Screen>

      {picking ? (
        <FlightPickerSheet
          startsOn={startsOn}
          endsOn={endsOn}
          onClose={() => setPicking(false)}
          onDone={(from, to) => {
            setStartsOn(from)
            setEndsOn(to)
            setProblem(null)
            setPicking(false)
          }}
        />
      ) : null}

      <Sheet
        visible={paying}
        onClose={() => setPaying(false)}
        title={`Add ${formatKes(due ?? 0)} to send this`}
        footer={
          <>
            <BlockableButton sends label={`Pay ${formatKes(due ?? 0)} and submit`} loading={pay.isPending} onPress={() => pay.mutate()} />
            <Button kind="text" label="Not now" onPress={() => setPaying(false)} />
          </>
        }
      >
        <Text style={{ ...type.body, color: ui.muted }}>
          {owed > 0
            ? "Your wallet is below zero. Pay what's owed with this budget and we'll submit the campaign for you in one go."
            : "Your wallet doesn't cover the whole budget yet. Pay the difference and we'll submit the campaign for you in one go."}
        </Text>
        <Card>
          <PayLine label="Campaign budget" value={formatKes(budgetKes || 0)} />
          {owed > 0 ? (
            <PayLine label="Owed from before" value={formatKes(owed)} />
          ) : (
            <PayLine label="In your wallet" value={`− ${formatKes(Math.max(0, (budgetKes || 0) - (due ?? 0)))}`} />
          )}
          <View style={{ height: 1, backgroundColor: ui.hairline }} />
          <PayLine label="To pay now" value={formatKes(due ?? 0)} strong />
        </Card>
        <Text style={{ ...type.meta, color: ui.muted }}>
          Pay with M-Pesa or card on Paystack&apos;s secure page, then come straight back here. M-Pesa caps each payment,
          so use a card for large amounts.
        </Text>
        {pay.error ? <LoadError message={formatCampaignError(pay.error)} /> : null}
      </Sheet>
    </ShowAmounts>
  )
}

function MoneyLine({ label, value }: { label: string; value: string }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
      <Text style={{ ...type.label, fontWeight: "400", color: ui.onMoneySoft }}>{label}</Text>
      <Text style={{ ...type.label, color: ui.onMoneySoft }}>{value}</Text>
    </View>
  )
}

function PayLine({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <Text style={strong ? type.row : { ...type.body, color: ui.muted }}>{label}</Text>
      <Text style={strong ? { ...type.section, fontWeight: "800", color: ui.moneyText } : type.row}>{value}</Text>
    </View>
  )
}
