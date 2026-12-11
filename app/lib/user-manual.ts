import { pageGuides } from "./manual-pages";
import { ALL_SCREENS } from "./screens";

export type ManualGuide = {
  id: string;
  group: string;
  title: string;
  purpose: string;
  steps: string[];
  terms: { name: string; meaning: string }[];
  example: string;
  reality: string;
  related: string[];
};

const workspaceGuides: ManualGuide[] = [
  {
    id: "start", group: "Start here", title: "About Structor · start here",
    purpose: "Structor helps a construction team prepare a project before building starts. The team reads drawings and written requirements, lists the work each trade must price, compares subcontractor bids, and prepares a budget and handover. Think of it as a shared checklist and comparison desk—not an automatic decision-maker.",
    steps: [
      "Use the left navigation to choose a page. On a phone, open the menu at the top left. Quick find (Ctrl+K on Windows or Command+K on Mac) searches page names, not document contents.",
      "The menu follows what you are doing. From All projects it shows only the workspace tools: All projects, Subcontractor directory, Subcontractor aggregate limits, Estimator workload, Unit cost database, and AI memory. Opening a project adds its Preconstruction and Operations pages, with Back to All projects at the top and Preview as subcontractor at the bottom.",
      "Start with All projects and Project information to understand which building, deadlines, and estimate you are looking at. Sample project information is illustrative and should be checked against the actual documents.",
      "Follow the Full workflow guide below to understand the order of work. You do not have to fill every preview screen before using Bid leveling.",
      "Click the floating question mark on any page to open that page’s instructions. Search this manual by a word such as bidder, Gmail, floor plan, or allowance. Browse Start here for the big picture, or Glossary for unfamiliar terms.",
      "Close this manual with the X or Escape to return to the same screen without losing your place. Opening a different app page can reset that page’s unsaved preview data; export important work first.",
    ],
    terms: [
      { name: "Owner / client", meaning: "The person or organization paying for the building." },
      { name: "General contractor / project manager", meaning: "Coordinates the whole project and compares specialist companies’ prices." },
      { name: "Estimator", meaning: "Works out the required quantities, costs, and missing scope before a price is agreed." },
      { name: "Subcontractor / bidder", meaning: "A specialist company, such as a steel or electrical contractor, offering to do a portion of the work." },
    ],
    example: "Marcel’s team checks whether each steel bidder included all the required steel work. If one price excludes roof anchors, they record the gap, estimate the missing cost, and review it before comparing prices.",
    reality: "This version combines working local tools with interface previews. Project records, the bid-leveling workspace, and many preview edits save in this browser when storage is available. Actual uploaded file contents and unsaved forms are not permanently stored. Preview invitations and messages are not sent, and the screens are not yet one fully connected live project database.",
    related: ["workflow", "saving", "glossary", "leveling"],
  },
  {
    id: "workflow", group: "Start here", title: "The full workflow, end to end",
    purpose: "The basic chain is documents → scope → bids → comparison → budget → award → turnover. Each stage answers a different question. The intended workflow below explains how the screens fit together; automatic transfer between all of them is not implemented.",
    steps: [
      "Understand the job. In Project information, record the building, dates, and planning value. Documents holds the reference files: drawings show layout; specifications describe materials and quality; an RFP describes what the client is asking for.",
      "Work out what must be included. Use Scopes & bid forms to list each trade’s requirements; Structor’s AI can propose items from the documents, each citing its page, for an estimator to accept or reject. Quantity takeoffs builds the contractor’s own estimate trade by trade. List of drawings, List of specifications, Revision comparison, and Structor Check help organize the documents, their changes, and questions.",
      "Ask companies to price the same job. Scopes & bid forms is where estimators approve each trade’s checklist and publish it. Bid packages lists each trade’s owner, due date, invited companies, and follow-up log. Subcontractor directory is the company contact list shared by every project. The Subcontractor portal is what an invited company sees: the published bid form, its answers and price, RFIs and, once awarded, submittals. It is not in the contractor’s sidebar; the contractor opens it as a preview.",
      "Collect and review offers. A bid contains a price plus inclusions, exclusions, and qualifications. Companies answer in the Subcontractor portal, or email a proposal: the AI reads it against the bid form, and an estimator checks the reading under Review proposals in Bid packages before it becomes a bid revision. The configured Gmail Proposal inbox can list emails and attachments.",
      "Compare like for like in Bid leveling. Start from the supported Excel template or the demo, check each bidder’s Y/N/P answers, add notes and justified adjustments, and resolve exceptions. Only fully eligible reviewed bids appear in the reviewed ranking.",
      "Plan the overall cost. Budget summary holds the cost plan by cost center and CSI code; each trade’s forecast can be the in-house estimate or a leveled bid, and Trade variance shows the difference between them. Allowances reserves money for undefined work and is counted once.",
      "Prepare the award and handover. Contracts and Exhibits describe what the selected company will deliver. Project schedule records milestones. Each Bid package keeps its own messages with the invited companies, and Preconstruction to-do checks that the delivery team gets the right records. These are draft/preview tools, not executed contracts or delivered communications.",
      "Keep a copy. Export reviewed mapped work to Excel from Bid leveling, and download a JSON backup before replacing or resetting the active workspace. Other screens provide their own CSV or draft downloads where offered.",
    ],
    terms: [{ name: "Scope vs price", meaning: "Scope is what is included. Price is what it costs. The cheapest price is not necessarily the cheapest complete offer." }, { name: "Human review", meaning: "An estimator checks the source and makes the decision; a generated or prefilled value is not proof." }],
    example: "A steel proposal is $100,000 but misses $10,000 of required work. With a verified $10,000 adjustment and a 2% bond on the subtotal, the comparison total is $112,200. This is an explanation of the calculation, not a project quote.",
    reality: "The order above describes the product workflow. It does not mean uploading one file currently completes all these steps. The live Excel calculation and the prepared 3D viewer work independently of the other preview modules.",
    related: ["documents", "scopes", "packages", "leveling", "budget", "turnover"],
  },
  {
    id: "projects", group: "Workspace", title: "All projects",
    purpose: "This is the list of construction jobs in the workspace. A project is the overall building job; a bid package is only one trade’s portion of that job.",
    steps: [
      "Search by project name, or filter by the All projects, Preconstruction, Design development, and Bidding tabs.",
      "Click a project card to select it and open its Project information page.",
      "Choose New project or Your next project. Enter a name, location, type, internal project value, and brief description, then choose Create project.",
      "Review the new record using Edit information. Size, architect, and dates begin with sample defaults and must be updated for your actual project.",
      "Choose Back to All projects at the top of the menu to switch projects. Each project keeps its own files, scopes, takeoffs, budget, bid leveling workbook, and other saved screen data; the subcontractor directory is shared by every project. Keep exports of important work.",
    ],
    terms: [{ name: "Design development", meaning: "A stage where the design is being refined before final construction details are complete." }, { name: "Bidding", meaning: "The stage when companies are being asked to submit prices." }],
    example: "Create a school modernization project to demonstrate its project brief and dates. A new project opens the Preconstruction to-do at step 1, Project information & documents: upload its drawings (and the project manual when you have it), and Structor suggests its trades and writes their scopes with AI. Its 3D studio stays empty; the traced model is the Project 1 sample's.",
    reality: "Project records are saved in this browser. The RFP field on the form keeps the file's name only; upload the RFP in step 1 of the Preconstruction to-do (or Project files, category RFP) to have its details read and reviewed. Project 1 holds the sample content; other projects hold only what is entered for them. Bid leveling shows labelled demo data until a workbook is imported for the project.",
    related: ["information", "saving", "documents"],
  },
  {
    id: "information", group: "Preconstruction", title: "Project information",
    purpose: "The project’s cover sheet: what is being built, where it is, the design contact, key dates, and internal planning value. Use it to get oriented before reviewing any trade.",
    steps: [
      "Kickoff holds the bid captain's dates and rules from the kickoff email: scopes due to subs, RFI responses expected (never before the pre-bid RFI deadline), the drawing flip day, the job walk date and its notes, the minimum bids per trade (three unless you change it) and wage scale, with which one when there is one (e.g. Davis Bacon Wages). The Preconstruction to-do uses them: a trade with fewer invited companies than the minimum gets a task, and scope and RFI tasks show the dates.",
      "Project milestones list when each part of the work starts: interior gut or selective demolition, full building raze, erosion and sediment control, site demolition, earthwork, site utilities, geothermal well drilling, foundations to grade, superstructure erection, MEP work, roofing and waterproofing, façade finishes, interior finishes, landscaping and site furnishings, and interior furnishings. Leave dates blank until they're known, remove what doesn't apply and add your own; none can start before the construction start. The Project schedule adds the dated ones as milestones, and Suggest schedule with AI builds around all of them.",
      "Certifications take the share of the project each requires (35% CBE means CBE-certified firms must hold 35% of the project's value). Compliance, at the end of Subcontractor outreach, tracks the awarded subcontractors against it.",
      "Choose the estimate stage when creating or editing a project: Concept, Schematic design, Design development, Construction documents, Guaranteed maximum price (GMP) or Issued for construction (IFC). This records drawing/estimate maturity separately from the project status. Old records stay Not recorded until updated.",
      "Money and areas get their thousands commas as you type. Under Bid documents, drop the RFP, the drawings and the specifications onto their boxes (or choose them): they upload in the background after you create or save the project, and a notice says when they're done.",
      "Read the project brief, architect, project size, and dates. Bid deadline is when prices are due; Pre-bid RFI deadline is when clarification questions should be submitted.",
      "Choose Edit information. Update the name, location, architect, size, dates, internal project value, and brief; choose Save project.",
      "Use Budget breakdown to inspect the separate budget preview. It is not calculated from the internal value field.",
      "Open Project files or RFP & bid requirements to go to Documents, and Bid packages to go to trade invitations.",
      "Subcontractor view opens the portal preview. Manage next to Project team opens Settings, where example roles are described.",
    ],
    terms: [{ name: "Project size / SF", meaning: "Building area in square feet. Check the actual source area rather than relying on a sample value." }, { name: "Internal estimate", meaning: "A team planning figure, not the amount a bidder has submitted." }],
    example: "Set the actual bid deadline and RFI deadline in the project record so the project brief is accurate. Other sample schedule and dashboard dates are not automatically synchronized with these edits.",
    reality: "Edits to this record save locally in this browser. The team list is illustrative. TEAM VIEW and role labels are design labels, not enforced security permissions in this prototype; do not treat this as a secure client-sharing boundary.",
    related: ["projects", "schedule", "settings"],
  },
  {
    id: "model", group: "Preconstruction", title: "Interior finishes (3D model studio)",
    purpose: "Explore the prepared interior of Project 1 on both floors. Rotate the building, select floor finishes, transitions, walls, doors, and storefront, read their quantities and the architect's finish schedule, and compare them with the supplied drawing sheets.",
    steps: [
      "In 3D model, drag to rotate, use the mouse wheel or pinch to zoom, and right-drag to pan. The viewer also provides zoom, home/reset, and top-view controls. Focus the canvas and use arrow keys to move the view.",
      "Use Cutaway to lower the displayed walls and see inside. Material colours distinguish assigned material types; room labels identify spaces. The walls toggle can hide vertical elements so floor zones are easier to see.",
      "Click a visible model element or choose one from the element list. Read the inspector for its material or assembly, evidence, and assumptions. Inspect the gym floor is a quick way to start.",
      "For a floor finish the inspector shows the architect's finish schedule row (tag, manufacturer, product, color, size, comments, and specification section) and its gross base. A transition strip shows its type, the A12.1 detail, and the two rooms it sits between. A floor with no product tag on the finish plan, such as office 206 and closet 206A, shows an amber No product tag card instead: what A12.3 shows for that room and a button to open A12.3. Its area is counted, with no finish or base.",
      "Select a stud partition to see its Architect's partition schedule card: the A8.1 type and schedule, and a badge for how the type is known. Plan tag read means the tag on A1.1 or A1.2 points to that wall; General note 3 means it is untagged and so SA3.20; Type unverified, in amber, means a tag sits nearby but can't be tied to the wall, and the reason is shown. Below are construction, height and rating, stud width, gypsum board, unique condition, rough thickness, modeled thickness, and fire rating. Where A8.1 says <varies>, the modeled thickness is the legend's nominal. Select A8.1 · page 64 to open the partition sheet beside the model.",
      "The partition card also shows the type's typical section from A8.1, the drawing above its schedule (S_-_-1 with gypsum board on one side, or S_-_-2 on both). A8.1 numbers no details and references no top- or bottom-of-wall detail, so the section is the schedule's own drawing. Every selected object shows its evidence label: Measured, assembly documented, Measured, assembly unverified, or Illustrative placement, unless you have reviewed or flagged it.",
      "Above the model, choose Both levels, Level 01, or Level 02. The choice limits the model, the interior takeoff totals, and the room labels to that level, and clears the current selection.",
      "Level 02 has no floor over the gym, the mechanical yard, or the lobby. While Both levels or Level 02 is showing, Open-to-below areas outlines them on Level 02, labelled \"Level 02 · no floor\". Select it again to hide the outlines.",
      "Open Room finish schedule for every room on both levels: floor finish and area, base tag and gross length, transition strips, doors, and wall run. Where the finish plan draws a finish line inside a room, as in game room 213 and multipurpose room 1, the room lists each finish zone with its own SF, and the base column gives each zone's base tag and gross LF. A strip along that line reads Within this room; a strip between two rooms reads To room and appears under both rooms, so count it once. Choose a room to select its objects in the model.",
      "Open Door & frame schedule for all 50 doors on A8.2. Search by door, material, panel type or hardware set, and filter to Modeled openings, Schedule only, or Hardware conflicts. The heading counts openings and listed panels: a pair is one opening with two leaves, and coiling counter door 209A has no hinged leaves. Choose a modeled door to select it in the model; choose a schedule-only door (gates G101 and G102, pool building door P101, stair exit S102) to read its record.",
      "Select a door for its Architect's door & frame schedule card: panels, size per panel, panel material and type, glass type, frame, fire rating, and the head, jamb and sill detail references. The width line compares the traced opening and each leaf with the schedule within a 3 in. tolerance: Width within trace tolerance, Width needs checking, or No numeric panel width. A8.2 · page 65 opens the schedule sheet.",
      "The Door hardware card compares the set A8.2 gives with the sets that list the door in the project manual (section 08 71 00): Sets agree, Different set numbers, Door listed in several sets, or Door not listed in manual sets. Both sources are kept for review. Expand a set for its items with the quantities stated for the set (not multiplied by leaves), finish and manufacturer. Manual pages aren't loaded in the viewer, so a manual source opens a reference card instead of a sheet.",
      "Ceilings are hidden when the studio opens. Turn on Ceilings with the other display toggles; choosing a ceiling, the Ceiling zones takeoff card, or Ceiling zones in the object type filter turns them on for you. Ceilings sit at their marked height above each room's floor; walls keep their full height to the deck and pass through them.",
      "The Ceiling zones takeoff card totals the measured area of every traced zone, including zones whose type or height is unresolved, and shows how many are unresolved. Tags that have no traced zone are not counted.",
      "Open Room ceiling schedule for every zone by room: plan tag, Height AFF, Elevation, Zone area SF and Coverage (Recorded, Height unresolved, or Type / height unresolved). Search by room, ceiling tag or height, and filter to All ceiling zones, Type and height recorded, or Unresolved zones. Each room's total covers all of that room's zones on the shown level, even when the filter or search hides some of them. Coverage notes lists the rooms with no ceiling shown and the tags without a zone, each with View plan.",
      "Select a ceiling for its Reflected ceiling plan card: the tag as printed, the legend entry, height above floor, model elevation (the level's floor plus that height), the interpreted schedule link and why, the zone outline's source, paint, and any source differences, such as the kitchen's 4x4 legend against the 2x2 schedule, which stay unresolved. A zone without a recorded height isn't placed in 3D: selecting it opens Compare with its source outline, and Focus is unavailable.",
      "Use Focus to center on a selection, and Isolate to see it alone. Show all restores the rest of the model. Use the home/reset view control if you lose your orientation.",
      "Choose Compare with source or the Compare tab to see model and source together. Blueprint shows the source sheet alone. Select a source reference to inspect the related sheet, use its zoom control, and open the full-size image for detail.",
      "Use Expand model workspace for more room, then Exit expanded view to return. About this model explains the reconstruction limits. The floating question mark remains available while the model is expanded.",
      "Choose Walk through for a first-person tour at a fixed eye height. Drag to look; use W A S D or the arrow keys to move, Q and E to turn, and R and F to look up or down. On a touch screen, hold the on-screen arrows. You can still select objects to inspect them. Exit walkthrough or Esc leaves the tour and restores your model settings.",
      "The tour starts on the level you have chosen. With Level 02 selected in the interior view it starts in Circulation 200 at 19.25 ft eye height (5.25 ft above the second floor), facing along the corridor; otherwise it starts in the Level 01 lobby at 5.25 ft. Return to walkthrough start goes back to that level's starting position and heading. Choosing another level ends the tour.",
    ],
    terms: [{ name: "Cutaway", meaning: "A viewing aid that shortens walls so you can see inside; it does not mean the real walls have been shortened." }, { name: "Assembly", meaning: "The layers making up an element, such as framing, insulation, and boards in a partition." }, { name: "Documented vs illustrative", meaning: "A material may be described in the drawings, while its assignment to an approximate model element still needs checking." }, { name: "Walkthrough", meaning: "Fixed-height navigation through the prepared model. Walls do not stop you and there are no stairs; it shows the space, not a measured route." }, { name: "Gross base", meaning: "The base length along a floor finish's edge with door openings not deducted. A finish line inside a room carries no base. Deduct the openings for a net quantity." }, { name: "Opening and leaf", meaning: "An opening is one door location, counted once; a leaf is a hinged door panel in it. A pair of doors is one opening with two leaves." }, { name: "Hardware set", meaning: "A numbered list of door hardware in the project manual, such as hinges, locks and closers, with the doors it applies to. A8.2 names one set per door." }, { name: "Ceiling height and elevation", meaning: "The height printed on the reflected ceiling plan is measured from that room's finished floor. The elevation adds the level's floor height, so a 9'-0\" ceiling on Level 02 sits at 23 ft." }, { name: "Partition type", meaning: "The A8.1 wall type code. SA3.21 reads: steel studs, full height, 3 5/8 in. studs, one layer of gypsum board each side, sound attenuation full height. Interior partitions without a tag are SA3.20 by general note 3 on A1.1 and A1.2." }, { name: "Transition strip", meaning: "The strip where two floor finishes meet at an opening, such as TS-04 between carpet and concrete; its type comes from the A12.1 finish schedule." }],
    example: "Select the gym floor, inspect its finish information, then open the relevant finish sheet beside the model. Use that as a visual explanation of the source-to-model workflow, not a certified material quantity.",
    reality: "Level 01 and Level 02 are manually approximated from A1.1 and A1.2; heights and placements are simplified and highlighted source positions are approximate. Floor finish tags are read from the finish plans, A12.2 for Level 01 and A12.3 for Level 02, and resolved through the A12.1 finish schedule for product, color and base. Office 206 and closet 206A have no floor tag on A12.3, so they stay unassigned; the office's door mark says resilient flooring but not which product. A12.3 doesn't tag bases, so each floor's base is the one A12.1 pairs with it, such as TB-02 with QT-01. Base runs are gross: door openings are not deducted, and finish lines inside a room are left out. The model shows the field base WB-01; A12.1 puts WB-02 and WB-03 along walls painted PT-02 and PT-03, and that split isn't modeled. Level 01 transition strips sit at the traced door openings and are typed from the schedule. Level 02 strips sit where A12.3 marks a finish change and follow A12.1's transition detail for the two finishes; where concrete meets concrete, A12.1 has no strip, so none is shown. The A12.3 mark SLE is read as sealed concrete. Level 02 strip lengths are the door openings drawn on A1.2, not door schedule widths. Stair A on Level 02 isn't traced, stair B is shown as a flat zone, and the elevator has no floor zone. Partition types come from the A8.1 schedules. A wall carries a plan tag only where the tag's leader can be followed to it; walls with a nearby tag that can't be tied to them are marked unverified and stay SA3.20. Where A8.1 says <varies>, the model uses the legend's nominal thickness. Tags on walls that aren't traced as partitions, such as furring on exterior walls, are not modeled. Doors on both levels are traced from the door swings on A1.1 and A1.2 and carry their A8.2 schedule row and the project manual's hardware sets; leaves are drawn at scheduled sizes from the traced hinges, and a pair counts as one opening. Walls still run across door openings, and frame profiles are not modeled; head, jamb and sill details are references to A9 sheets that aren't loaded. Eight doors have hardware set conflicts between A8.2 and the manual, and two manual door numbers (119B, 120A) aren't on A8.2; none of these is resolved or treated as an alias. A8.2's glazing column is blank, so no door glass type is specified even where the panel type has glass. The outdoor gates, the pool building door and stair exit S102 are on the schedule only. Ceiling zones on both levels are traced from the reflected ceiling plans A3.1 and A3.2, mostly from the plans' own zone outlines; a few with no outline are traced and say so. A zone takes a tag only where the tag sits in it or its leader ends in it. Heights are above each room's floor as printed; the elevation adds the level, and walls keep their own heights because they run to the deck. Tags print APC-1 and APC-2, which are linked to A12.1's ACP-01 and ACP-02 as an interpretation; the kitchen's 4x4 legend size against the 2x2 schedule entry is not resolved. MPC and PSM-1 are unscheduled, and PT-05 ceiling paint has no color yet. Four zones have no tag or no clear height, fifteen rooms show no ceiling, and five printed tags aren't tied to a zone, including PSM-1 and the outdoor canopy; ceiling perimeters are gross zone boundaries, not trim quantities, and bulkhead faces are A11.1 references only. Wall finishes are recorded face by face from the finish plans' tags, the interior elevations and the enlarged plans: a face can carry several bands, such as tile below paint. A face is tied to a traced wall only where the tag's leaders or the elevation's title and plan marker place it; others are kept as unresolved, or as not traced where the model shows storefront or doesn't trace the wall. Faces nothing names are not noted: the room finish schedule the finish plans refer to isn't in the drawing set, and no field paint is assumed. Lengths come from traced walls; areas only where a band's height and run are both dimensioned. Accent bases WB-02 and WB-03 split a room's base only along such a supported run. Conflicts stay visible: the gym elevations' WB-02 against the schedule's VWB-01, tile bases against TB-01, plan PT-02 against elevation PT-03 at two niches, and two swapped restroom elevation titles. Column paint, window film, corner guards and casework are not wall finishes. Toilet partitions, lockers, and furnishings are not modeled yet. Structure, services, and the roof are in the other three views as illustrative placements. Uploading another PDF does not generate a new model, and this is not survey or BIM accuracy or a construction-ready takeoff.",
    related: ["documents", "drawings", "specs", "takeoffs"],
  },
  {
    id: "model-mep", group: "Preconstruction", title: "MEP coordination",
    purpose: "See the mechanical, plumbing, electrical and fire-protection systems on their own, so routes and conflicts between trades can be understood before they are priced.",
    steps: [
      "Open MEP coordination to see ductwork, piping, sprinklers, electrical equipment and fixtures over the building outline.",
      "Select an object in the model or the list. The inspector shows what it is, its level and room, quantity and dimensions, CSI division and specification section, properties, and the drawing sources it comes from.",
      "Use the division controls to show or hide trades in this view; the choice is kept for the project.",
      "Verify an object once its quantities and properties can be relied on, or flag it with a note saying what needs checking. The evidence label above the caution says what the object rests on: Measured, assembly documented; Measured, assembly unverified; Illustrative placement; or, after your review, Reviewed or Flagged in review.",
      "Select several objects, or every object of the same assembly, to total their quantities by unit.",
      "Choose Walk through for the same fixed-height, first-person tour as Interior finishes: drag to look, W A S D or arrows to move, Q and E to turn, R and F to look up or down, Esc to exit.",
    ],
    terms: [{ name: "Evidence label", meaning: "What an object rests on, instead of a percentage: measured from a scaled sheet with its assembly documented, measured with its assembly still unverified, or placed for illustration. A traced measurement follows the drawn lines; only your review confirms it." }, { name: "Verified / flagged", meaning: "The contractor's review of an object: verified can be relied on; flagged needs checking, with a note." }],
    example: "Select the gym supply duct to read its length and size, then check how it runs past the sprinkler main and the light fixtures below the roof.",
    reality: "Every object in this view is an illustrative placement on the traced Project 1 plan: positions, sizes and products are not taken from the mechanical, plumbing, electrical or fire-protection drawings, so each is labelled Illustrative placement. Reviews and show/hide choices save in this browser for the open project. This page is on Project 1 only. On any other project the 3D model studio shows Interior finishes: the model the app builds from that project's own drawings.",
    related: ["model", "model-structural", "drawings"],
  },
  {
    id: "model-structural", group: "Preconstruction", title: "Structural model",
    purpose: "See the building's structural bones — slabs, columns and roof framing — without the finishes.",
    steps: [
      "Open Structural model to see the concrete slabs, steel columns and roof girders.",
      "Select an object in the model or the list. The inspector shows what it is, its level and room, quantity and dimensions, CSI division and specification section, properties, and the drawing sources it comes from.",
      "Use the division controls to show or hide trades in this view; the choice is kept for the project.",
      "Verify an object once its quantities and properties can be relied on, or flag it with a note saying what needs checking. The evidence label above the caution says what the object rests on: Measured, assembly documented; Measured, assembly unverified; Illustrative placement; or, after your review, Reviewed or Flagged in review.",
      "Select several objects, or every object of the same assembly, to total their quantities by unit.",
      "Choose Walk through for the same fixed-height, first-person tour as Interior finishes: drag to look, W A S D or arrows to move, Q and E to turn, R and F to look up or down, Esc to exit.",
    ],
    terms: [{ name: "Evidence label", meaning: "What an object rests on, instead of a percentage: measured from a scaled sheet with its assembly documented, measured with its assembly still unverified, or placed for illustration. A traced measurement follows the drawn lines; only your review confirms it." }, { name: "Verified / flagged", meaning: "The contractor's review of an object: verified can be relied on; flagged needs checking, with a note." }],
    example: "Select a gym slab to read its area, thickness and concrete volume in cubic yards.",
    reality: "Every object in this view is an illustrative placement on the traced Project 1 plan: positions, sizes and products are not taken from the structural drawings, so each is labelled Illustrative placement. Reviews and show/hide choices save in this browser for the open project. This page is on Project 1 only. On any other project the 3D model studio shows Interior finishes: the model the app builds from that project's own drawings.",
    related: ["model", "model-mep", "model-exterior"],
  },
  {
    id: "model-exterior", group: "Preconstruction", title: "Exterior model",
    purpose: "See the building the app built from your floor plans with its outside walls in the materials the exterior elevations name: brick, precast, EIFS, fiber cement, CMU, metal panels, storefront and windows, railings, screen walls. Every project with a model from its drawings has one.",
    steps: [
      "Build the model from the drawings on Interior finishes first; the exterior is drawn on its levels and footprints.",
      "Choose Read the facade from the elevations. The app finds the exterior elevation sheets in Project files, reads each sheet's views and its legend, then each view's level lines and material notes or tags. Where the PDF has real text, the tags' places come from it.",
      "The areas come from the elevation's own lines: each enclosed area between its outlines takes the material whose tag sits in it or whose note's arrow lands in it. Areas with the same hatch take the same material, and blank areas in the same band or column (a cast stone band, a strip of panels) take a named neighbour's. Railings, windows and doors are named only where a tag or note marks them.",
      "Check the reading, then choose Keep this facade to save it with the model, or Discard. A rebuild of the model reads the facade again; if that fails it keeps the one you saved.",
      "Drag to orbit and scroll to zoom. Click a wall to see its materials on that face of the model and the elevation it comes from.",
      "In Facade materials, each material shows its square feet measured on the elevations as drawn, per elevation, and the sheet it was named on. Click a material to pick it out on the model; click its sheet to open the drawing.",
      "Open Elevations read for each view: its sheet, the way it faces, and how many areas were named by tag, by note, by matching hatch, and not named.",
    ],
    terms: [{ name: "As drawn", meaning: "Square feet measured on the elevation: an angled wing shown in a square elevation is foreshortened there. Openings are their own areas, so a wall material's square feet leave them out." }, { name: "Not named", meaning: "An area the elevation draws but no tag, note or matching hatch names. It shows plain on the model rather than guessed." }],
    example: "On Project 1, read the facade to see the brick in running bond, the Flemish bond on the top half of the gym, the cast stone bands and copper panel strips, and the storefront, each with its square feet.",
    reality: "Each elevation is lined up with the model by the building's ends and its printed scale; where a side is drawn in parts (\"EAST ELEVATION - SOUTH\"), the parts share that side in the order their titles name. Lining up by the column grid, window types with sizes, and each cladding's layers from the wall sections come later. Square feet are for checking against the drawings, not yet a takeoff.",
    related: ["model", "model-site", "drawings"],
  },
  {
    id: "model-site", group: "Preconstruction", title: "Site render",
    purpose: "Place the building the app built from your drawings on Google's photorealistic 3D map of its site, to see it among its neighbours.",
    steps: [
      "Set the site's street address below the map if the project address doesn't find it.",
      "Drag the building into place on the map, or use the move buttons; turn it with the rotate buttons until it matches the site plan.",
      "The placement is saved for the project, so everyone sees the building where you put it.",
    ],
    terms: [{ name: "Photorealistic 3D map", meaning: "Google's 3D tiles of the real site. It needs the project's Google Maps key; without it the page says so." }],
    example: "Open Site render on 2626 Penn Ave and turn the building until its bend follows Pennsylvania Avenue.",
    reality: "The building is the model built from the floor plans, without its facade colours yet. The map's accuracy is Google's.",
    related: ["model-exterior", "model"],
  },
  {
    id: "ifc-model", group: "Preconstruction", title: "Revit model (IFC)",
    purpose: "Read the architect's Revit model, exported as IFC, into a model takeoff: every wall, floor, door, window and fixture counted and measured by type and level, to check against the drawings and price by trade.",
    steps: [
      "In Revit, choose File > Export > IFC, IFC 2x3 Coordination View 2.0 (or IFC4 Reference View), Modify setup, and on the Property Sets tab tick Export base quantities. Export the .ifc file.",
      "Choose the IFC file. It is read in your browser as it loads, so a large model never has to fit in memory whole, and it isn't uploaded. The takeoff is saved with the project, so the team sees it.",
      "The model takeoff lists each type on each level: how many, and the length (LF), area (SF) and volume (CY) the model measures. Filter by element and level, or find a type or tag (door marks, wall tags).",
      "Price it adds a line to a trade's estimate in Quantity takeoffs: walls, floors, roofs and finishes by area, railings, beams, ducts and pipes by length, footings, piles and columns by volume, and the rest by count. The line is Not checked, and keeps the model's quantity so a newer model shows the change.",
      "Download Excel gives the whole takeoff. Read a newer IFC replaces it.",
    ],
    terms: [
      { name: "IFC", meaning: "The open file format Revit and other design tools export models in, so other software can read the elements and their quantities." },
      { name: "Base quantities", meaning: "The lengths, areas and volumes Revit writes with each element when Export base quantities is ticked. Without them Structor uses the dimensions Revit lists, and some elements have only a count." },
    ],
    example: "When Marcel's Jelleff IFC arrives, choose it here: the interior partition types come out with their square feet per level, ready to price in Drywall.",
    reality: "The takeoff is the model as the architect drew it: what isn't modelled isn't counted, and a curtain wall's panels and mullions are listed as their own elements as well as the wall. Areas are as Revit measures them (net of openings for walls when base quantities are exported). There is no 3D view of the IFC yet; the 3D pages show the model built from the drawings.",
    related: ["model", "model-exterior", "takeoffs"],
  },
  {
    id: "leveling", group: "Preconstruction", title: "Bid leveling",
    purpose: "Compare companies against the same checklist of work. Each scope row has a response, note, and adjustment for each bidder. A low price is only comparable after you have checked what it includes.",
    steps: [
      "Bid leveling opens on Trade packages: one tile per trade, in CSI order, with its estimator, its status (Awaiting bids, Bids in, Leveled or Awarded), how many bids are in and leveled, and the lowest bid. Choose a tile to open that trade's leveling sheet. Back to trades returns to the tiles.",
      "Bid sheet summary puts every trade on one sheet, like the Bid Sheet tab of a live bid sheet: Est., CSI, Trade, Budget, Carried, Delta and Cost/SF, then each bid side by side, lowest first. Carried is the lowest subcontractor, the same one the Budget page shows: a reviewed leveled total is carried ahead of a lower base bid that still needs leveling, and the label says which. Delta is carried minus budget; Cost/SF divides carried by the project's square feet. Budget is the trade's own budget lines; a trade that shares a line with other trades, such as the four site trades on Site improvements, shows a dash. The Total row adds the figures that exist. Export CSV for Excel downloads the sheet.",
      "Active trade names the comparison. Switch trade loads that trade's submitted portal bids immediately; a trade without bids shows an empty comparison. New submitted revisions load when you return to leveling. Refresh bids checks again. Reviews stay with their exact bid revision, and switching trades retains each trade's comparison for the budget.",
      "For real workbook work, choose Import Excel and select a supported .xlsx trade template. Read the import preview and warnings before Import this trade. This replaces the active workspace; download a backup first. Arbitrary Excel layouts and PDFs are not supported imports.",
      "Choose Add bidder, or click a bidder’s name to edit it. Enter company, contact, base bid, bond rate, and workbook level status. Blank price means no quote; an intentional $0 quote needs confirmation. NO — do not level keeps that bidder out of the ranking. The template has a limited number of bidder slots.",
      "Read each requirement and the actual proposal. Choose Y for included, N for excluded, P for partial, or N/A for not applicable. Leave an unclear answer blank instead of guessing. Add a note explaining exclusions, assumptions, or clarification needed.",
      "When a gap has been genuinely dealt with, tick Resolved for N or P. N/A needs both a reason in the note and Resolved. Enter any justified price adjustment and tick Approved for each non-zero adjustment. Merely typing an adjustment does not finish its review.",
      "Use Exceptions only or Next exception to find outstanding checks. Search scope narrows rows by text. Click a row to edit its description, section, estimator note, and Required for complete scope setting in the inspector.",
      "Read the summary and row totals. Low submitted bid is before adjustments. Provisional total includes the current adjustments and bond even while checks remain. Reviewed leveled low and ranks only include eligible bids with all required checks resolved. Variance is reviewed total minus budget; positive means over budget.",
      "Watch the saved status. Export Excel downloads mapped values in a preserved copy of the source workbook; it can export before every bidder is rank-ready. Changed unapproved adjustments are omitted, leaving the source value unchanged. Read export warnings and open/recalculate the file in desktop Excel before relying on formula totals. Backup JSON also keeps new/unmapped rows. Add scope item creates an unmapped row and can block Excel export until verified mapping exists. Load demo, on Project 1 only, replaces the active workspace with its sample demolition bids after confirmation.",
      "To plug a gap, choose Plug in an N or P cell. Plug missing scope checks the trade's Quantity takeoffs and shows the line that covers the missing work, for example Quantity takeoff: 3,000 SF. Choose Plug it, enter the Unit rate · USD, and lower the Missing quantity if the bidder priced part of it. Tick I checked the missing quantity, rate and supporting basis, then Apply approved adjustment. Tick This plug covers the full missing scope only when it does; that resolves the line. When no takeoff line fits, enter the quantity and rate yourself with their source.",
      "Proposal inbox lists submitted portal bids across trades; Review in leveling opens the bid. Gmail is optional. Cost suggestions does the plug check for every N/P gap of one bidder at once. The server calculates the money from quantity × rate. The budget uses the leveled price when all checks are complete. Illustrative bids and rates are labelled for testing.",
      "To close a gap in writing, choose Prepare clarifications. Structor drafts one letter per bidder for each required item they excluded, priced in part or left unanswered, quoting their own answer and the document that requires the item. Enter the recipient and a reply-by date and choose Send to (their name). Nothing is emailed: copy the signed reply link and share it yourself. The subcontractor opens the link without a password and answers each item Included, Add $ or Excluded, then chooses Save answers. Choose Refresh answers, read the apply preview, and choose Apply answers. Included marks the item Y and drops its plug; Add $ replaces the plug with their amount as an approved adjustment; both resolve the item and quote the written answer in its note. Excluded marks it N and keeps it open with its plug. Applying again changes nothing. A line whose response you changed after drafting is skipped, and a changed base bid blocks applying. Cancel request withdraws the link.",
    ],
    terms: [{ name: "Plug", meaning: "An amount added to a bid for scope it leaves out or prices in part, so bids can be compared on the same scope. Here it is a takeoff quantity times a unit rate the estimator enters." }, { name: "Carried number", meaning: "The figure a trade carries on the bid sheet: its lowest subcontractor, with a reviewed leveled total ahead of an unreviewed base bid." }, { name: "Y / N / P / N/A", meaning: "Yes, No, Partial, and Not applicable. There is no L response in this app; leveled describes a reviewed comparison, not a scope answer." }, { name: "Bond rate", meaning: "The percentage applied to base bid plus adjustments in this calculation. Verify the appropriate rate; do not assume the demo’s rate applies to every trade." }, { name: "Rank-ready", meaning: "A bidder has a valid price, valid costs, an allowed workbook level status, and no open required review checks." }, { name: "Clarification request", meaning: "A written question to one bidder about the gaps in their bid, answered through a signed link that only works for that request and expires after 30 days." }],
    example: "A bidder excludes anchors: mark N, describe the omission, enter a supported adjustment, approve that amount, and resolve the scope gap after review. Other unresolved rows still prevent that bidder from appearing as the reviewed low.",
    reality: "Portal bids, AI Cost Suggestions, reviewed comparisons, the lowest-sub budget and supported Excel import/export work in the shared browser demo. Trade comparisons are retained independently. AI only picks which takeoff or estimate line covers a gap; it never supplies a rate, and a takeoff line without one waits for the estimator's unit rate. A new submitted revision resets that bidder's earlier cost and coverage approvals. Older forms and superseded revisions are reference-only. Commercial drafts remain browser-local; these are not independent authenticated subcontractor accounts. Clarification requests and answers are stored on the server, so the subcontractor's answer reaches you from any browser; applying them changes this browser's leveling.",
    related: ["gmail", "saving", "bidders", "budget", "glossary"],
  },
  {
    id: "settings", group: "Workspace", title: "Settings",
    purpose: "Your company forms, how people sign in, connection options, the animation setting and the Project 1 sample. The initials in the top-right corner and Settings in the sidebar both open this page.",
    steps: [
      "Company forms holds your company's form that new awards and agreements use on every project.",
      "People & roles: each person signs in with their own email and password, and changes are recorded under their name. Your account changes your password and signs you out. A division leader adds people (each gets a temporary password, shown once, to pass on), sets roles, resets passwords and turns people off. Roles: a division leader can do everything and manage accounts; a project manager everything on the projects; an estimator scopes, takeoffs, bidding and leveling, but not awards, contracts or deleting a project; a viewer sees every page and changes nothing. The team password still opens everything until a division leader, signed in with their own account, turns it off. Subcontractors use the invitation link from Bid packages.",
      "Open Connections, then Gmail → View connection → Open bid workspace. In Bid leveling choose Proposal inbox to use the real read-only connector after setup.",
      "The Outlook, BuildingConnected, and Google Drive / OneDrive cards are planned integrations. Their buttons explain the preview; they do not authorize or synchronize those services.",
      "In Appearance, turn on Reduce animation if movement is distracting; it lasts until you reload the page. The interface also respects the device’s reduced-motion preference.",
      "Open Sample data to see the current Project 1 sample. Load updated sample backs up this browser's Project 1 data first, then reloads with the latest sample; a saved subcontractor directory keeps your companies and only gains sample companies it lacks. Saved backups lists each backup with Restore (your current Project 1 data is backed up before it is replaced), Download (a JSON copy), and Delete. When the sample has changed since this browser last saved Project 1 work, a banner offers Load updated sample or Keep my data.",
    ],
    terms: [{ name: "Connection", meaning: "An authorized link to another service. Seeing a service logo does not mean it is connected." }, { name: "Sample backup", meaning: "A copy of this browser's Project 1 data, made before a newer sample or an older backup replaces it, so nothing you saved is lost." }],
    example: "For a calmer walkthrough, enable Reduce animation. To inspect incoming proposals, use the Gmail connection route, not a Bid package's Messages tab, which is a separate draft conversation.",
    reality: "There are no separate accounts or roles yet: everyone signs in with the shared team password and changes are recorded under one name. Reduce animation lasts until you reload the page. Gmail needs server configuration and account authorization; the other connection cards are not live integrations. Sample data affects only the Project 1 demo in this browser; other projects and the shared subcontractor directory stay as they are, and if the browser has no room for the backup, nothing is replaced.",
    related: ["gmail", "saving", "packages"],
  },
  {
    id: "gmail", group: "Reference", title: "Gmail & proposal emails",
    purpose: "The read-only inbox helps you find proposal correspondence and download its attachments. It is an intake aid—not an automatic reader, sender, or bidder classifier.",
    steps: [
      "Open Bid leveling and choose Proposal inbox. If account authorization is needed, choose Connect Gmail. The workspace is saved before you leave for the connection flow; resolve any save error first.",
      "If setup is missing, ask the app administrator to configure the Gmail connection and matching callback address. A configuration error cannot be fixed by repeatedly pressing Connect. Never paste account passwords or secret keys into project notes.",
      "Authorize the intended Google account. Once you return, open Proposal inbox again and use Refresh Gmail to fetch current results.",
      "Read the sender, subject, date, and snippet. The inbox retrieves up to 20 messages with attachments from the last 30 days, with no next-page control. It is not a complete history of every bidder discussion.",
      "Click an attachment to download it. Read it and verify which project, trade, company, revision, and price it belongs to. A familiar sender or subject alone is not enough evidence.",
      "Return to the grid, add/edit the bidder, and manually record the base bid, Y/N/P answers, notes, and adjustments. Keep unclear answers blank and request clarification through your usual communication channel.",
    ],
    terms: [{ name: "Read-only", meaning: "The connector retrieves messages and attachments; it does not send email or change your mailbox." }, { name: "Automatic extraction", meaning: "Software reading a proposal and proposing structured fields. This is not enabled in the current inbox." }],
    example: "Download a steel proposal, confirm it is for the right Project 1 package, and enter its price and exclusions in Bid leveling. Opening the email does not create a bidder or mark rows automatically.",
    reality: "Connection availability depends on local server configuration and the account’s authorization. No automatic project matching, email-to-scope creation, bidder creation, PDF price extraction, or Y/N/P population is enabled. Outlook is planned, not another live inbox option.",
    related: ["leveling", "settings", "bidders", "saving"],
  },
  {
    id: "saving", group: "Reference", title: "Saving, exports & common questions",
    purpose: "Know what stays, what resets, and what to download. This is a local prototype, not yet a shared cloud record system. A toast saying a preview was saved is not the same as a permanent server backup.",
    steps: [
      "Project records save to this browser’s local storage. Bid leveling saves its current workspace and imported source workbook in browser storage. Keep the same browser profile and site address; localhost and 127.0.0.1 are different storage locations.",
      "Most document-register, scope, takeoff, and commercial preview edits also save locally when browser storage is available. They are stored separately for each project; the subcontractor directory is shared across projects. They do not synchronize across computers, users, or modules. Unsaved forms and actual uploaded-file previews can be lost on navigation; save entered fields and retain the original files.",
      "In Bid leveling, wait for a successful saved status, then use Export Excel for supported mapped workbook work. No Excel export is available without a supported source workbook; new unmapped scope rows also prevent a safe export. Read export warnings: unapproved changed adjustments are omitted, and formulas need recalculation in desktop Excel. A successful export does not mean every bid has finished review.",
      "Use Backup JSON before importing another workbook, loading demo data, or clearing browser storage. JSON is a data backup, not an Excel sheet; there is no JSON restore button in this interface. Keep the original workbook and downloaded exports as well.",
      "CSV exports elsewhere are simple tables for spreadsheet software. Contract and turnover downloads are text drafts or checklists. They are not a signed agreement, a delivered message, or a complete copy of all uploaded source files.",
      "If rows seem missing, clear search and exception filters. If no reviewed low appears, check missing price, intentional $0 confirmation, NO level status, unknown responses, unresolved N/P/N/A, and unapproved adjustments.",
      "If a page appears not to update another page, it may be an independent preview. The Subcontractor directory does not automatically create bidder columns in Bid leveling, and Budget summary does not automatically receive its live winning price.",
      "Use Download manual here for a portable Markdown text copy. It contains the instructions, not your project’s private data. You can read it in any text editor and share it as a usage guide.",
    ],
    terms: [{ name: "Local storage", meaning: "Information kept in this browser on this device. Clearing site data or using another profile can make it unavailable." }, { name: "XLSX / CSV / JSON", meaning: "XLSX is an Excel workbook; CSV is a plain table; JSON is structured data. These formats serve different purposes." }, { name: "PDF upload", meaning: "Currently a document preview/registration action, not automatic creation of a scope sheet or 3D model." }],
    example: "Before importing the next trade’s Excel sheet, export the current reviewed sheet and download its JSON backup. Importing replaces the active workspace rather than adding a second saved trade tab.",
    reality: "Do not rely on browser storage as the only copy of business-critical work. Preview security labels are not access controls. Review generated-looking sample content, source citations, downloaded quantities, and costs before relying on them.",
    related: ["leveling", "documents", "projects", "gmail"],
  },
];

/** Screen guides in menu order (Marcel's 7 Oct navigation); guides that aren't screens (Start here, Reference) keep their place. */
const menuOrder = (id: string) => { const i = ALL_SCREENS.findIndex(screen => screen.id === id); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
export const manualGuides: ManualGuide[] = [...workspaceGuides, ...pageGuides]
  .map((guide, i) => ({ guide, i }))
  .sort((a, b) => (menuOrder(a.guide.id) - menuOrder(b.guide.id)) || a.i - b.i)
  .map(({ guide }) => guide);
export const manualGroups = ["Start here", "Workspace", "Preconstruction", "Contracts & procurement", "Operations", "Subcontractor view", "Architect view", "Reference"];
export const glossary = [
  { name: "AI finding", meaning: "Something Structor's AI proposed from the project documents: a scope item, a drawing region, or a quantity, with its citation. An estimator accepts, corrects, or rejects it; nothing is used until accepted." },
  { name: "Addendum", meaning: "An official clarification or revision to the bid documents. Confirm which version each bidder priced." },
  { name: "Alternate", meaning: "A separately priced option that can be accepted or rejected. Do not silently add it to the base scope." },
  { name: "Allowance", meaning: "Money reserved for work or a selection that is not fully defined yet." },
  { name: "Base bid", meaning: "The original price offered by a subcontractor before leveling adjustments." },
  { name: "Bid form / scope sheet", meaning: "The checklist a trade is asked to price and answer so companies can be compared fairly." },
  { name: "Bid leveling", meaning: "Reviewing scope differences and justified price adjustments to compare equivalent offers." },
  { name: "Bid package", meaning: "One trade’s scope, documents, deadline, and invitation details." },
  { name: "Bidder", meaning: "A company submitting an offer to carry out part of the construction work." },
  { name: "BIM", meaning: "Building Information Modeling: coordinated model geometry and information. This prepared 3D preview is not a complete BIM model." },
  { name: "Bond", meaning: "Financial security for performance or payment; its premium is a cost that may need to be included in a bid." },
  { name: "Citation", meaning: "The document, page, and words an AI finding or proposal reading relies on. Text readings drop quotes that do not match their page. Image-only drawing citations require a visual source check; a matching quote alone does not prove the scope, geometry or quantity is correct." },
  { name: "Cost center", meaning: "A budget grouping such as modernization, addition, or site work." },
  { name: "Cost plug / adjustment", meaning: "A reviewed amount added or deducted to account for a scope difference. It needs a reason and a reliable cost basis." },
  { name: "CSI division", meaning: "A standard work category, for example 03 Concrete, 05 Metals, or 26 Electrical." },
  { name: "Drawing register", meaning: "The list of drawing numbers, titles, dates, disciplines, and revisions." },
  { name: "Evidence label", meaning: "What a 3D model object rests on: measured from a scaled sheet with its assembly documented or still unverified, an illustrative placement, or your own review. It replaces a confidence percentage, which would suggest an accuracy nobody measured." },
  { name: "EA / LF / SF / CY", meaning: "Each (count), linear feet (length), square feet (area), and cubic yards (volume). Quantities and unit prices must use matching units." },
  { name: "Elevation / section / floor plan", meaning: "A side view, a cut-through view, and a top-down layout. A floor plan alone does not prove all heights or hidden construction." },
  { name: "Exception", meaning: "An answer or cost that still needs attention before a bid is ready for comparison." },
  { name: "Exclusion", meaning: "Work the bidder has explicitly left out of its price." },
  { name: "Exhibit A", meaning: "The scope-of-work attachment to a subcontract. Other exhibits can list drawings or supporting requirements." },
  { name: "GMP", meaning: "Guaranteed Maximum Price: a contractual pricing arrangement. A filename containing GMP is not evidence that a current app estimate is guaranteed." },
  { name: "Inclusion / qualification", meaning: "An inclusion says work is covered. A qualification limits or conditions what the offer covers." },
  { name: "Leveled low", meaning: "The lowest eligible reviewed comparison total, not simply the smallest submitted price." },
  { name: "In-house estimate", meaning: "The contractor's own direct-cost estimate for a trade, built in Quantity takeoffs. It can become the trade's budget forecast and is compared with the leveled bids in Trade variance." },
  { name: "MEP", meaning: "Mechanical, electrical, and plumbing systems." },
  { name: "N/A", meaning: "Not applicable. In Bid leveling, record a reason and resolve the response. It does not mean unknown." },
  { name: "Procurement / award", meaning: "Procuring means selecting and arranging a trade partner. Award is the decision to give that company the work." },
  { name: "Proposal reading", meaning: "The AI's reading of an emailed proposal against the published bid form: base bid, item answers, exclusions, clarifications, and alternates, each cited. An estimator confirms it into a bid revision." },
  { name: "Provisional total", meaning: "The current calculated amount before all eligibility and review checks are necessarily complete." },
  { name: "RFI", meaning: "Request for Information: a question to clarify a missing, conflicting, or unclear project requirement." },
  { name: "RFP", meaning: "Request for Proposal: the client’s invitation and requirements for an offer." },
  { name: "Revision", meaning: "A newer issue of a document or drawing. Check its date and effect on scope and price." },
  { name: "Source / evidence", meaning: "The actual drawing, specification, proposal, or quote supporting a decision. A sample reference is not verified evidence." },
  { name: "Specification / spec matrix", meaning: "Specifications are written requirements for products and installation. A spec matrix organizes those requirements into a review table." },
  { name: "Takeoff", meaning: "A measurement or count of work from drawings, such as wall length or floor area—not necessarily its price." },
  { name: "Trade", meaning: "A specialist work area, such as demolition, concrete, steel, or electrical." },
  { name: "Turnover", meaning: "Handing the estimate, scope decisions, risks, and documents to the team that will deliver the project." },
  { name: "Unit cost", meaning: "Price per unit. Quantity × unit cost gives a line amount; check what the rate includes." },
  { name: "Variance", meaning: "The difference between two amounts. Bid leveling uses reviewed low minus budget: positive means over budget. Budget summary uses budget minus forecast: negative means over budget. Check the page's convention." },
  { name: "Y / N / P", meaning: "Yes—included; No—excluded; Partial—only some included. Blank means unknown. L is not a response option in this app." },
].sort((a, b) => a.name.localeCompare(b.name));

export function searchManual(query: string) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return manualGuides.filter(guide => {
    const text = [guide.title, guide.purpose, ...guide.steps, ...guide.terms.flatMap(t => [t.name, t.meaning]), guide.example, guide.reality].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function manualMarkdown() {
  const articles = manualGroups.flatMap(group => manualGuides.filter(guide => guide.group === group));
  return ["# Structor — website instruction manual", "A plain-language guide to the current local app. Working features and preview limitations are explained per page.",
    ...articles.map(g => `## ${g.title}\n\n${g.purpose}\n\n### How to use it\n\n${g.steps.map((s, i) => `${i + 1}. ${s}`).join("\n\n")}\n\n### What the words mean\n\n${g.terms.map(t => `- **${t.name}:** ${t.meaning}`).join("\n")}\n\n### Example\n\n${g.example}\n\n### What works in this version\n\n${g.reality}`),
    `## Glossary\n\n${glossary.map(t => `- **${t.name}:** ${t.meaning}`).join("\n\n")}`,
  ].join("\n\n");
}

/** A guide as plain text for the AI: title, purpose, numbered steps, the version note and terms. */
export const guideText = (g: ManualGuide) => [`# ${g.title} (screen id: ${g.id}, group: ${g.group})`, g.purpose, ...g.steps.map((s, i) => `${i + 1}. ${s}`), g.reality ? `Note: ${g.reality}` : "", ...(g.terms ?? []).map(t => `${t.name}: ${t.meaning}`)].filter(Boolean).join("\n");
