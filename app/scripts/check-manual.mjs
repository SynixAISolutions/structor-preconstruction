import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function load(path, require = (id) => { throw new Error(`Unexpected manual dependency: ${id}`); }) {
  const { outputText, diagnostics = [] } = ts.transpileModule(read(path), {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.equal(diagnostics.length, 0, `${path}: ${diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, "\n")).join("\n")}`);
  const module = { exports: {} };
  new Function("module", "exports", "require", outputText)(module, module.exports, require);
  return module.exports;
}

const pages = load("lib/manual-pages.ts");
const screensModule = load("lib/screens.ts");
const { manualGuides, manualGroups, glossary, searchManual, manualMarkdown } = load("lib/user-manual.ts", (id) => {
  assert(["./manual-pages", "./screens"].includes(id), `The manual imports only its page guides and the navigation, extensionless (got ${id})`);
  return id === "./screens" ? screensModule : pages;
});
const screenType = read("lib/screens.ts").match(/export type Screen\s*=\s*([^;]+);/);
assert(screenType, "Screen type was not found");
const screens = [...screenType[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);
const { ALL_SCREENS, RETIRED_SCREENS, resolveScreen } = load("lib/screens.ts");
const retired = Object.keys(RETIRED_SCREENS);
const iconMap = read("app/page.tsx").match(/const ICONS: Record<string, typeof Box> = \{([^}]+)\}/);
assert(iconMap, "The page.tsx ICONS map was not found");
const iconNames = new Set(iconMap[1].split(",").map(name => name.trim()).filter(Boolean));
assert.equal(ALL_SCREENS.length, screens.length, "Every Screen id must appear once in the navigation groups");
for (const id of retired) {
  assert(!screens.includes(id) && !ALL_SCREENS.some(s => s.id === id), `${id}: a retired id is gone from the type and navigation`);
  assert(ALL_SCREENS.some(s => s.id === RETIRED_SCREENS[id]), `${id}: must redirect to a current screen`);
  assert.equal(resolveScreen(id), RETIRED_SCREENS[id]);
}
assert.equal(resolveScreen("packages"), "packages");
assert.equal(resolveScreen("nope"), null);
for (const screen of ALL_SCREENS) {
  assert(screens.includes(screen.id), `${screen.id}: navigation lists a screen that is not in the Screen type`);
  assert(iconNames.has(screen.icon), `${screen.id}: icon ${screen.icon} is missing from the page.tsx ICONS map`);
}
const ids = manualGuides.map(guide => guide.id);
const guideIds = new Set(ids);
const unique = (values, message) => assert.equal(new Set(values).size, values.length, message);
const nonempty = (value, message) => assert(typeof value === "string" && value.trim(), message);

assert.equal(screens.length, 41, "Expected coverage of all 41 current app screens (Revit model (IFC), 11 Dec 2026; Features & roadmap, 9 Dec; Site render, 4 Dec; AI memory, 23 Nov; Exhibits, 20 Nov; (RFP requirements, Contract comparison and Unit cost database joined, 4 Nov; Compliance, Assumptions & clarifications and Estimator workload, 17 Nov)");
unique(screens, "Screen ids must be unique");
unique(ids, "Manual article ids must be unique");
unique(manualGroups, "Manual group names must be unique");
assert(!guideIds.has("glossary"), "The virtual glossary id must not collide with an article");
for (const screen of screens) assert.equal(ids.filter(id => id === screen).length, 1, `${screen}: expected exactly one guide`);
for (const id of retired) assert(!ids.includes(id), `${id}: a retired screen has no guide`);
for (const guide of manualGuides) {
  for (const field of ["id", "title", "purpose", "example", "reality"]) nonempty(guide[field], `${guide.id}: empty ${field}`);
  assert(manualGroups.includes(guide.group), `${guide.id}: unknown group ${guide.group}`);
  assert(Array.isArray(guide.steps) && guide.steps.length, `${guide.id}: missing steps`);
  guide.steps.forEach(step => nonempty(step, `${guide.id}: empty step`));
  assert(Array.isArray(guide.terms) && guide.terms.length, `${guide.id}: missing terms`);
  guide.terms.forEach(term => {
    nonempty(term.name, `${guide.id}: empty term name`);
    nonempty(term.meaning, `${guide.id}: empty term meaning`);
  });
  assert(Array.isArray(guide.related), `${guide.id}: missing related links`);
  for (const related of guide.related) assert(related === "glossary" || guideIds.has(related), `${guide.id}: broken related link ${related}`);
}
for (const group of manualGroups) assert(manualGuides.some(guide => guide.group === group), `${group}: empty manual group`);

// Navigation contract — Marcel's 20 September structure.
const { SCREEN_GROUPS, DEFAULT_SCREEN, screenGroup, searchScreens } = load("lib/screens.ts");
assert(screens.includes(DEFAULT_SCREEN), `DEFAULT_SCREEN ${DEFAULT_SCREEN} is not a screen`);
unique(SCREEN_GROUPS.map(group => group.label), "Navigation group labels must be unique");
assert.deepEqual(SCREEN_GROUPS.filter(group => group.scope === "project").map(group => group.label), ["PRECONSTRUCTION", "CONTRACTS & PROCUREMENT", "OPERATIONS"], "Project groups: Preconstruction, Contracts & procurement (Marcel's issues log, item 18), then Operations");
assert.deepEqual(SCREEN_GROUPS.find(group => group.label === "CONTRACTS & PROCUREMENT").items.map(item => [item.id, item.label]), [["buyout", "Scope review & buyout"], ["contracts", "Contracts"], ["contract-compare", "Contract comparison"], ["exhibits", "Exhibits"], ["drawings", "List of drawings"], ["specifications", "List of specifications"]], "Marcel, 18 Nov: scope review and buyout, Contracts, Exhibits, List of drawings and List of specifications under Contracts & procurement; 4 Dec: Contract comparison under Contracts");
// Marcel, 4 Dec (item 2): Contract comparison moved out of Preconstruction to a tab of Contracts. Its id still opens it.
{
  const { menuScreen, inMenu } = load("lib/screens.ts");
  const compare = ALL_SCREENS.find(screen => screen.id === "contract-compare");
  assert(!SCREEN_GROUPS.find(group => group.label === "PRECONSTRUCTION").items.some(item => item.id === "contract-compare"), "Contract comparison left Preconstruction");
  assert.deepEqual([compare.parent, inMenu(compare), menuScreen("contract-compare"), menuScreen("contracts"), screenGroup("contract-compare").label], ["contracts", false, "contracts", "contracts", "CONTRACTS & PROCUREMENT"]);
  assert.equal(resolveScreen("contract-compare"), "contract-compare", "Saved links still open it");
  for (const words of ["contract comparison", "previous contract", "same client"]) assert(searchScreens(words, false, false).some(screen => screen.id === "contract-compare"), `Quick find still reaches it by "${words}"`);
  assert(ALL_SCREENS.filter(screen => screen.parent).every(screen => ALL_SCREENS.some(p => p.id === screen.parent && !p.parent) && screenGroup(screen.id) === screenGroup(screen.parent)), "A tab sits in its parent's group, one level deep");
}
assert(searchScreens("contracts & exhibits", false, false).some(screen => screen.id === "contracts"), "Quick find still reaches Contracts by its former name");
for (const group of SCREEN_GROUPS) {
  assert(["global", "project"].includes(group.scope), `${group.label}: unknown scope ${group.scope}`);
  const runs = group.items.map(item => item.section ?? "").filter((section, i, all) => section && section !== all[i - 1]);
  unique(runs, `${group.label}: items in one section must be adjacent`);
}
// Marcel's 7 October order: to-do first, 3D model studio last, budget and contract sections, the portal outside the sidebar.
const { SUBCONTRACTOR_VIEW, PORTAL_PREVIEW_SCREEN } = load("lib/screens.ts");
const precon = SCREEN_GROUPS.find(group => group.label === "PRECONSTRUCTION").items;
assert.equal(precon[0].id, "turnover", "Preconstruction to-do opens the Preconstruction group");
assert.deepEqual(precon.slice(-6).map(item => item.id), ["model", "model-mep", "model-structural", "model-exterior", "model-site", "ifc-model"], "The 3D model studio closes the Preconstruction group, the Revit model last");
const sectionIds = section => precon.filter(item => item.section === section).map(item => item.id);
assert.deepEqual(sectionIds("Subcontractor outreach"), ["packages", "leveling", "compliance"], "Marcel, 24 Oct: outreach is one flow; 18 Nov: buyout, contracts and the lists moved to Contracts & procurement");
const checksAt = precon.findIndex(item => item.id === "checks");
assert(checksAt > precon.findIndex(item => item.id === "revisions") && checksAt < precon.findIndex(item => item.id === "packages") && !precon[checksAt].section, "Marcel, 8 Nov: Structor Check & RFIs sits in Preconstruction proper, above Subcontractor outreach");
assert.deepEqual(sectionIds("Preconstruction budget"), ["takeoffs", "budget", "allowances", "value-engineering", "assumptions"]);
assert.deepEqual(sectionIds("Compliance and contracts"), [], "That section is gone");
assert(!SCREEN_GROUPS.some(group => group.items.some(item => item.id === "portal")), "The Subcontractor portal is not in the contractor's sidebar");
assert.equal(SUBCONTRACTOR_VIEW.scope, "subcontractor");
assert.equal(PORTAL_PREVIEW_SCREEN.id, "portal");
assert.equal(screenGroup("portal")?.label, "SUBCONTRACTOR VIEW", "The portal keeps a group for breadcrumbs and the manual");
assert.equal(ALL_SCREENS.find(screen => screen.id === "prequalification").label, "Subcontractor aggregate limits", "Renamed from prequalification (Marcel, 24 Oct)");
for (const [former, id] of [["prequalification", "prequalification"], ["Subcontractor prequalification", "prequalification"], ["preview as subcontractor", "portal"], ["spec matrix", "specs"], ["drawing register", "drawings"], ["bidder directory", "bidders"], ["project turnover", "turnover"], ["project setup", "turnover"], ["conversations", "packages"], ["documents", "documents"]]) {
  assert(searchScreens(former, false, false).some(screen => screen.id === id), `Quick find must still reach ${id} by its former name "${former}"`);
}
// Danial, 25 Nov ("clean up the misleading pages"): Ratings was off the menu until it was built (11 Dec 2026); the traced MEP, structural and
// exterior models are Project 1's only (on another project they showed the same generated model as Interior finishes).
{
  const { screenOffered, shownScreen } = load("lib/screens.ts");
  const offered = (sample, clean = false) => SCREEN_GROUPS.flatMap(group => group.items).filter(item => screenOffered(item, sample, clean)).map(item => item.id);
  for (const sample of [true, false]) {
    assert(offered(sample).includes("ratings"), "Ratings is in the menu, now it is built");
    assert(searchScreens("ratings", sample, false).some(s => s.id === "ratings"), "Quick find offers Ratings");
    assert.equal(shownScreen("ratings", sample, false), "ratings", "A link to Ratings opens it");
  }
  assert.deepEqual(offered(true).filter(id => id.startsWith("model")), ["model", "model-mep", "model-structural", "model-exterior", "model-site"], "Project 1 keeps all five 3D pages");
  // Marcel, 4 Dec 2026: every project's Exterior model is its drawings' building with the facade, and Site render its map.
  assert.deepEqual(offered(false).filter(id => id.startsWith("model")), ["model", "model-exterior", "model-site"], "Another project's 3D pages are its generated model, its exterior and its site");
  assert.equal(shownScreen("model-exterior", false, false), "model-exterior");
  assert.equal(shownScreen("model-mep", false, false), "model");
  assert.equal(shownScreen("model-mep", true, false), "model-mep");
  assert(searchScreens("clash", true, false).some(s => s.id === "model-mep") && !searchScreens("clash", false, false).length, "Quick find follows the project");
  assert.equal(shownScreen("budget", false, false), "budget", "Every other screen is shown as it is");
  // MCN's beta test (Marcel, 6 Dec): only the pages they test, and links to the rest open Project information.
  assert.deepEqual(offered(false, true), ["projects", "features", "information", "documents", "rfp-requirements", "scopes", "drawing-flip", "checks", "model", "model-exterior", "model-site", "schedule"], "The clean site offers the MCN test's pages only, the project schedule (Marcel, 7 Dec) and Features & roadmap (Danial, 9 Dec)");
  assert.deepEqual(offered(true, true).filter(id => id.startsWith("model")), ["model", "model-mep", "model-structural", "model-exterior", "model-site"], "Project 1 keeps its five 3D pages");
  for (const [id, shown] of [["turnover", "information"], ["budget", "information"], ["contracts", "information"], ["portal", "information"], ["architect", "information"], ["bidders", "projects"], ["ratings", "projects"], ["memory", "projects"], ["model-mep", "model"], ["scopes", "scopes"], ["settings", "settings"]])
    assert.equal(shownScreen(id, false, true), shown, `On the clean site ${id} opens ${shown}`);
  assert(!searchScreens("budget", false, true).length && searchScreens("rfp", false, true).some(s => s.id === "rfp-requirements"), "Quick find offers only the clean site's pages");
  // Off the menu on another project: Project 1's traced MEP and structural models (Ratings joined the menu 11 Dec 2026).
  assert.equal(offered(false).length, SCREEN_GROUPS.flatMap(group => group.items).length - 2);
}
// The manual follows the navigation: same group, and each title starts with the nav label.
for (const screen of ALL_SCREENS) {
  const guide = manualGuides.find(g => g.id === screen.id);
  assert(guide.title.startsWith(screen.label), `${screen.id}: manual title "${guide.title}" must start with nav label "${screen.label}"`);
  assert.equal(guide.group.toUpperCase(), screenGroup(screen.id)?.label ?? "WORKSPACE", `${screen.id}: manual group must match its navigation group`);
}
// The manual's contents follow the menu: within each group, screen guides in navigation order.
for (const group of manualGroups) {
  const ids = manualGuides.filter(g => g.group === group).map(g => g.id).filter(id => ALL_SCREENS.some(screen => screen.id === id));
  const menu = ALL_SCREENS.map(screen => screen.id).filter(id => ids.includes(id));
  assert.deepEqual(ids, menu, `${group}: guides must follow the menu order`);
}
assert(glossary.length, "The glossary must contain terms");
// Glossary names are the entries' identities; the data does not define a separate id.
unique(glossary.map(term => term.name.trim().toLowerCase()), "Glossary term identities must be unique");
glossary.forEach(term => {
  nonempty(term.name, "Empty glossary term name");
  nonempty(term.meaning, `${term.name}: empty glossary definition`);
});

const resultIds = query => searchManual(query).map(guide => guide.id);
assert.deepEqual(resultIds(""), ids, "Empty search must show every guide");
assert.deepEqual(resultIds(" \n\t "), ids, "Whitespace search must show every guide");
const drawingResults = resultIds("drawing");
assert(drawingResults.length && drawingResults.length < ids.length, "Drawing search must narrow results");
assert.deepEqual(resultIds("DRAWING"), drawingResults, "Search must ignore case");
assert.deepEqual(resultIds("  drawing  "), drawingResults, "Search must ignore surrounding whitespace");
const combined = resultIds("floor plan");
assert(combined.includes("model"), "Multiword search must find relevant model guidance");
assert.deepEqual(combined, resultIds("floor").filter(id => resultIds("plan").includes(id)), "Multiword search must require every word");
assert.deepEqual(resultIds(" \tFLOOR\n  PLAN "), combined, "Search must normalize inter-word whitespace and case");
assert.deepEqual(resultIds("manual-no-result-79b304e1"), [], "Unmatched search must return no guides");

const markdown = manualMarkdown();
assert(markdown.startsWith("# Structor"), "Markdown must have the manual title");
const headings = markdown.split("\n").filter(line => line.startsWith("## "));
for (const guide of manualGuides) {
  assert.equal(headings.filter(line => line === `## ${guide.title}`).length, 1, `${guide.id}: missing or duplicate Markdown article`);
  for (const text of [guide.purpose, ...guide.steps, ...guide.terms.flatMap(term => [term.name, term.meaning]), guide.example, guide.reality]) {
    assert(markdown.includes(text), `${guide.id}: Markdown omits article content`);
  }
}
assert.equal(headings.filter(line => line === "## Glossary").length, 1, "Markdown must contain one glossary");
for (const term of glossary) assert(markdown.includes(`- **${term.name}:** ${term.meaning}`), `${term.name}: Markdown glossary entry missing`);
console.log(`Manual checked: ${screens.length} screens, ${manualGuides.length} guides, ${glossary.length} glossary terms; links, search, and full Markdown passed.`);
