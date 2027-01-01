"use client"

import { useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { PhoneIncoming, TriangleAlert } from "lucide-react"
import { toast } from "sonner"

import {
  SAFETY_INCIDENT_TYPES,
  formatLabel,
  moneyOutcomeUnknown,
  type SafetyIncidentLogInput,
  type SosDriverMatchDto,
} from "@workspace/ops-contracts"
import { OpsApiError, formatApiError } from "@workspace/ops-api-client"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import { Textarea } from "@workspace/ui/components/textarea"

import { useOpsClient } from "@/lib/ops-client"
import { useDebouncedValue } from "@/lib/use-debounced-value"

const EMPTY = { name: "", phone: "", type: "", description: "", place: "" }

/** What staff fill in while a driver is on the phone. Closing it keeps what was typed until the SOS is saved. */
export function LogSosDialog() {
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const [driver, setDriver] = useState<SosDriverMatchDto | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [openReport, setOpenReport] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Sending the same thing again files one emergency. Once anything is changed it is a new one: it may be another caller.
  const attempt = useRef({ id: "", content: "" })

  const q = useDebouncedValue(search.trim(), 300)
  const matches = useQuery({
    queryKey: ["ops-sos", "drivers", q],
    queryFn: ({ signal }) => client.safety.searchDrivers(q, signal),
    enabled: open && !driver && q.length >= 2,
    gcTime: 0,
  })

  const set = (change: Partial<typeof EMPTY>) => setForm((now) => ({ ...now, ...change }))
  const pick = (next: SosDriverMatchDto | null) => {
    setDriver(next)
    setSearch("")
    setOpenReport(next?.open_incident_id ?? null)
    // A number already typed is the one they're calling from: keep it over the one on file.
    const typed = form.phone.trim() && form.phone !== driver?.phone ? form.phone : null
    set({ name: next?.name ?? "", phone: typed ?? next?.phone ?? "" })
  }

  const log = useMutation({
    mutationFn: (body: SafetyIncidentLogInput) => client.safety.log(body),
    onSuccess: (incident) => {
      void queryClient.invalidateQueries({ queryKey: ["ops-sos"] })
      toast.success("SOS logged. The team has been alerted.")
      setOpen(false)
      pick(null)
      setForm(EMPTY)
      attempt.current = { id: "", content: "" }
      router.push(`/sos/${incident.id}`)
    },
    onError: (failure) => {
      const status = failure instanceof OpsApiError ? failure.status : null
      const body = failure instanceof OpsApiError ? (failure.body as { open_incident_id?: number } | undefined) : undefined
      if (status === 409 && body?.open_incident_id) return setOpenReport(body.open_incident_id)
      setError(
        moneyOutcomeUnknown(status)
          ? "We didn't get an answer, so this may not be saved. Press Log SOS again. It won't be filed twice."
          : status === 404
            ? "We couldn't find that driver. Choose them again, or type their name and number."
            : formatApiError(failure),
      )
    },
  })

  function submit() {
    setError(null)
    if (!driver && !form.name.trim() && !form.phone.trim()) return setError("Find the driver, or add a name or phone number.")
    if (!form.type) return setError("Choose what happened.")
    const content = {
      driver_profile_id: driver?.driver_profile_id,
      driver_name: form.name.trim() || undefined,
      driver_phone: form.phone.trim() || undefined,
      type: form.type as SafetyIncidentLogInput["type"],
      description: form.description.trim() || undefined,
      reported_place: form.place.trim() || undefined,
    }
    const key = JSON.stringify(content)
    if (attempt.current.content !== key) attempt.current = { id: crypto.randomUUID(), content: key }
    log.mutate({ ...content, client_request_id: attempt.current.id, confirmed: openReport !== null })
  }

  const busy = log.isPending
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
      <DialogTrigger asChild>
        <Button size="sm">
          <PhoneIncoming aria-hidden />
          Log an SOS
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Log an SOS</DialogTitle>
          <DialogDescription>For a driver who phones. If anyone is in danger, tell them to call 999 first.</DialogDescription>
        </DialogHeader>

        <fieldset disabled={busy} className="grid min-w-0 gap-4">
          {driver ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <div className="min-w-0 text-sm">
                <p className="truncate font-medium">{driver.name ?? "Unnamed driver"}</p>
                <p className="text-xs text-muted-foreground">They will see this report in their app, without your name.</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => pick(null)}>
                Change
              </Button>
            </div>
          ) : (
            <div className="grid gap-1.5">
              <Label htmlFor="sos-driver">Find the driver</Label>
              <Input id="sos-driver" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or phone number" autoComplete="off" />
              {q.length >= 2 ? (
                matches.isError ? (
                  <p className="text-xs text-destructive">Couldn&rsquo;t search. Type their name and number below.</p>
                ) : matches.data?.items.length ? (
                  <ul className="max-h-52 divide-y overflow-y-auto rounded-lg border">
                    {matches.data.items.map((match) => (
                      <li key={match.driver_profile_id}>
                        <button type="button" onClick={() => pick(match)} className="flex w-full flex-col px-3 py-2 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset">
                          <span className="font-medium">{match.name ?? "Unnamed driver"}</span>
                          <span className="text-xs text-muted-foreground">{match.phone ?? "No number on file"}</span>
                          {match.open_incident_id ? <span className="text-xs font-medium text-destructive">Has an open report, SOS #{match.open_incident_id}</span> : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground" role="status">
                    {matches.data ? "No driver found. Type their name and number below." : "Searching…"}
                  </p>
                )
              ) : null}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="sos-name">Name</Label>
              <Input id="sos-name" value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} autoComplete="off" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sos-phone">Number to call back</Label>
              <Input
                id="sos-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => {
                  set({ phone: e.target.value })
                  // A different number may have no open report: the API checks again.
                  setOpenReport(driver?.open_incident_id ?? null)
                }}
                maxLength={40}
                autoComplete="off"
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="sos-type">What happened</Label>
            <Select value={form.type} onValueChange={(type) => set({ type })}>
              <SelectTrigger id="sos-type" className="w-full">
                <SelectValue placeholder="Choose one" />
              </SelectTrigger>
              <SelectContent>
                {SAFETY_INCIDENT_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    <span className="first-letter:uppercase">{formatLabel(type)}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sos-place">Where they are (optional)</Label>
            <Input id="sos-place" value={form.place} onChange={(e) => set({ place: e.target.value })} maxLength={300} placeholder="Road, landmark or area" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="sos-description">What they said (optional)</Label>
            <Textarea id="sos-description" value={form.description} onChange={(e) => set({ description: e.target.value })} rows={3} maxLength={2000} />
          </div>
        </fieldset>

        {openReport ? (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              This driver already has an open report.{" "}
              <Link href={`/sos/${openReport}`} className="font-medium underline" onClick={() => setOpen(false)}>
                Open SOS #{openReport}
              </Link>
              , or log another if this is a new emergency.
            </p>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} loadingText="Logging…">
            {openReport ? "Log another SOS" : "Log SOS"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
