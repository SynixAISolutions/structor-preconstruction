# Status of Marcel's 6 Dec items — 7 Dec 2026

Numbers match [NOTES.md](NOTES.md). "Fixed" items are in the code and covered by `pnpm check` where noted.

## Clean site for MCN's test

`CLEAN_DEMO = true` in `app/lib/screens.ts` (one line). While it is on:

- **Menu and quick find** offer only: All projects, Project information, Project files, RFP requirements,
  Scopes & bid forms, Drawing Flip, Structor Check & RFIs, the 3D model studio, and Settings. Contracts &
  procurement and Operations disappear from the top bar; Workspace keeps All projects only. A link to any other
  page opens Project information (or All projects for a workspace tool). Checked in `check-manual.mjs`.
- **Project information** hides Subcontractor view, Architect view, Budget breakdown, the Bid packages link
  and the "Continue project setup" card (they lead to hidden pages). "RFP & bid requirements" opens RFP requirements.
- **No AI cost or model names** (`app/lib/clean-demo.ts`): RFP "read by claude-haiku-5-5 · $0.07" now reads
  "read by Structor AI"; Scopes' "found by the AI (claude-haiku-5-5)", "That reading cost $0.38" and
  "(about $0.75, 220 requests)" are gone; the confirm dialogs say "Structor AI will read …" instead of a dollar
  amount; the "Read with tools (test)" switch and model picker are hidden.

**After the test:** revert the one-line "Clean site for MCN's test" commit (it only sets `CLEAN_DEMO = true`). The untouched site from this
morning is on branch `snapshot/live-2026-12-07` / tag `live-2026-12-07`.

## Fixed

| # | Item | What changed |
|---|------|--------------|
| 6, 7 | "Project 2" and "Sadie" | The demo-name renamer (Whittier → Project 2, Safi → Sadie, Jelleff → Project 1) now touches only the three built-in sample projects. A project someone creates keeps its names, people and file text. `check-demo-names.mjs`. **Marcel's existing test project was already renamed and saved that way: rename it back once ("Whittier ES – GMP TEST MK") and re-add Safi.** |
| 1 | RFP not read until the page opens | The RFP and addenda now start reading as soon as they are stored, from whichever page is open (`RfpAutoReader` in `page.tsx`). |
| 2, 20 | AI cost / model names | Hidden on the clean site (above). |
| 3 | RFI dates after the bid deadline | The pre-bid RFI deadline was already capped. Now *RFI responses* are capped at the bid deadline too (date picker limit and a form error). |
| 4 | First and last name | Project team rows and "Add member" ask for First name and Last name; both are required. Existing one-word names show in First name, and saving asks for the last name. |
| 5 | Trade owners | The owner picker in Scopes & bid forms → dashboard lists everyone on the project team. |
| 9 | Milestones after completion | Milestone dates are capped at the expected completion (picker limit and a form error). |
| 10 | Can't enlarge a sheet in the upload check | Clicking a thumbnail opens the page large, with zoom and paging. |
| 11 | 3D: "No floor plan sheets were found" | Whittier's title blocks were read as "Revision", so no sheet was titled as a floor plan. When no title names a plan, the builder now uses the plan caption printed on each architectural sheet ("AREA PLAN - LEVEL 01"; the lower level "U1" counts as B1). `check-schematic-model.mjs`. Whether the walls then read well on Whittier still needs a try on the live project. |
| 12 | No tooltips on the top-bar icons | Theme, notifications, profile, Record feedback and Ask Structor each show a label on hover. |
| 14 (part) | Orange tint over the whole sheet | Drawing Flip no longer takes the ring between a sheet's border lines as a tag's area. |
| 18 | Standard checklist lines not clickable | Each line not yet on the bid form has a tick box: untick to leave it off. Lines already on the form show a check mark. |
| 21 | Can't un-accept a line | Clicking an accepted AI line's check takes it back to review and removes the bid-form line it made. `check-extraction.mjs`. |
| 25 | Ball in court mixed with phases; tab out of memory | The Ball in court column lists only departments, the Phase column only phases; moving a line to another stage is a separate "Move to …" group. Long sections show 50 lines at a time ("Show more"), which keeps the 565-line page light. |

## Not done today

| # | Item | Why / next step |
|---|------|-----------------|
| 8 | Milestones should ask for durations to build a real schedule | Needs a duration field per milestone and schedule logic. Operations is hidden for the test. |
| 13 | Record feedback button | Kept on, with a tooltip: MCN's recorded feedback reaches our inbox. One line to hide if you'd rather. |
| 14 (rest) | Drawing Flip is hard to read; finding the selected trade's marks | Needs a UX pass (zoom to the trade's marks, fewer controls). |
| 15, 23, 24 | Zero counts (Mechanical, Equipment, Landscaping); mechanical lines not on Drawing Flip; landscape and civil utility sheets not read | Reading accuracy on the Whittier set. Not investigated today; a likely contributor is that this set's sheet titles were misread from the title block (see #11), so the title-block reading for this architect's sheets is the first thing to check. |
| 16 | Structor Check found no issues by itself | Needs investigation on the live project. |
| 17, 19 | "Matched multiple trades" and Merge are unclear | Wording/UX pass. |
| 22 | SR-301 repairs read twice | Duplicate detection between the drawings reading and the spec reading. |
| 26 | Due dates not read from the RFP | The RFP reader keeps a date only when its quote holds the day; needs a look at why so few came through. |
| 27 | Quantity takeoffs | Not in the MCN test; hidden. |
