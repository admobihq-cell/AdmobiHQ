---
target: campaigns kanban board (advertiser)
total_score: 23
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 3
target_identity: "file:C:\\Users\\victo\\Documents\\GitHub\\AdmobiHQ\\apps\\customer-web\\components\\campaigns\\campaign-board.tsx"
target_fingerprint: "sha256:6de4d620275b23fa69d6a908d09d44f63af5dc6f1d82f0ebbe817ca11c887c94"
target_path: "C:\\Users\\victo\\Documents\\GitHub\\AdmobiHQ\\apps\\customer-web\\components\\campaigns\\campaign-board.tsx"
timestamp: 2026-12-16T07-38-04Z
slug: b-components-campaigns-campaign-board-tsx-69e7784c
---
⚠️ DEGRADED: single-context (user prefers no subagents)

## Design Health Score
| # | Heuristic | Score | Key Issue |
|---|---|---|---|
| 1 | Visibility of System Status | 2 | "Est. impressions 0" and "Flight finished" while reports load or fail; no loading or failure state for figures |
| 2 | Match System / Real World | 3 | "Brief 5 of 6" doesn't say what's missing; "In queue" chip vs "In review" column |
| 3 | User Control and Freedom | 3 | Collapse/expand and filters work; collapse choices reset on reload |
| 4 | Consistency and Standards | 2 | Same counts named three ways; green bars mean time elapsed (Live) and delivery (Completed) |
| 5 | Error Prevention | 3 | View-only board; nothing destructive |
| 6 | Recognition Rather Than Recall | 2 | Hidden scrollbar hides off-screen columns on narrower screens; brief gaps not named |
| 7 | Flexibility and Efficiency | 2 | Filters and three views; no sort or search on the board |
| 8 | Aesthetic and Minimalist Design | 2 | Stage shown twice per card (column + pill); counts shown three times per screen |
| 9 | Error Recovery | 2 | Review note shown, but drafts and sent-back cards carry no next step |
| 10 | Help and Documentation | 2 | One subtitle line; stages unexplained |
| **Total** | | **23/40** | **Acceptable** |

## Design Specificity Verdict
Generic. With the labels swapped, this board could track bugs or sales deals. Nothing on it says "screens moving through Nairobi": no markets as a first-class element, no sense of on-air-now, and Live gets the same card weight as Completed. Detector: file scan clean (0); browser overlay 9 hits, 3 board-relevant (nested-cards x3 on columns, skipped-heading h1→h3); the rest are app shell (sidebar width transitions, notification badge 3.5:1 contrast, subtitle ~96 chars/line, Geist-only font, an SVG illustration).

## Priority Issues
- [P1] Counts said three times: stat strip (Live now / In review / Needs your attention), filter chips (Live / In queue / Needs changes / Draft) and column headers repeat the same numbers in three vocabularies; the strip's three zero tiles push the board below the fold. Fix: make the strip carry what the board can't (spend this month, est. impressions, next flight start, available funds); drop chips in Board mode or turn them into a stage jump; one term per stage. → layout / distill
- [P1] The stage pill repeats the column on every card ("LIVE" ×2, "COMPLETED" ×5), uppercase. Fix: on the board, drop the pill unless it adds information (Rejected vs Changes requested; Funded/Not funded on Scheduled). → distill / quieter
- [P1] No next step on cards that wait on the advertiser: drafts say "Brief 5 of 6" without what's missing; sent-back cards show the note but no action. Fix: name the gap ("Add creative") and give a "Continue" / "Fix and resubmit" affordance; give these stages visual priority. → clarify / onboard
- [P2] Live doesn't lead: equal weight to Completed; the green bar means days elapsed on Live but delivery on Completed. Fix: give Live a signature (on-air pulse dot, markets chips, delivered vs scheduled plays), make bars semantic (time = neutral, delivery = tone by rateTone). → bolder / colorize
- [P2] Hidden horizontal overflow: no scrollbar + no edge cue means off-screen columns vanish at ≤1280px. Fix: right-edge fade mask + scroll buttons, or fit-to-width columns. → adapt
- [P2] Figures without a loading/failure state: "Est. impressions 0" while reports load. Fix: skeleton or "—" until the report query settles; say "Reports unavailable" on error. → harden

## Persona Red Flags
- Alex (power user): no board search/sort; collapse state forgets on reload; must click into each draft to learn what's missing.
- Sam (keyboard/screen reader): heading jumps h1→h3; collapsed strips announce "In review, 0. Expand" well; hidden scrollbar leaves keyboard users without a scroll cue; card links are fine.
- Wanjiru (SME marketing lead, project persona): opens the page to see "what's running and what needs me": gets three rows of zeros before the board, and must read pills to tell Live from Completed.

## Minor Observations
- Column sections use bordered, rounded panels around bordered, rounded cards; in dark mode columns and page nearly merge.
- New campaign FAB overlaps the bottom-right of the board.
- Avatar + "Victor" on every card is noise when one person made them all.
- Board skeleton shows a card grid on Cards/Table users' first paint (route loader can't know the saved view).

## Questions to Consider
- What if the page opened on "Needs you" (drafts + sent back) and "On air now", with history folded away?
- Does an advertiser with 6 campaigns need seven columns, or three lanes (Needs you / With Admobi / On air / Done)?
- What would make a Live card feel like a screen driving through Westlands right now?
