// Navigation contract: which screens exist, what they are called, and how they group.
// Owned by the functionality side. Icons are referenced by lucide export name so that
// changing an icon stays a UI edit in app/page.tsx and never touches this file.
//
// Structure is Marcel's 20 September review as reordered on 7 October: global workspace tools,
// then the project groups — Preconstruction, Contracts & procurement (his issues log, item 18, 18 Nov) and Operations. Inside Preconstruction the to-do
// list comes first and the 3D model studio last; Subcontractor outreach and Preconstruction budget are
// sections (24 Oct: Compliance and contracts folded into outreach, "one flow"). The Subcontractor portal is what an invited company
// sees, so it sits in its own SUBCONTRACTOR VIEW group outside the contractor's sidebar.

export type Screen =
  | "projects" | "information" | "documents" | "scopes" | "takeoffs"
  | "packages" | "bidders" | "portal" | "leveling" | "budget" | "allowances" | "unit-costs"
  | "contracts" | "contract-compare" | "schedule" | "drawings" | "revisions" | "checks" | "specs"
  | "turnover" | "settings" | "model" | "specifications" | "value-engineering"
  | "architect" | "ratings" | "prequalification" | "drawing-flip" | "buyout" | "model-mep" | "model-structural" | "model-exterior" | "model-site" | "ifc-model"
  | "rfp-requirements" | "compliance" | "assumptions" | "workload" | "exhibits" | "memory" | "features";

export type ViewProps = { navigate: (screen: Screen) => void; notify: (message: string) => void; projectName: string };

/**
 * "global" screens belong to the organization; "project" screens show the selected project;
 * "subcontractor" screens are the invited company's view of the selected project.
 */
export type ScreenScope = "global" | "project" | "subcontractor" | "architect";

/**
 * `section` is a sub-heading inside a group; items sharing one are adjacent.
 * `keywords` are extra quick-find terms, including every screen's former names.
 */
/**
 * `availability`: where a screen is offered (Danial, 25 Nov: "clean up the misleading pages"). "hidden": not built yet, so
 * it is off the menu and quick find; "sample": only on the sample project (Project 1), whose MEP and structural models were
 * traced for it. On any other project those pages showed the same generated model as Interior finishes. (The Exterior model
 * was one of them until it showed every project's facade from its elevations, 4 Dec 2026.)
 * A link to a screen that isn't offered opens `fallback`.
 */
/**
 * `parent`: a screen shown inside another screen's page, as one of its tabs (Marcel, 4 Dec: Contract comparison "under
 * Contracts & procurement → Contracts"). It is not a menu entry of its own (the menu marks the parent while it is open);
 * links and quick find still open it by its own id.
 */
export type ScreenDef = { id: Screen; label: string; icon: string; count?: string; section?: string; keywords?: string[]; availability?: "hidden" | "sample"; fallback?: Screen; parent?: Screen };
export type ScreenGroup = { label: string; scope: ScreenScope; items: ScreenDef[] };

/** The screen the app opens on. Marcel: start from All projects. */
export const DEFAULT_SCREEN: Screen = "projects";

const OUTREACH = "Subcontractor outreach";
const BUDGET = "Preconstruction budget";
const MODEL = "3D model studio";

export const SCREEN_GROUPS: ScreenGroup[] = [
  { label: "WORKSPACE", scope: "global", items: [
    { id: "projects", label: "All projects", icon: "FolderOpen" },
    // Danial, 9 Dec 2026, for Marcel's investor presentation: everything Structor does, how its scopes compare, what the
    // presentation leaves out and what ships next (lib/product-features). Also the top bar's highlighted link.
    { id: "features", label: "Features & roadmap", icon: "Rocket", keywords: ["roadmap", "what's next", "coming soon", "future", "features", "product overview", "what structor does", "why structor", "competitors", "accuracy", "investors"] },
    { id: "bidders", label: "Subcontractor directory", icon: "Users", keywords: ["bidder directory", "companies", "trade partners"] },
    // Built 11 Dec 2026 with the criteria the company edits itself (lib/ratings), since they were never agreed.
    { id: "ratings", label: "Subcontractor ratings", icon: "Star", keywords: ["rate subcontractors", "reviews", "scorecard", "performance", "rating criteria"] },
    { id: "prequalification", label: "Subcontractor aggregate limits", icon: "ClipboardCheck", keywords: ["aggregate limit", "single project limit", "open contract value", "Textura", "bonding capacity", "Subcontractor prequalification", "prequal"] },
    // Marcel's features list, item 33: "track capacity of all estimators to make sure they are not over or under worked".
    { id: "workload", label: "Estimator workload", icon: "Users", keywords: ["resource tracking", "capacity", "estimators", "workload", "who is free", "over worked"] },
    // Marcel's process doc: rates kept from each job as a benchmark for the next.
    { id: "unit-costs", label: "Unit cost database", icon: "Gauge", keywords: ["unit prices", "benchmark", "cost database", "cost per square foot", "historical rates", "price book"] },
    // Danial, 23 Nov: "an AI agent that keeps context always so for next scan or extract it knows exactly what to extract".
    { id: "memory", label: "AI memory", icon: "BrainCircuit", keywords: ["company memory", "playbook", "rules", "learned", "corrections", "wording examples", "project decisions", "what the ai knows", "training"] },
  ]},
  { label: "PRECONSTRUCTION", scope: "project", items: [
    { id: "turnover", label: "Preconstruction to-do", icon: "ClipboardCheck", keywords: ["project turnover", "percent complete", "checklist", "overview", "dashboard", "project health", "progress", "project setup", "getting started", "onboarding", "missing documents", "upload"] },
    { id: "information", label: "Project information", icon: "Building2" },
    { id: "documents", label: "Project files", icon: "FileStack", keywords: ["documents", "document library", "rfp"] },
    // Marcel's process doc: the RFP divided into one list of what the job requires.
    { id: "rfp-requirements", label: "RFP requirements", icon: "ClipboardList", keywords: ["requirements", "savings clause", "subcontractor qualifications", "submission requirements", "rfp response", "addenda"] },
    { id: "scopes", label: "Scopes & bid forms", icon: "ListChecks" },
    { id: "drawing-flip", label: "Drawing Flip", icon: "Layers3", keywords: ["drawing review", "trade overlay", "trade colors", "scope on drawings"] },
    // Marcel, 15 Oct: "move that up to pre-construction" — beside Drawing Flip, above Subcontractor outreach.
    { id: "revisions", label: "Revision comparison", icon: "GitCompareArrows", keywords: ["compare drawings", "overlay", "changes between revisions"] },
    // Marcel's feedback log, 8 Nov: "Move to Preconstruction under there". It sat after List of specifications, where it
    // read as part of Subcontractor outreach; now it's with the other drawing reviews, above outreach.
    { id: "checks", label: "Structor Check & RFIs", icon: "ShieldCheck", keywords: ["rfi", "rfi log", "issues", "issue review", "questions", "design team"] },
    { id: "packages", label: "Bid packages", icon: "Box", section: OUTREACH, keywords: ["invited bidders", "invitations", "messages", "conversations"] },
    { id: "leveling", label: "Bid leveling", icon: "Gauge", section: OUTREACH },
    // Marcel's feedback log, 7 Nov: "a section at the end of Subcontractor outreach called compliance".
    { id: "compliance", label: "Compliance", icon: "BadgeCheck", section: OUTREACH, keywords: ["CBE", "MBE", "WBE", "SBE", "First Source", "participation", "certification", "wage scale", "Davis-Bacon", "prevailing wage"] },
    { id: "takeoffs", label: "Quantity takeoffs", icon: "Ruler", section: BUDGET, keywords: ["estimate", "in-house estimate", "mcn estimate"] },
    { id: "budget", label: "Budget summary", icon: "Wallet", section: BUDGET },
    { id: "allowances", label: "Allowances", icon: "ClipboardList", section: BUDGET },
    { id: "value-engineering", label: "Value engineering", icon: "Wallet", section: BUDGET, keywords: ["VE", "savings", "target reduction", "cost reduction"] },
    // Marcel's features list, item 35: "Assumptions and Clarifications or Basis of Estimate under preconstruction budget".
    { id: "assumptions", label: "Assumptions & clarifications", icon: "ListChecks", section: BUDGET, keywords: ["basis of estimate", "qualifications", "clarifications", "assumptions", "exclusions", "proposal clarifications"] },
    { id: "model", label: "Interior finishes", icon: "Box", section: MODEL, keywords: ["3d model studio", "3d model", "interiors", "finishes", "doors", "walkthrough"] },
    { id: "model-mep", label: "MEP coordination", icon: "Box", section: MODEL, keywords: ["3d mep", "mechanical", "electrical", "plumbing", "fire protection", "bim", "clash"], availability: "sample", fallback: "model" },
    { id: "model-structural", label: "Structural model", icon: "Box", section: MODEL, keywords: ["3d structure", "concrete", "steel", "framing", "columns"], availability: "sample", fallback: "model" },
    // Marcel, 4 Dec 2026 (item 4): the Exterior model is every project's building from its drawings with its facade materials,
    // and Site render places that building on the map.
    { id: "model-exterior", label: "Exterior model", icon: "Box", section: MODEL, keywords: ["3d exterior", "facade", "envelope", "elevations", "cladding", "precast", "brick", "storefront"] },
    { id: "model-site", label: "Site render", icon: "Box", section: MODEL, keywords: ["google maps", "3d map", "site", "surroundings", "place the building", "location"] },
    // Marcel, 4 Dec 2026: the Revit model comes as an IFC export; its elements are a model takeoff (lib/ifc), 11 Dec.
    { id: "ifc-model", label: "Revit model (IFC)", icon: "Box", section: MODEL, keywords: ["revit", "ifc", "bim", "model takeoff", "model quantities", "rvt", "export base quantities"] },
  ]},
  // Marcel's issues log, item 18 (18 Nov): "Create a main header titled contracts and procurement, let scope review and buy
  // out be under there, contracts & exhibits be titled contracts, and have one for exhibits, and have list of drawings and
  // list of specifications under there."
  { label: "CONTRACTS & PROCUREMENT", scope: "project", items: [
    // Marcel, 22 Oct: after leveling, scope reviews, best and final, award and contract, tracked per trade.
    { id: "buyout", label: "Scope review & buyout", icon: "UserCheck", keywords: ["buyout log", "buyout tracker", "scope review", "best and final", "bafo", "meeting minutes", "ball in court", "award"] },
    // Marcel, 4 Dec (item 2): per trade, Exhibit A, All other exhibits and Subcontract agreement, where the trade is awarded
    // and the agreement goes back and forth with the sub through their portal.
    { id: "contracts", label: "Contracts", icon: "FileCheck2", keywords: ["contracts & exhibits", "subcontract", "subcontract agreement", "award subcontract", "exhibit a", "award", "ball in court", "execute subcontract", "docusign", "signature"] },
    // Marcel's process doc: what changed since the previous contract with the same client. Moved out of Preconstruction to a
    // tab of Contracts (4 Dec, item 2); its id stays, so saved links and quick find still open it.
    { id: "contract-compare", label: "Contract comparison", icon: "GitCompareArrows", parent: "contracts", keywords: ["previous contract", "owner contract", "prime contract", "contract changes", "redline", "same client"] },
    { id: "exhibits", label: "Exhibits", icon: "FileStack", keywords: ["exhibit a", "exhibit b", "list of documents", "insurance requirements", "safety plan", "billing package", "quality control plan", "contract exhibits"] },
    { id: "drawings", label: "List of drawings", icon: "FileText", keywords: ["drawing register", "sheets"] },
    { id: "specifications", label: "List of specifications", icon: "FileText", keywords: ["spec register", "project manual", "specification sections"] },
  ]},
  { label: "OPERATIONS", scope: "project", items: [
    { id: "schedule", label: "Project schedule", icon: "CalendarDays" },
    { id: "specs", label: "Submittal packages", icon: "Layers3", keywords: ["spec matrix", "submittal log", "submittal requirements", "ball in court", "architect review", "shop drawings", "product data"] },
  ]},
];

/**
 * What an invited subcontractor sees for the selected project. Not part of SCREEN_GROUPS, so it
 * is not in the contractor's sidebar (Marcel, 7 Oct: "it wouldn't be shown for the general
 * contractor"); the contractor opens it as a preview.
 */
export const SUBCONTRACTOR_VIEW: ScreenGroup = { label: "SUBCONTRACTOR VIEW", scope: "subcontractor", items: [
  { id: "portal", label: "Subcontractor portal", icon: "HardHat", keywords: ["proposals", "bidder view", "preview as subcontractor"] },
]};

export const ARCHITECT_VIEW: ScreenGroup = { label: "ARCHITECT VIEW", scope: "architect", items: [{ id: "architect", label: "Architect submittals", icon: "BookOpenText", keywords: ["preview as architect", "design team review"] }] };

/** The contractor's way into the subcontractor view. */
export const PORTAL_PREVIEW_SCREEN: ScreenDef = SUBCONTRACTOR_VIEW.items[0];

export const SETTINGS_SCREEN: ScreenDef = { id: "settings", label: "Settings", icon: "Settings2" };

export const ALL_SCREENS: ScreenDef[] = [...SCREEN_GROUPS.flatMap(group => group.items), ...SUBCONTRACTOR_VIEW.items, ...ARCHITECT_VIEW.items, SETTINGS_SCREEN];

/**
 * Screens that no longer exist, and where their old links now go. Messages: messaging lives in each Bid package (Marcel,
 * 20 Sep: remove Conversations, keep it inside Subcontractor Outreach). Overview: one page with the to-do (Marcel, 22 Oct).
 * Project setup: part of the Preconstruction to-do, as its first step (Marcel, 24 Oct: "these 2 would be one").
 */
export const RETIRED_SCREENS: Record<string, Screen> = { messages: "packages", overview: "turnover", setup: "turnover" };

/** A hash or link value → the screen to show: current screens as they are, retired ones redirected, anything else null. */
export const resolveScreen = (value: string): Screen | null =>
  isScreen(value) ? value : RETIRED_SCREENS[value] ?? null;

export const isScreen = (value: string): value is Screen => ALL_SCREENS.some(screen => screen.id === value);

export const screenLabel = (id: Screen): string => ALL_SCREENS.find(screen => screen.id === id)?.label ?? "";

/** The group a screen sits in, SUBCONTRACTOR VIEW included; undefined for Settings, which is global and ungrouped. */
export const screenGroup = (id: Screen): ScreenGroup | undefined => [...SCREEN_GROUPS, SUBCONTRACTOR_VIEW, ARCHITECT_VIEW].find(group => group.items.some(screen => screen.id === id));

/** The menu entry that stands for a screen: its parent when it is shown inside another page, else itself. */
export const menuScreen = (id: Screen): Screen => ALL_SCREENS.find(screen => screen.id === id)?.parent ?? id;
/** Whether a screen has a menu entry of its own (one shown inside another page does not). */
export const inMenu = (screen: ScreenDef): boolean => !screen.parent;

/**
 * MCN's beta test (Marcel, 6 Dec 2026, "it's like cleaning it basically for testing"): while this is on, the site offers
 * only the pages MCN tests — creating a project (All projects, Project information, Project files), RFP requirements,
 * Scopes & bid forms, Drawing Flip, Structor Check & RFIs, the 3D model studio and the project schedule — and no AI cost or model names
 * (lib/clean-demo). Every other page is off the menu and quick find, and a link to one opens Project information.
 * Turn it off after the test to bring the full site back. Off on branch snapshot/live-2026-12-07, the full-site copy: every
 * page, with the work held back from the clean site (Danial, 10 Dec: build the held-back features there).
 */
export const CLEAN_DEMO = false;
// Marcel, 7 Dec: "the schedule option we need ... keep Operations and just schedule": Project schedule is offered too.
const CLEAN_DEMO_SCREENS: ReadonlySet<Screen> = new Set<Screen>([
  "projects", "features", "information", "documents", "rfp-requirements", "scopes", "drawing-flip", "checks",
  "model", "model-mep", "model-structural", "model-exterior", "model-site", "schedule", "settings",
]);

/** Whether a screen is offered (`sample`: the open project is the sample project; `clean`: the MCN test's pages only). */
export const screenOffered = (screen: ScreenDef, sample: boolean, clean = CLEAN_DEMO): boolean =>
  (!clean || CLEAN_DEMO_SCREENS.has(screen.id)) && (!screen.availability || (screen.availability === "sample" && sample));

/** The screen to show for `id`: itself where it is offered, otherwise where its links go. */
export const shownScreen = (id: Screen, sample: boolean, clean = CLEAN_DEMO): Screen => {
  const def = ALL_SCREENS.find(screen => screen.id === id);
  if (!def || screenOffered(def, sample, clean)) return id;
  const fallback = ALL_SCREENS.find(screen => screen.id === def.fallback);
  if (fallback && screenOffered(fallback, sample, clean)) return fallback.id;
  // A page left out of the MCN test: a workspace tool opens All projects, a project page the project's information.
  return clean ? (screenGroup(id)?.scope === "global" ? "projects" : "information") : def.fallback ?? DEFAULT_SCREEN;
};

/** Whether a link to `id` opens that page (and not where a page left off this site goes). */
export const offeredScreen = (id: Screen, sample = false): boolean => shownScreen(id, sample) === id;

/** Screens matching a free-text query, for the quick-find palette: only those offered (`sample`, `clean` as in screenOffered). */
export const searchScreens = (query: string, sample = false, clean = CLEAN_DEMO): ScreenDef[] => {
  const q = query.trim().toLowerCase();
  const offered = ALL_SCREENS.filter(screen => screenOffered(screen, sample, clean));
  return q ? offered.filter(screen => [screen.label, screen.section ?? "", ...(screen.keywords ?? [])].some(term => term.toLowerCase().includes(q))) : offered;
};
