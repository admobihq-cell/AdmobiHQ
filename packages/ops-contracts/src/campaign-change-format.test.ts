import { describe, expect, it, vi } from "vitest"

import {
  artworkMoved,
  artworkProblem,
  canReplaceArtwork,
  copyProblem,
  copyStep,
  customerArtworkState,
  linkedCampaignFacts,
  linkedCampaignRows,
  newArtworkProblem,
  notSent,
  openChangeOf,
  opsArtworkProblem,
  opsArtworkState,
  originalStoppedWarning,
  outcomeUnknown,
  panelToReplace,
  readUntilSeen,
  replaceClosed,
  requestedCopyMode,
  sameNameDrafts,
} from "./campaign-change-format"
import type { CreativeChangeDto, CreativeChangeStatus } from "./creative-changes"
import type { CampaignDto } from "./types"

const TODAY = "2027-01-10"

const campaign = (over: Partial<CampaignDto> = {}) =>
  ({
    id: 7,
    name: "January sale",
    status: "approved",
    flight_phase: "live",
    format: "taxi_top",
    slot_seconds: 10,
    starts_on: "2027-01-05",
    ends_on: "2027-01-20",
    created_at: "2027-01-01T09:00:00.000Z",
    creatives: [],
    creative_changes: [],
    continues: null,
    continued_by: [],
    ...over,
  }) as unknown as CampaignDto

const change = (status: CreativeChangeStatus, over: Partial<CreativeChangeDto> = {}): CreativeChangeDto => ({
  id: 1,
  campaign_id: 7,
  status,
  slot: "all",
  old_creative_id: 3,
  old_name: "old.png",
  new_name: "new.png",
  new_file: null,
  review_reason: null,
  reviewed_at: null,
  loaded_at: null,
  created_at: "2027-01-09T09:00:00.000Z",
  ...over,
})

const answered = (status: number, message: string) => Object.assign(new Error(message), { status })
const lost = new TypeError("Failed to fetch")

describe("outcomeUnknown", () => {
  it("knows a refusal, and nothing after a lost connection, a timeout or a server error", () => {
    expect(outcomeUnknown(answered(409, "No"))).toBe(false)
    expect(outcomeUnknown(answered(403, "No"))).toBe(false)
    expect(outcomeUnknown(lost)).toBe(true)
    expect(outcomeUnknown(answered(408, "Timed out"))).toBe(true)
    // The API saves first and tells people after, so a 500 can come from a change that was saved.
    expect(outcomeUnknown(answered(500, "Something went wrong"))).toBe(true)
  })

  it("knows an upload that failed before anything was sent", () => {
    expect(outcomeUnknown(notSent(new TypeError("Failed to fetch")))).toBe(false)
  })
})

describe("canReplaceArtwork", () => {
  it("needs an approved campaign that hasn't ended, with no change open", () => {
    expect(canReplaceArtwork(campaign(), TODAY)).toBe(true)
    expect(canReplaceArtwork(campaign({ ends_on: TODAY }), TODAY)).toBe(true)
    expect(canReplaceArtwork(campaign({ ends_on: "2027-01-09" }), TODAY)).toBe(false)
    expect(canReplaceArtwork(campaign({ ends_on: null }), TODAY)).toBe(true)
    expect(canReplaceArtwork(campaign({ status: "submitted" }), TODAY)).toBe(false)
    expect(canReplaceArtwork(campaign({ creative_changes: [change("pending")] }), TODAY)).toBe(false)
    expect(canReplaceArtwork(campaign({ creative_changes: [change("approved")] }), TODAY)).toBe(false)
    expect(canReplaceArtwork(campaign({ creative_changes: [change("rejected"), change("loaded")] }), TODAY)).toBe(true)
  })

  it("finds the open change, also behind a closed one", () => {
    expect(openChangeOf(campaign({ creative_changes: [change("cancelled"), change("approved", { id: 9 })] }))?.id).toBe(9)
    expect(openChangeOf(campaign({ creative_changes: undefined }))).toBeNull()
  })
})

describe("newArtworkProblem", () => {
  const taxi = { width: 1920, height: 640 }
  const bike = { width: 1000, height: 1000 }
  const both = { format: "both" as const, slot_seconds: 10 }

  it("keeps the panel of the file it replaces, on a campaign with both", () => {
    expect(panelToReplace(both, bike)).toBe("delivery_bike")
    expect(panelToReplace(both, { width: null, height: null })).toBe("both")
    expect(newArtworkProblem(both, taxi, { ...bike, durationSeconds: null })).toContain("needs")
    expect(newArtworkProblem(both, bike, { ...bike, durationSeconds: null })).toBeNull()
  })

  it("refuses a video longer than the paid seconds, except on bikes", () => {
    const c = { format: "taxi_top" as const, slot_seconds: 10 }
    expect(newArtworkProblem(c, taxi, { ...taxi, durationSeconds: 30.04 })).toBe(
      "This video is 30 seconds long, and this campaign's ads are 10 seconds. Use a shorter video.",
    )
    expect(newArtworkProblem(c, taxi, { ...taxi, durationSeconds: 10.5 })).toBeNull()
    expect(newArtworkProblem(both, bike, { ...bike, durationSeconds: 60 })).toBeNull()
  })

  it("lets a file through that the phone or browser can't measure: the API decides", () => {
    expect(newArtworkProblem({ format: "taxi_top", slot_seconds: null }, taxi, { width: null, height: null, durationSeconds: null })).toBeNull()
  })
})

describe("customerArtworkState", () => {
  it("says while waiting, and while approved, that the new artwork isn't on the screens", () => {
    for (const status of ["pending", "approved"] as const) {
      const state = customerArtworkState(campaign({ creative_changes: [change(status)] }))!
      expect(state.open).toBe(true)
      expect(state.detail).toContain("isn't on the screens yet")
      expect(state.detail).toContain('"old.png" keeps playing until')
    }
  })

  it("doesn't say anything plays before the campaign starts", () => {
    const state = customerArtworkState(campaign({ flight_phase: "scheduled", creative_changes: [change("pending")] }))!
    expect(state.detail).not.toContain("playing")
    expect(state.detail).toContain('"old.png" stays on this campaign until')
    expect(customerArtworkState(campaign({ flight_phase: "scheduled", creative_changes: [change("loaded")] }))!.label).toBe("Loaded")
  })

  it("gives the reason of a rejection as written", () => {
    const state = customerArtworkState(campaign({ creative_changes: [change("rejected", { review_reason: "Logo is cut off." })] }))!
    expect(state).toMatchObject({ label: "Rejected", reason: "Logo is cut off.", open: false })
  })

  it("keeps quiet about one they withdrew, and explains one we closed", () => {
    expect(customerArtworkState(campaign({ creative_changes: [change("cancelled")] }))).toBeNull()
    expect(
      customerArtworkState(campaign({ status: "changes_requested", creative_changes: [change("cancelled", { review_reason: "The campaign was stopped." })] })),
    ).toMatchObject({ reason: "The campaign was stopped.", open: false })
  })

  it("doesn't promise to load anything once the campaign has ended", () => {
    const state = customerArtworkState(campaign({ flight_phase: "completed", creative_changes: [change("approved")] }))!
    expect(state.open).toBe(false)
    expect(state.detail).toBe("The campaign ended before this artwork went on the screens.")
  })

  it("has nothing to say about an old change on a campaign that is being edited again", () => {
    expect(customerArtworkState(campaign({ status: "changes_requested", creative_changes: [change("loaded")] }))).toBeNull()
    expect(customerArtworkState(campaign({ creative_changes: undefined }))).toBeNull()
  })
})

describe("opsArtworkState", () => {
  it("says what to do at each step", () => {
    const of = (c: CreativeChangeDto) => opsArtworkState(campaign({ creative_changes: [c] }))!
    expect(of(change("pending")).step).toBe("review")
    expect(of(change("approved")).step).toBe("load")
    expect(of(change("approved")).detail).toContain('Load "new.png" on the screens in place of "old.png"')
    expect(of(change("loaded")).step).toBeNull()
  })

  it("tells them to keep the old one when the advertiser withdrew it", () => {
    expect(opsArtworkState(campaign({ creative_changes: [change("cancelled")] }))!.detail).toContain("The advertiser withdrew")
  })

  it("offers no step once the campaign has ended or was stopped", () => {
    expect(opsArtworkState(campaign({ flight_phase: "completed", creative_changes: [change("pending")] }))!.step).toBeNull()
    expect(opsArtworkState(campaign({ status: "cancelled", creative_changes: [change("approved")] }))!.step).toBeNull()
  })
})

describe("what to say when sending artwork went wrong", () => {
  it("repeats the API's own words when it answered", () => {
    expect(artworkProblem(answered(409, "This campaign has ended"), "send", "checking", null)).toBe("This campaign has ended")
  })

  it("is sure that nothing was sent when the upload itself failed", () => {
    expect(artworkProblem(notSent(new TypeError("Failed to fetch")), "send", "checked", null)).toBe(
      "The upload didn't finish, so nothing was sent. Check your connection and try again.",
    )
    expect(artworkProblem(notSent(new Error("Upload failed: too large")), "send", "checked", null)).toBe("Upload failed: too large")
  })

  it("only says whether it arrived after reading the campaign again", () => {
    expect(artworkProblem(lost, "send", "checking", null)).toContain("We're checking")
    expect(artworkProblem(lost, "send", "unchecked", null)).toContain("couldn't check")
    expect(artworkProblem(lost, "send", "checked", change("pending"))).toContain("your new artwork arrived")
    expect(artworkProblem(lost, "send", "checked", null)).toContain("don't see your new artwork yet")
    expect(artworkProblem(lost, "withdraw", "checked", change("cancelled"))).toContain("is withdrawn")
    for (const open of ["pending", "approved"] as const) {
      expect(artworkProblem(lost, "withdraw", "checked", change(open))).toContain("don't see it withdrawn yet")
    }
  })

  it("never says withdrawn when something else happened to it meanwhile", () => {
    const say = (found: CreativeChangeDto | null) => artworkProblem(lost, "withdraw", "checked", found)
    expect(say(change("loaded"))).toContain("already on the screens")
    expect(say(change("rejected", { review_reason: "Too much text" }))).toContain("already rejected")
    // We closed it, for example because the campaign ended.
    expect(say(change("cancelled", { review_reason: "The campaign ended" }))).toContain("already closed")
    expect(say(null)).toContain("isn't waiting any more")
    for (const found of [change("loaded"), change("rejected"), change("cancelled", { review_reason: "x" }), null]) expect(say(found)).not.toContain("is withdrawn")
  })

  it("tells ops to look at where it stands", () => {
    expect(opsArtworkProblem(answered(409, "Refresh to see it."), "Refresh to see it.", "checked")).toBe("Refresh to see it.")
    expect(opsArtworkProblem(lost, "Cannot reach", "checked")).toContain("This is where it stands now")
    expect(opsArtworkProblem(lost, "Cannot reach", "unchecked")).toContain("couldn't check")
  })
})

describe("artworkMoved", () => {
  const review = { changeId: 1, name: "a.png", step: "review" as const }
  const now = (c: CreativeChangeDto) => opsArtworkState(campaign({ creative_changes: [c] }))

  it("is quiet while the same artwork waits for the same step", () => {
    expect(artworkMoved(review, now(change("pending")), true)).toBeNull()
  })

  it("names both files when other artwork took its place, also with no step open", () => {
    for (const open of [true, false]) {
      const note = artworkMoved(review, now(change("pending", { id: 2, new_name: "b.png" })), open)
      expect(note).toContain('"a.png" isn\'t waiting any more')
      expect(note).toContain('"b.png"')
    }
  })

  it("says why an open step closed, and nothing when none was open", () => {
    expect(artworkMoved(review, now(change("cancelled")), true)).toContain("this step closed")
    expect(artworkMoved(review, now(change("approved")), false)).toBeNull()
  })

  it("is quiet about what came after a change that was already finished", () => {
    expect(artworkMoved({ ...review, step: null }, now(change("pending", { id: 2 })), false)).toBeNull()
  })
})

describe("replaceClosed", () => {
  it("says why the step closed", () => {
    expect(replaceClosed(campaign({ creative_changes: [change("pending")] }))).toContain("already waiting")
    expect(replaceClosed(campaign({ status: "cancelled" }))).toContain("can't be replaced any more")
  })
})

describe("readUntilSeen", () => {
  it("reads once when it's there, and once more a few seconds later when it isn't", async () => {
    vi.useFakeTimers()
    try {
      const there = vi.fn(async () => 1)
      await expect(readUntilSeen(there, (n) => n === 1)).resolves.toBe(1)
      expect(there).toHaveBeenCalledTimes(1)

      let n = 0
      const late = vi.fn(async () => n++)
      const result = readUntilSeen(late, (x) => x === 1)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(late).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(5_000)
      await expect(result).resolves.toBe(1)
      expect(late).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("copies", () => {
  it("reads the mode from an email's link, and nothing else", () => {
    expect(requestedCopyMode("duplicate")).toBe("duplicate")
    expect(requestedCopyMode(["duplicate", "extend"])).toBe("duplicate")
    expect(requestedCopyMode("delete")).toBeNull()
    expect(requestedCopyMode(null)).toBeNull()
  })

  it("says an admin has to pay when they can't", () => {
    expect(copyStep("duplicate", true).body.join(" ")).not.toContain("admin")
    for (const mode of ["duplicate", "extend", "add_budget"] as const) expect(copyStep(mode, false).body.join(" ")).toContain("An admin needs to pay")
  })

  it("lists drafts that could be the copy, newest first", () => {
    const drafts = [
      campaign({ id: 6, status: "draft" }),
      campaign({ id: 8, status: "draft" }),
      campaign({ id: 9, status: "draft", name: "Another" }),
      campaign({ id: 10, status: "submitted" }),
      campaign({ id: 11, status: "draft" }),
    ]
    expect(sameNameDrafts(drafts, campaign()).map((c) => c.id)).toEqual([11, 8])
    // One that was there before sending isn't the copy.
    expect(sameNameDrafts(drafts, campaign(), new Set([8])).map((c) => c.id)).toEqual([11])
    expect(sameNameDrafts(drafts, campaign(), new Set([8, 11]))).toEqual([])
  })

  it("never invites a second duplicate before the campaigns were read again", () => {
    expect(copyProblem(answered(409, "Use Duplicate instead"), "extend", "checking", 0)).toBe("Use Duplicate instead")
    for (const check of ["checking", "unchecked"] as const) expect(copyProblem(lost, "duplicate", check, 0)).not.toContain("try again")
    expect(copyProblem(lost, "duplicate", "checked", 0)).toContain("don't see a copy")
    expect(copyProblem(lost, "duplicate", "checked", 2)).toContain("same name")
    // The API hands back the open draft, so a second try can't make two.
    expect(copyProblem(lost, "extend", "checked", 0)).toContain("You can try again")
  })
})

describe("linked campaigns", () => {
  it("lists the original and the ones that came from it", () => {
    expect(
      linkedCampaignRows(
        campaign({
          continues: { id: 2, name: "First", status: "approved", mode: "add_budget" },
          continued_by: [
            { id: 8, name: "Next", phase: "live" },
            { id: 9, name: "Later", phase: "unscheduled" },
          ],
        }),
      ),
    ).toEqual([
      { id: 2, name: "First", detail: "This campaign adds budget to it" },
      { id: 8, name: "Next", detail: "Linked to this one · Live" },
      { id: 9, name: "Later", detail: "Linked to this one · Not approved yet" },
    ])
  })

  it("warns ops when the original stopped and this one goes on", () => {
    const linked = (status: string, over: Partial<CampaignDto> = {}) =>
      originalStoppedWarning(campaign({ continues: { id: 2, name: "First", status, mode: "add_budget" }, ...over }))
    expect(linked("approved")).toBeNull()
    expect(linked("cancelled")?.title).toBe("The original campaign was withdrawn")
    expect(linked("changes_requested")?.title).toBe("The original campaign isn't approved any more")
    expect(linked("cancelled")?.detail).toContain("doesn't stop by itself")
    expect(linked("cancelled", { status: "submitted", flight_phase: "unscheduled" })?.detail).toContain("before you approve")
    expect(linked("cancelled", { flight_phase: "completed" })).toBeNull()
    expect(linked("cancelled", { status: "cancelled", flight_phase: "unscheduled" })).toBeNull()
    expect(originalStoppedWarning(campaign())).toBeNull()
  })

  it("leaves out money and plays it wasn't given", () => {
    const row = { id: 1, name: "A", status: "approved", startsOn: null, endsOn: null, playsBooked: 1200, spentKes: 500 }
    expect(linkedCampaignFacts(row)).toBe("Dates not set · 1,200 plays booked · KES 500 spent")
    expect(linkedCampaignFacts({ ...row, playsBooked: null, spentKes: null })).toBe("Dates not set")
  })
})
