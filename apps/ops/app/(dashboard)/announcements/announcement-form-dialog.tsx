"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { ImagePlus, Loader2, Monitor, Smartphone } from "lucide-react"
import { toast } from "sonner"

import {
  ANNOUNCEMENT_FORM_FIELDS,
  ANNOUNCEMENT_TARGET_APP_OPTIONS,
  findUnknownPlaceholders,
  OUTREACH_CHANNELS,
  type AnnouncementTemplateDto,
  type OutreachChannel,
  type OutreachIntent,
  type OutreachMemberScope,
} from "@workspace/ops-contracts"

import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { DashboardTabs } from "@workspace/ui/components/dashboard/dashboard-tabs"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Textarea } from "@workspace/ui/components/textarea"
import { cn } from "@workspace/ui/lib/utils"

import { useOpsClient } from "@/lib/ops-client"

import { AnnouncementPreview } from "./announcement-preview"
import { OrgAudienceFields, type PickedOrg } from "./org-audience-fields"
import { CharCount, ChannelPicker, PlaceholderChips, useTokenInsertion } from "./outreach-fields"

// Matches ops-mobile / rich-notification 2:1 banner frame.
const TARGET_WIDTH = 1200
const TARGET_HEIGHT = 600
const TARGET_ASPECT = TARGET_WIDTH / TARGET_HEIGHT

// Push payload limits — kept in step with the API's broadcast schema.
const TITLE_MAX = 65
const BODY_MAX = 178

const CATEGORY_FIELD = ANNOUNCEMENT_FORM_FIELDS.find((field) => field.name === "category")!

export type AnnouncementFormValues = {
  title: string
  body: string
  category: string
  targetApps: string[]
  /** Cropped JPEG ready to upload, if the user attached an image. */
  imageBlob: Blob | null
}

/** A message to chosen advertiser organizations, plus what the preview said it reaches. */
export type OrgFormValues = {
  orgIds: number[]
  orgNames: string[]
  scope: OutreachMemberScope
  channels: OutreachChannel[]
  category: string
  title: string
  body: string
  templateId: number | null
  emailSubject: string
  emailBody: string
  people: number
  organizations: number
}

type AnnouncementFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  saving?: boolean
  onSubmit: (values: AnnouncementFormValues) => void
  onSubmitOrgs: (values: OrgFormValues) => void
  /** Active templates for the picker. */
  templates: AnnouncementTemplateDto[]
  /** Opens on Organizations with these picked (from the Advertisers dashboard). */
  initialOrgIds?: number[]
  /** The template matching this intent is applied once templates have loaded. */
  initialIntent?: OutreachIntent | null
}

type Audience = "apps" | "orgs"

const AUDIENCE_TABS = [
  { value: "apps", label: "Whole apps" },
  { value: "orgs", label: "Organizations" },
]

/** Money intents are billing notices; everything else is a plain announcement. */
const CATEGORY_FOR_INTENT: Partial<Record<OutreachIntent, string>> = { short_of_funds: "billing" }

async function autoCropToTarget(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  try {
    const { width, height } = bitmap
    const sourceAspect = width / height
    const crop =
      sourceAspect > TARGET_ASPECT
        ? {
            sx: (width - height * TARGET_ASPECT) / 2,
            sy: 0,
            sw: height * TARGET_ASPECT,
            sh: height,
          }
        : {
            sx: 0,
            sy: (height - width / TARGET_ASPECT) / 2,
            sw: width,
            sh: width / TARGET_ASPECT,
          }

    const canvas = document.createElement("canvas")
    canvas.width = TARGET_WIDTH
    canvas.height = TARGET_HEIGHT
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas unavailable")
    ctx.drawImage(bitmap, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, TARGET_WIDTH, TARGET_HEIGHT)

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Failed to encode image"))),
        "image/jpeg",
        0.85,
      )
    })
  } finally {
    bitmap.close()
  }
}

export function AnnouncementFormDialog({
  open,
  onOpenChange,
  saving = false,
  onSubmit,
  onSubmitOrgs,
  templates,
  initialOrgIds = [],
  initialIntent = null,
}: AnnouncementFormDialogProps) {
  const client = useOpsClient()
  const fileInputId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [audience, setAudience] = useState<Audience>("apps")
  const [category, setCategory] = useState("announcement")
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [targetApps, setTargetApps] = useState<string[]>(["customer-mobile"])
  const [imageBlob, setImageBlob] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [processingImage, setProcessingImage] = useState(false)
  const [imageError, setImageError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  const [orgs, setOrgs] = useState<PickedOrg[]>([])
  const [scope, setScope] = useState<OutreachMemberScope>("owners_admins")
  const [channels, setChannels] = useState<OutreachChannel[]>([...OUTREACH_CHANNELS])
  const [templateId, setTemplateId] = useState<number | null>(null)
  const [emailSubject, setEmailSubject] = useState("")
  const [emailBody, setEmailBody] = useState("")
  const intentApplied = useRef(false)
  const hydratedFor = useRef<string | null>(null)
  const prefillKey = initialOrgIds.join(",")

  const applyTemplate = useCallback((template: AnnouncementTemplateDto) => {
    setTemplateId(template.id)
    setTitle(template.title)
    setBody(template.body)
    setEmailSubject(template.email_subject)
    setEmailBody(template.email_body)
    setChannels(template.default_channels.length > 0 ? template.default_channels : [...OUTREACH_CHANNELS])
    setCategory(CATEGORY_FOR_INTENT[template.intent] ?? "announcement")
  }, [])

  useEffect(() => {
    if (!open) return
    const prefilled = prefillKey ? prefillKey.split(",").map(Number) : []
    setAudience(prefilled.length > 0 ? "orgs" : "apps")
    setCategory("announcement")
    setTitle("")
    setBody("")
    setTargetApps(["customer-mobile"])
    setImageBlob(null)
    setPreviewUrl(null)
    setProcessingImage(false)
    setImageError(null)
    setDragging(false)
    setOrgs([])
    setScope("owners_admins")
    setChannels([...OUTREACH_CHANNELS])
    setTemplateId(null)
    setEmailSubject("")
    setEmailBody("")
    intentApplied.current = false
    if (fileInputRef.current) fileInputRef.current.value = ""
  }, [open, prefillKey])

  // Names for a pre-filled selection, fetched once per open. Kept apart from the reset above so a
  // new client identity (Clerk refreshing its token) can never wipe what someone has typed.
  useEffect(() => {
    if (!open) {
      hydratedFor.current = null
      return
    }
    if (!prefillKey || hydratedFor.current === prefillKey) return
    hydratedFor.current = prefillKey
    const key = prefillKey
    client.notifications
      .searchOrgs({ ids: key.split(",").map(Number) })
      .then((result) => {
        // Closing the dialog clears the guard, so a late answer can't repopulate a closed form.
        if (hydratedFor.current === key) setOrgs(result.items)
      })
      .catch(() => toast.error("Couldn't load the selected organizations. Pick them again."))
  }, [open, prefillKey, client])

  // Templates load after the dialog can already be open; apply the matching one once they arrive.
  useEffect(() => {
    if (!open || audience !== "orgs" || !initialIntent || intentApplied.current || templates.length === 0) return
    intentApplied.current = true
    const match =
      templates.find((t) => t.intent === initialIntent) ?? templates.find((t) => t.intent === "general")
    if (match) applyTemplate(match)
  }, [open, audience, initialIntent, templates, applyTemplate])

  useEffect(() => {
    if (!imageBlob) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(imageBlob)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [imageBlob])

  const orgIds = orgs.map((o) => o.id)
  const preview = useQuery({
    queryKey: ["ops-outreach-preview", orgIds, scope],
    queryFn: () => client.notifications.previewOrgBroadcast({ org_ids: orgIds, member_scope: scope }),
    enabled: open && audience === "orgs" && orgIds.length > 0,
  })

  const tokens = useTokenInsertion(
    [
      { name: "title", value: title, set: setTitle, max: TITLE_MAX },
      { name: "body", value: body, set: setBody, max: BODY_MAX },
      { name: "email_subject", value: emailSubject, set: setEmailSubject, max: 150 },
      { name: "email_body", value: emailBody, set: setEmailBody, max: 5000 },
    ],
    "body",
  )

  async function handleFileChange(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith("image/")) {
      setImageError("Choose a JPEG, PNG, or WebP image.")
      return
    }
    setProcessingImage(true)
    setImageError(null)
    try {
      const cropped = await autoCropToTarget(file)
      setImageBlob(cropped)
    } catch {
      setImageError("Couldn't process that image. Try a different one.")
      setImageBlob(null)
    } finally {
      setProcessingImage(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  function clearImage() {
    setImageBlob(null)
    setImageError(null)
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  const isOrgs = audience === "orgs"
  const emailOn = channels.includes("email")
  const unknownPlaceholders = findUnknownPlaceholders(
    [title, body, emailOn ? emailSubject : "", emailOn ? emailBody : ""].join("\n"),
  )
  const imageBusy = processingImage || saving
  const appsReady = title.trim() !== "" && body.trim() !== "" && targetApps.length > 0
  const orgsReady =
    orgs.length > 0 &&
    channels.length > 0 &&
    title.trim() !== "" &&
    body.trim() !== "" &&
    (!emailOn || (emailSubject.trim() !== "" && emailBody.trim() !== "")) &&
    unknownPlaceholders.length === 0 &&
    (preview.data?.people ?? 0) > 0
  const canSubmit = !saving && !processingImage && (isOrgs ? orgsReady : appsReady)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isOrgs ? "Message organizations" : "New announcement"}</DialogTitle>
          <DialogDescription>
            {isOrgs
              ? "Reach the owners and admins of the organizations you pick, by in-app notice, push or email. You\u2019ll confirm before anything is sent."
              : "Mobile apps get a push notification; web apps get it in their notification feed. You\u2019ll confirm before anything is sent."}
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault()
            if (!canSubmit) return
            if (isOrgs) {
              onSubmitOrgs({
                orgIds,
                orgNames: orgs.map((o) => o.name),
                scope,
                channels,
                category,
                title: title.trim(),
                body: body.trim(),
                templateId,
                emailSubject: emailSubject.trim(),
                emailBody: emailBody.trim(),
                people: preview.data?.people ?? 0,
                organizations: preview.data?.organizations ?? 0,
              })
              return
            }
            onSubmit({
              title: title.trim(),
              body: body.trim(),
              category,
              targetApps,
              imageBlob,
            })
          }}
        >
          <DashboardTabs tabs={AUDIENCE_TABS} value={audience} onChange={(v) => setAudience(v as Audience)} />

          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_17rem] md:gap-8">
            <div className="flex flex-col gap-5">
              {isOrgs ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="outreach-template">Start from</Label>
                    <Select
                      value={templateId === null ? "custom" : String(templateId)}
                      onValueChange={(value) => {
                        if (value === "custom") {
                          setTemplateId(null)
                          return
                        }
                        const picked = templates.find((t) => String(t.id) === value)
                        if (picked) applyTemplate(picked)
                      }}
                    >
                      <SelectTrigger id="outreach-template" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="custom">Custom message</SelectItem>
                        {templates.map((template) => (
                          <SelectItem key={template.id} value={String(template.id)}>
                            {template.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <OrgAudienceFields
                    orgs={orgs}
                    onOrgsChange={setOrgs}
                    scope={scope}
                    onScopeChange={setScope}
                    preview={preview}
                  />
                  <ChannelPicker value={channels} onChange={setChannels} />
                </>
              ) : (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-2 text-sm font-medium">Send to</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {ANNOUNCEMENT_TARGET_APP_OPTIONS.map((option) => {
                      const checked = targetApps.includes(option.value)
                      const Icon = option.value.endsWith("mobile") ? Smartphone : Monitor
                      return (
                        <label
                          key={option.value}
                          className={cn(
                            "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 transition-colors hover:bg-muted/50",
                            checked && "border-primary/60 bg-primary/5 hover:bg-primary/10",
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(next) =>
                              setTargetApps((current) =>
                                next === true
                                  ? [...current, option.value]
                                  : current.filter((value) => value !== option.value),
                              )
                            }
                          />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{option.label}</span>
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Icon className="size-3" aria-hidden />
                              {option.value.endsWith("mobile") ? "Push" : "In-app feed"}
                            </span>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                  {targetApps.length === 0 ? (
                    <p className="text-xs text-destructive">Pick at least one app.</p>
                  ) : null}
                </fieldset>
              )}

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="announcement-category">{CATEGORY_FIELD.label}</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger id="announcement-category" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORY_FIELD.options?.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Label htmlFor="announcement-title">Title</Label>
                  <CharCount value={title} max={TITLE_MAX} />
                </div>
                <Input
                  ref={tokens.ref("title")}
                  id="announcement-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onFocus={tokens.focus("title")}
                  placeholder="e.g. New payout schedule"
                  required
                  maxLength={TITLE_MAX}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Label htmlFor="announcement-body">Message</Label>
                  <CharCount value={body} max={BODY_MAX} />
                </div>
                <Textarea
                  ref={tokens.ref("body")}
                  id="announcement-body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  onFocus={tokens.focus("body")}
                  placeholder="What should people know?"
                  required
                  maxLength={BODY_MAX}
                  rows={4}
                  aria-describedby="announcement-tokens"
                />
                <PlaceholderChips id="announcement-tokens" onInsert={tokens.insert} />
              </div>

              {isOrgs && emailOn ? (
                <>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="outreach-email-subject">Email subject</Label>
                    <Input
                      ref={tokens.ref("email_subject")}
                      id="outreach-email-subject"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      onFocus={tokens.focus("email_subject")}
                      maxLength={150}
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="outreach-email-body">Email</Label>
                    <Textarea
                      ref={tokens.ref("email_body")}
                      id="outreach-email-body"
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      onFocus={tokens.focus("email_body")}
                      maxLength={5000}
                      rows={7}
                      aria-describedby="outreach-email-hint"
                      required
                    />
                    <p id="outreach-email-hint" className="text-xs text-muted-foreground">
                      Leave a blank line between paragraphs. We add a line saying why they got it, and replies
                      reach support@admobihq.com.
                    </p>
                  </div>
                </>
              ) : null}

              {isOrgs && unknownPlaceholders.length > 0 ? (
                <p role="alert" className="text-xs text-destructive">
                  {unknownPlaceholders.join(", ")} won&apos;t be filled in. Use {"{{first_name}}"} or{" "}
                  {"{{org_name}}"}.
                </p>
              ) : null}

              {isOrgs ? null : (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={fileInputId}>
                    Image <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <input
                    ref={fileInputRef}
                    id={fileInputId}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={imageBusy}
                    onChange={(e) => void handleFileChange(e.target.files?.[0])}
                  />

                  {previewUrl ? (
                    <div className="flex items-center gap-3 rounded-lg border p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
                      <img
                        src={previewUrl}
                        alt=""
                        className="aspect-[2/1] w-20 shrink-0 rounded-md object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">Image attached</p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {TARGET_WIDTH}×{TARGET_HEIGHT} JPEG
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={imageBusy}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {processingImage ? <Loader2 className="animate-spin" /> : "Replace"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground"
                        disabled={imageBusy}
                        onClick={clearImage}
                      >
                        Remove
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={imageBusy}
                      onClick={() => fileInputRef.current?.click()}
                      onDragOver={(e) => {
                        e.preventDefault()
                        setDragging(true)
                      }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={(e) => {
                        e.preventDefault()
                        setDragging(false)
                        void handleFileChange(e.dataTransfer.files?.[0])
                      }}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg border border-dashed px-3 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-60",
                        dragging && "border-primary bg-primary/5",
                      )}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                        {processingImage ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <ImagePlus className="size-4" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">
                          {processingImage ? "Processing…" : "Drop an image or browse"}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          Cropped to {TARGET_WIDTH}×{TARGET_HEIGHT} to fit the banner
                        </span>
                      </span>
                    </button>
                  )}
                  {imageError ? <p className="text-xs text-destructive">{imageError}</p> : null}
                </div>
              )}
            </div>

            <div className="md:sticky md:top-0 md:self-start">
              <AnnouncementPreview
                title={title}
                body={body}
                imageUrl={isOrgs ? null : previewUrl}
                targetApps={isOrgs ? ["customer-mobile"] : targetApps}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {isOrgs && preview.data && preview.data.people > 0
                ? `Review & send to ${preview.data.people} ${preview.data.people === 1 ? "person" : "people"}`
                : "Review & send"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
