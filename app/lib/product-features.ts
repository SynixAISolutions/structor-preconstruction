// Features & roadmap (Danial, 9 Dec 2026, for Marcel's investor presentation): everything Structor does today, how its scopes
// are measured against MCN's own bid forms, what the presentation leaves out, and what ships next. Pure data: the page is
// app/ui/features-roadmap.tsx, and scripts/check-product-features.mjs keeps it complete (every page of the app described)
// and free of AI running costs, prices and model names ("make sure the whole website doesn't contain any information like
// 'this costs this much to run with AI'").
//
// Whether a feature is in this demo or held back is never written here: it comes from the page it lives on and whether
// the site offers that page (lib/screens screenOffered, CLEAN_DEMO), so the labels stay true when the full site returns.

import { ALL_SCREENS, CLEAN_DEMO, screenOffered, type Screen } from "./screens";

/**
 * A feature of Structor today. `screen`: the page it lives on (none: it works across the site); `also`: other pages it
 * describes too (the list of specifications beside the list of drawings).
 */
export type Feature = { name: string; detail: string; screen?: Screen; also?: Screen[] };
/** `summary`: what the group adds to its title, when there is something to add. */
export type FeatureGroup = { id: string; title: string; summary?: string; features: Feature[] };

/** On the site now: shown in this presentation, held back from it, or (on the full site) simply live. */
export type FeatureStatus = "demo" | "held" | "live";
export const STATUS_LABEL: Record<FeatureStatus, string> = { demo: "In this demo", held: "Built · held back", live: "Live" };

/**
 * Where a feature stands. On the presentation's clean site, a feature whose page is offered is "In this demo" (sample-only
 * pages count: the sample project is part of the demo), one whose page is switched off is "Built · held back", and one with
 * no page of its own works everywhere, so it is in the demo. On the full site everything here is live.
 */
export function featureStatus(feature: Feature, clean = CLEAN_DEMO): FeatureStatus {
  if (!clean) return "live";
  if (!feature.screen) return "demo";
  const def = ALL_SCREENS.find(s => s.id === feature.screen);
  return def && screenOffered(def, true, clean) ? "demo" : "held";
}

/** The pitch: what Structor is, in one sentence. */
export const PITCH = "Structor reads a contractor's complete bid set, the drawings, the project manual and the RFP, and carries every trade from its scope to a signed subcontract.";

/** Held-back pages, explained once (Danial: "even the things that we removed for this presentation, they explain the whole thing"). */
export const HELD_BACK_NOTE = "Pages marked Built · held back work on the full site today. They are switched off for this presentation so it stays on reading the bid set, and one setting brings them all back.";

// ---------- Proof: scope accuracy, measured by hand against MCN's own bid forms ----------

/** One measured result: `found` of `total` of the contractor's own bid-form lines. */
export type AccuracyBar = { label: string; found: number; total: number; note?: string; ours: boolean };
export type AccuracyTest = { id: string; title: string; basis: string; bars: AccuracyBar[] };

export const ACCURACY_TESTS: AccuracyTest[] = [
  {
    id: "whittier",
    title: "Whittier Elementary School Modernization",
    basis: "The general contractor's own bid form for Demolition & abatement, Drywall and Doors: 103 lines, checked by hand one by one, with the same rules for both tools (23 Nov 2026).",
    bars: [
      { label: "Structor", found: 79, total: 103, ours: true },
      { label: "The AI scope tool the contractor used on the same job", found: 20, total: 103, note: "33 of 103 when the lines it filed under other trades are counted", ours: false },
    ],
  },
  {
    id: "drywall",
    title: "Drywall, the largest trade on Whittier",
    basis: "69 lines on the contractor's Drywall bid form. The standard lines are the ones its past bid forms repeat, added with one click; with the rest of the lines Structor offered, all 69 were there for the estimator (24 Nov 2026).",
    bars: [
      { label: "Structor with the contractor's standard lines", found: 61, total: 69, ours: true },
    ],
  },
];

/** What the competing tool and Structor wrote for the same three Whittier trades: headline items against line-by-line scope. */
export const WRITTEN_LINES = { trades: ["Demolition", "Drywall", "Doors"], other: [25, 21, 12], structor: [71, 140, 63] };

/** How Structor's scopes get more accurate: the loop every reading goes through. */
export const ACCURACY_LOOP: { step: string; detail: string }[] = [
  { step: "Reads everything", detail: "Every specification section, paragraph by paragraph, and the notes on every drawing sheet. On 2626 Penn Ave, 323 sheets were read in about seven minutes." },
  { step: "Splits it the contractor's way", detail: "Each section goes to the trade the contractor's own bid forms give it, so Drywall reads every section the contractor buys from its drywall subcontractor, sheathing, insulation and framing included." },
  { step: "Checks the AI's work", detail: "Every line quotes its page. Plain rules then check it: each finish and wall tag in the schedules gets a line, tags from other projects are dropped, and repeats merge." },
  { step: "Learns from every job", detail: "An estimator's corrections, five of the contractor's past bid forms and its 76 trade checklists teach the AI memory, and every later reading uses it." },
];

// ---------- Why Structor: where other tools stop ----------

export type Edge = { capability: string; others: string; structor: string };
export const EDGES: Edge[] = [
  { capability: "Reads the whole bid set", others: "Takeoff tools measure quantities and don't read the notes. AI scope tools write headline items.", structor: "Every sheet, every specification section, the RFP and its addenda, read on upload." },
  { capability: "Scope in the contractor's own split", others: "Generic CSI divisions that an estimator rearranges by hand.", structor: "The trade split and wording of the contractor's own bid forms, learned from its past forms." },
  { capability: "Shows its work", others: "Generated text to check against the documents line by line.", structor: "The page and the exact words behind every line, checked on the page." },
  { capability: "Gets better with every job", others: "The same correction, again, on the next project.", structor: "Corrections become company rules, with project-only exceptions, and every reading uses them." },
  { capability: "Drawings, scope and 3D tied together", others: "A drawing viewer, a takeoff tool and a modelling tool, each on its own.", structor: "Drawing Flip, item areas, tag counts and a 3D model of the building, from the same reading." },
  { capability: "One flow to a signed subcontract", others: "A bid platform, leveling spreadsheets and contract documents in separate places.", structor: "Scope, bid form, subcontractor portal, leveling, best and final, award, Exhibit A and subcontract, in one place." },
  { capability: "Built on live bids with a general contractor", others: "General purpose, not tuned to how a contractor buys its work.", structor: "Shaped week by week by a general contractor's estimators on real jobs: Whittier Elementary, Jelleff Recreation Center, 2626 Penn Ave." },
];

// ---------- Everything Structor does today ----------

export const FEATURE_GROUPS: FeatureGroup[] = [
  {
    id: "documents",
    title: "Bid documents in, every page read",
    summary: "A project starts with its documents, and Structor reads all of them.",
    features: [
      { name: "All projects", detail: "Every project with its bid date, planning value, size and status, the next bid deadline first.", screen: "projects" },
      { name: "Project information", detail: "The job's facts in one place: client, stage (GMP, IFC, construction documents), wage scale, certification goals, milestones and the bid team.", screen: "information" },
      { name: "Project files", detail: "A drive for the bid set with folders and drag and drop. Every file keeps its revisions and every sheet its versions, so the current one is always known. Uploads carry on in the background.", screen: "documents" },
      { name: "Sheet numbers and titles read for you", detail: "Each sheet's number and title is read from its title block on upload, as on Whittier's 431 sheets in two volumes. The Upload check shows any the AI missed, large on the page, to name them.", screen: "documents" },
      { name: "Drawing log", detail: "Every sheet's history across uploads: what each new set changed, two versions side by side, and sheets left out of a partial set kept current.", screen: "documents" },
      { name: "RFP requirements", detail: "The RFP and its addenda as one checklist, each line linked to its page: what to submit, contract rules such as the savings clause, subcontractor qualifications, costs to include and the dates.", screen: "rfp-requirements" },
      { name: "Preconstruction to-do", detail: "Each project's home: every preconstruction step and what's left in it, worked out from the project itself, from its files and scopes to bids, budget and awards.", screen: "turnover" },
    ],
  },
  {
    id: "scopes",
    title: "Scopes and bid forms written from the documents",
    summary: "The scope and the bid form are one list, and an estimator approves every line before a subcontractor sees it.",
    features: [
      { name: "Every trade's scope, written line by line", detail: "Structor reads the specifications and the drawings and writes each trade's scope. Every line keeps its page and the words it came from, and nothing reaches a bid form until an estimator accepts it.", screen: "scopes" },
      { name: "The contractor's own trade split", detail: "Packages follow the contractor's bid forms, not generic divisions: a section a trade buys elsewhere is left out, and one several trades share goes to each of them.", screen: "scopes" },
      { name: "General and detailed scope", detail: "Each trade has its general scope checklist and its detailed scope under headings, the way the contractor writes them.", screen: "scopes" },
      { name: "Standard scope and standard lines", detail: "The contractor's 76 trade checklists, and the lines its past bid forms repeat, offered per trade to add with one click.", screen: "scopes" },
      { name: "Checks on the AI's work", detail: "Every finish and wall tag in the schedules and legends gets a line, tags borrowed from another project are dropped, exact repeats merge and near-repeats wait for a person.", screen: "scopes" },
      { name: "Notes that fit several trades", detail: "A drawing note that fits more than one trade waits for a person to choose, and the choice follows that note to the other sheets.", screen: "scopes" },
      { name: "Search by drawing tag", detail: "Search a bid form for a tag on the drawings, such as WDC-1, and Structor shows what the finish schedule says it is and the lines describing that work, even when no line names the tag, and which other trades have matching lines.", screen: "scopes" },
      { name: "Green-building requirements", detail: "Division 01 sustainability requirements, such as recycled content, waste diversion and documentation, written into every trade they apply to.", screen: "scopes" },
      { name: "Scope matrix", detail: "Every trade's lines in one table with the crossovers between trades, so a gap or an overlap shows before bidding.", screen: "scopes" },
      { name: "Quantities beside scope lines", detail: "Each detailed line can carry its quantity, from a takeoff line or typed in, and subcontractors see it on their bid form.", screen: "scopes" },
      { name: "Excel and PDF bid forms", detail: "Bid forms export to Excel, a tab per trade, and to PDF, as one file or one per trade.", screen: "scopes" },
    ],
  },
  {
    id: "drawings",
    title: "Drawings reviewed trade by trade",
    summary: "The same reading that writes the scope marks where each line sits on the drawings.",
    features: [
      { name: "Drawing Flip", detail: "Each sheet coloured by the trades on it and tied to their scope lines: step through one trade's sheets, see each line's highlight, zoom and pan, right-click to add a line, and move work that belongs to another trade, with its lines and notes, from the sheet.", screen: "drawing-flip" },
      { name: "Item areas", detail: "Click a scope line and Structor fills the rooms it covers on the sheet, found from the tags the line names and the sheet's own linework.", screen: "drawing-flip" },
      { name: "Tag search and counts", detail: "Every wall type, door and window code found on every sheet with the symbol around it, counted and offered as takeoff quantities.", screen: "drawing-flip" },
      { name: "Structor Check & RFIs", detail: "One register of document issues and questions from the team and subcontractors, and the RFIs sent to the design team to settle them.", screen: "checks" },
      { name: "Document check", detail: "Structor looks through the drawings and project manual by itself for sheets cited but missing, sheets the index leaves out, repeated sheet numbers and sections the manual lacks, and raises each for review.", screen: "checks" },
      { name: "Revision comparison", detail: "What changed between two issues of the drawings and its effect on each trade's scope, reviewed change by change. Shown on the sample project.", screen: "revisions" },
      { name: "Lists of drawings and specifications", detail: "Registers of the sheets and specification sections with their revisions and dates, for the contract exhibits. Shown on the sample project.", screen: "drawings", also: ["specifications"] },
    ],
  },
  {
    id: "model",
    title: "A 3D model from 2D drawings",
    summary: "No modeller needed: the building is built from the drawings already in the project.",
    features: [
      { name: "Interior finishes", detail: "Rooms, walls, doors, levels and their printed heights, built from the floor plans. Click a wall to open it into its layers from the partition types sheet, and see symbols from the sheet legends in place.", screen: "model" },
      { name: "Exterior model", detail: "The facade read from the exterior elevations and their legends: each material placed on the building with its area in square feet.", screen: "model-exterior" },
      { name: "Site render", detail: "The building placed on Google's photorealistic 3D map at its address, with its real surroundings.", screen: "model-site" },
      { name: "Revit model takeoff", detail: "The architect's Revit model, exported as IFC, read into a takeoff: every element counted and measured by type and level, in feet, and priced in a trade's estimate.", screen: "ifc-model" },
      { name: "MEP and structural models", detail: "MEP coordination and the structural model, traced for the sample project in the same studio.", screen: "model-mep", also: ["model-structural"] },
    ],
  },
  {
    id: "bidding",
    title: "Bidding",
    summary: "From the published bid form to leveled, comparable bids.",
    features: [
      { name: "Subcontractor directory", detail: "Every trade partner with contacts, certifications, project types and the company's own qualification decision.", screen: "bidders" },
      { name: "Bid packages and suggested bidders", detail: "Each package with its owner, due date and every follow-up. Invite bidders ranks the trade's companies by fit, by required certifications, project type, qualification and location, with the reasons shown.", screen: "packages" },
      { name: "Subcontractor portal", detail: "Each invited company opens a private link, with no account: it answers and prices every line of its bid form, asks questions and sends revised proposals, from the first to the best and final.", screen: "portal" },
      { name: "Proposals read against the bid form", detail: "A subcontractor's proposal is read line by line against the published form: what is included, priced or excluded.", screen: "packages" },
      { name: "Bid leveling", detail: "Leveled bids side by side for each trade, with the low bidder, the budget and plugs for missing scope priced from the takeoff.", screen: "leveling" },
      { name: "Replies drafted for the estimator", detail: "In a bid's message thread the AI drafts the answer to the subcontractor's last question from the conversation, the bid form and the project's pages, never committing to a price, scope, time, a substitution or an award, and lists what to check before sending.", screen: "packages" },
      { name: "Email to bidders", detail: "Invitations, reminders to the companies still to bid, the award notice and a thank-you to the others, each written once with the due date and the company's private link. Structor sends them once the workspace has an email service, or opens them in the estimator's own email program, and logs each on the company's outreach.", screen: "packages" },
      { name: "Compliance", detail: "Whether invited and awarded companies meet the RFP's certification goals, such as CBE and First Source, and its wage scale, and how much participation is still needed from trades not yet awarded.", screen: "compliance" },
      { name: "Estimator workload", detail: "Who carries which trades and bids across every project, against the team's own limits.", screen: "workload" },
    ],
  },
  {
    id: "budget",
    title: "Estimate and budget",
    summary: "The estimate, the budget and the savings, built from the same scope.",
    features: [
      { name: "Quantity takeoffs", detail: "Each trade's detailed takeoff: every bid-form line with its quantity, unit price and extended total, and the in-house estimate. Exports the takeoff workbook in the contractor's own format.", screen: "takeoffs" },
      { name: "Finish areas into the takeoff", detail: "A line that names a finish tag, such as LVT-1 or ACP-1, takes the 3D model's total area for that tag as its quantity, Not checked, to check against the finish plan.", screen: "takeoffs" },
      { name: "The owner's budget form, filled in", detail: "Choose the client's own Excel budget form: Structor puts each division, trade and cost of the budget on its line, lists what has no place on it, and gives the form back with its formatting and formulas untouched.", screen: "budget" },
      { name: "Subcontractor ratings", detail: "Rate each subcontractor after a job on your company's own criteria, 1 to 5 with a note; every company gets a weighted scorecard shared by every project, and the directory shows it.", screen: "ratings" },
      { name: "Pay applications", detail: "Each awarded trade keeps its schedule of values and change orders, and each month's AIA G702 and G703 application: work this period, materials stored, retainage and the payment due, certified and downloaded as Excel.", screen: "contracts" },
      { name: "Every awarded job teaches the memory", detail: "Once a subcontract is executed, its approved bid-form lines and the sections they cite go to the AI memory for approval, so the next job starts from what this one settled.", screen: "contracts" },
      { name: "Quantities from the drawings", detail: "The AI reads the sheets a trade's lines are on and gives a quantity where the sheet prints one: a schedule, printed dimensions, tags it counts, a note. It quotes the words and states its arithmetic, Structor works it out, and each quantity waits Not checked until an estimator checks it on the sheet. The detailed takeoff fills itself.", screen: "takeoffs" },
      { name: "Budget summary", detail: "Direct and indirect costs by trade and cost code, forecasts from the in-house estimate or the leveled bids, budget versions and their trends. The owner's budget file can be read in.", screen: "budget" },
      { name: "Value engineering", detail: "A target reduction, ideas priced by subcontractors, and accepted savings applied to the bid and the budget.", screen: "value-engineering" },
      { name: "Allowances", detail: "Amounts held for work not yet defined, with their source, owner and decision.", screen: "allowances" },
      { name: "Assumptions & clarifications", detail: "Each trade's assumptions and clarifications, the subcontractors' included, gathered into one document to send with the estimate.", screen: "assumptions" },
      { name: "Unit cost database", detail: "Unit rates kept from every job with the requirements and place that shaped them, as the benchmark for the next estimate.", screen: "unit-costs" },
    ],
  },
  {
    id: "contracts",
    title: "Award and contracts",
    summary: "From the leveled bids to an executed subcontract, with whose move it is always shown.",
    features: [
      { name: "Scope review & buyout", detail: "Every trade from leveled bids to the executed subcontract: the scope review meeting and its minutes, the best and final offer, the award and whose move it is.", screen: "buyout" },
      { name: "Contracts", detail: "Exhibit A written from the awarded scope, the other exhibits and the subcontract agreement, going back and forth with the subcontractor through its portal. DocuSign signing is built in and switches on with the company's DocuSign account.", screen: "contracts" },
      { name: "Contract comparison", detail: "What changed between a client's previous contract and the new one, clause by clause, explained in plain words with a risk rating.", screen: "contract-compare" },
      { name: "Exhibits", detail: "Every trade's Exhibits A to G in one place.", screen: "exhibits" },
      { name: "Subcontractor aggregate limits", detail: "Each subcontractor's single-project and aggregate limits against the open value of its contracts, with percent complete imported from Textura.", screen: "prequalification" },
    ],
  },
  {
    id: "delivery",
    title: "Schedule and delivery",
    summary: "After award, the same project carries on.",
    features: [
      { name: "Project schedule", detail: "Linked activities with working-day durations, the critical path, the next three weeks and the project's milestones. Drag a bar to move it, and exchange the schedule with Microsoft Project or Primavera P6.", screen: "schedule" },
      { name: "Submittal packages", detail: "What each specification section requires as submittals, who holds each one, and the architect's answer.", screen: "specs" },
      { name: "Architect view", detail: "The design team's own view of the submittals sent to it.", screen: "architect" },
    ],
  },
  {
    id: "everywhere",
    title: "Across Structor",
    features: [
      { name: "Accounts and roles", detail: "Each person signs in with their own email and password and acts under their own name. Division leaders manage the team; project managers run the projects; estimators write scopes, take off and level bids but don't award or delete; viewers see everything and change nothing. The server enforces it on every save.", screen: "settings" },
      { name: "Ask Structor", detail: "Ask about the project in plain words from any page, or press Ctrl K to jump to any screen." },
      { name: "Voice notes", detail: "Speak feedback on any page and Structor writes it down, ready to copy." },
      { name: "Heavy work on Structor's servers", detail: "Drawing and reading sheets runs on Structor's servers, so a set of several hundred sheets doesn't slow the estimator's computer." },
      { name: "AI memory", detail: "The company's playbook: which trade carries which sections, what each leaves to others and how lines are worded, learned from corrections and past bid forms. The page is held back, and every reading still uses it.", screen: "memory" },
    ],
  },
];

// ---------- What ships next ----------

export type RoadmapStage = "testing" | "next" | "planned";
export const STAGE_LABEL: Record<RoadmapStage, string> = { testing: "In testing", next: "Next", planned: "Planned" };
export type RoadmapItem = { name: string; detail: string; stage: RoadmapStage; theme: "Accuracy" | "Estimating" | "Bidding & contracts" | "Drawings & 3D" | "Platform" };

export const ROADMAP: RoadmapItem[] = [
  { stage: "testing", theme: "Accuracy", name: "Reading with tools", detail: "The AI works through the set like an estimator: it lists the sheets and sections, searches, reads what each trade needs and checks every line on its page before finishing. Being measured against the contractor's bid forms before it replaces today's reading." },
  { stage: "next", theme: "Drawings & 3D", name: "Revit and IFC models in 3D", detail: "The architect's IFC model shown in 3D beside the drawings; its takeoff is read already." },
  { stage: "next", theme: "Drawings & 3D", name: "Exterior model, stage 2", detail: "Windows by type with their sizes, railings and screens as pieces, the facade on the Site render, and wall-section layers." },
  { stage: "next", theme: "Estimating", name: "An AI-built budget", detail: "A first budget from the documents and the company's own unit cost history, shaped in a working session with the estimating team." },
  { stage: "next", theme: "Bidding & contracts", name: "Textura connection", detail: "Percent complete pulled from Textura directly, once the contractor's Textura administrator issues access. Today it is imported from Textura's own export." },
  { stage: "planned", theme: "Accuracy", name: "Notes drawn as linework", detail: "Sheets whose notes are drawn as lines rather than text, read by text recognition, so no note is skipped." },
  { stage: "planned", theme: "Drawings & 3D", name: "Devices from ceiling and power plans", detail: "Lights, outlets and devices from the reflected ceiling and power plans placed on the 3D model with their trades." },
  { stage: "planned", theme: "Estimating", name: "RSMeans cost data", detail: "Published unit costs beside the company's own history." },
  { stage: "planned", theme: "Drawings & 3D", name: "Code checks", detail: "Drawings checked against the requirements of local agencies such as DOB, DOT and DOE." },
  { stage: "planned", theme: "Drawings & 3D", name: "Site logistics animation", detail: "Cranes, laydown areas and deliveries animated on the 3D site." },
  { stage: "planned", theme: "Platform", name: "Outlook, BuildingConnected and Drive", detail: "Connections to Microsoft Outlook, BuildingConnected and Google Drive or OneDrive, beside today's Gmail proposal inbox." },
  { stage: "planned", theme: "Platform", name: "Readings that run with the tab closed", detail: "The whole reading on Structor's servers from start to finish, so the browser can close while it works." },
];

/** The roadmap in its stages, in order. */
export const roadmapByStage = (): { stage: RoadmapStage; items: RoadmapItem[] }[] =>
  (["testing", "next", "planned"] as const).map(stage => ({ stage, items: ROADMAP.filter(item => item.stage === stage) }));

/** How many features are in this demo, held back, or live, for the page's counts. */
export function statusCounts(clean = CLEAN_DEMO): Record<FeatureStatus, number> {
  const counts: Record<FeatureStatus, number> = { demo: 0, held: 0, live: 0 };
  for (const group of FEATURE_GROUPS) for (const feature of group.features) counts[featureStatus(feature, clean)]++;
  return counts;
}
