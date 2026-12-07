# V1 beta feedback — Marcel, 6 December 2026

Source: `Structor 12062026 V1 Beta Phase feedback.mp4` (14 min screen recording, Marcel narrating).
Raw transcript: [transcript.txt](transcript.txt) (machine transcription; the obvious mishearings are
corrected below: "Sadly" = Sadie, "instructor check" = Structor Check, "bit forms" = bid forms,
"balling court" = ball in court, "off-snap" = the browser's "Aw, Snap! Out of memory" page).

Marcel tested a new project, **"Whittier ES – GMP TEST MK"**, created from scratch with the Whittier RFP,
drawings and specifications, logged in as MK.

## What MCN will test

Marcel's closing words: the five things MCN tests are **RFP requirements, Scopes & bid forms, Drawing Flip,
Structor Check & RFIs, and the 3D model**, plus creating the project (Project information and Project
files). Everything else should be out of sight for the test: "it's like cleaning it basically for testing".

Marcel also wants nothing that shows AI cost or model names ("all these $0.07 … when MCN tests them, all this
should not show").

## Issues, in the order Marcel raised them

| # | Time | Area | What Marcel saw | What Marcel wants |
|---|------|------|-------------|---------------|
| 1 | 0:23 | RFP requirements | The RFP uploaded with the new project wasn't read until Marcel opened the page / pressed **Read again**. | Start reading the RFP as soon as it is uploaded, the way drawings are read. (Repeated at 3:51.) |
| 2 | 0:29 | RFP requirements, Scopes | "565 requirements · read by claude-haiku-5-5 · $0.07", "That reading cost $0.38", "about $0.75, 220 requests". | Never show AI cost or model names to MCN. |
| 3 | 0:53 | New project | The pre-bid RFI deadline can be set after the bid deadline. | Cap it: RFI deadline can't be after the bid deadline. |
| 4 | 1:08 | Project team | Members only have one name field. | First name and last (family) name. |
| 5 | 1:13 | Team ↔ trades | Creating a project never asks which trades each person owns. In Scopes & bid forms → dashboard, every trade says **"No owner yet"** and the project's team members can't be picked. | Assign trades to team members; the owner picker lists the project team. |
| 6 | 1:49 | Project name | Marcel's project shows as **"Project 2 ES – GMP TEST MK"** (and the RFP text reads "the Project 2 ES modernization"). | Keep the name the user typed. Nothing renames it. |
| 7 | 1:56 | Project team | **Sadie (Estimator)** appeared on the team; nobody added Sadie. | Only the people the user adds. |
| 8 | 2:06 | Milestones → schedule | Milestones entered in Project information did appear in Operations → Project schedule, "in a way". | When adding a milestone, ask for dates / how long it takes, so a proper schedule is built. |
| 9 | 2:48 | Milestones | A milestone date can be after the project's expected completion. | Block dates after completion. |
| 10 | 3:11 | Upload → sheet review | After upload, the popup listing sheets the AI couldn't name has thumbnails; clicking one does **not enlarge** it, so there's no telling which sheet it is. | Click to enlarge. (Marcel is sending a WhatsApp screenshot.) |
| 11 | 4:13 | 3D model → Interior finishes | **Build a schematic model from the drawings** → "No floor plan sheets were found. Upload the architectural drawings in Project files first." The drawings *were* uploaded. | The model builds from the uploaded drawings. |
| 12 | 4:30 | Top bar | Hovering the round icons (avatar, microphone, orange Ask Structor) shows nothing. | A small tooltip saying what each one is. |
| 13 | 4:48 | Menu | Assumes the pages outside the test list will be removed for MCN. | Clean menu for testing (see "What MCN will test"). |
| 14 | 5:08 | Drawing Flip | Hard to use. Picking **Blue – Concrete** dims the others, but the blue marks can't be found on the sheet; Orange – Aluminum & glazing tints the whole sheet. | Show only the selected trade's marks, and make them easy to find. |
| 15 | 6:19 | Drawing Flip | Trade counts are **0** for Mechanical, Equipment, Landscaping and others. | Those trades have work on the drawings; counts shouldn't be zero. |
| 16 | 6:54 | Structor Check & RFIs | No issues were found by itself. | It should find issues on its own. |
| 17 | 7:03 | Scopes & bid forms | "Matched multiple trades" (91 notes, Demolition / Mechanical / Each of them / None of them) — unclear what it is or what to do. | Explain it, or make it obvious. |
| 18 | 7:35 | Scopes → General scope | The standard checklist ("Add 70 to this bid form") — confusing; the **circles can't be clicked** to accept lines. | Clickable, clear. |
| 19 | 8:23 | Scopes → Detailed scope | Near-duplicates (B.5 vs B.5.1). Unclear what **Merge** does (does it delete one?). | Say what merge does. |
| 20 | 8:45 | Scopes | "found by the AI (claude-haiku-5-5) … That reading cost $0.38 … Have the AI read the sheets again (about $0.75, 220 requests)". | Don't show to users (same as #2). |
| 21 | 9:15 | Scopes | Accepted a line → "Scope review saved". **No way to un-accept.** | Undo an approval. |
| 22 | 9:32 | Scopes | Structural repairs (SR-301) lines appear twice: once grouped as "Structural concrete repairs, partial and full depth" and again as separate lines. "It actually read them twice." | One group, no duplicates. |
| 23 | 10:12 | Scopes ↔ Drawing Flip | Mechanical lines read from drawings (balancing valves, DP sensors) don't show on Drawing Flip. | Lines from drawings should show where they are on the sheet. |
| 24 | 11:01 | Scopes accuracy | Landscaping & turf cites only specs and one mechanical site-utility sheet; the landscape drawing set wasn't read. Wet utilities cites only P-400 and K-300 (plumbing, kitchen), not the civil utility sheets. | Read the whole set. "Some places it knows a bit, some places it's off or missing a lot." |
| 25 | 12:18 | RFP requirements | The **Ball in court** dropdown mixes departments (Marketing, Pre-construction…) with post-award phases (Concept design…). Picking a phase moved the row and the tab crashed with **"Aw, Snap! Out of memory"**; it worked after a reload. | Ball in court stays a department; the phase is its own thing with a "move to phase" option. |
| 26 | 13:13 | RFP requirements | Due dates are blank. | Read the dates from the RFP. |
| 27 | 13:26 | Quantity takeoffs | Nothing was taken off automatically; "Open trade" shows the scope and nothing can be done there. | (Not in the MCN test list.) |

## Plan for today (7 Dec)

1. **Side copy of the live site** — branch `snapshot/live-2026-12-07` and tag `live-2026-12-07` hold the
   site exactly as it was live this morning (commit `4833f47`). After MCN's test we switch back to the
   full site.
2. **Clean build for MCN** — one switch (`CLEAN_DEMO` in `app/lib/screens.ts`) hides every page that isn't
   in the test list, plus AI cost / model names. Turning it off restores everything.
3. **Fixes** — the items above that touch the pages MCN will test, in priority order.

Status of each item is recorded in [STATUS.md](STATUS.md).
