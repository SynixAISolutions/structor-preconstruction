// Features & roadmap (lib/product-features, app/ui/features-roadmap; Danial, 9 Dec 2026, for Marcel's investor
// presentation): every page of the app is described, held-back labels follow the site's own page switches, the measured
// results add up, and nothing on the page, nor the site's AI notes, says what the AI costs to run or which model it is.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register("./ts-resolver.mjs", import.meta.url);
const F = await import("../lib/product-features.ts");
const S = await import("../lib/screens.ts");
const { AI_DETAILS, costNote, aiName } = await import("../lib/clean-demo.ts");

// Every page is described: as a feature's page, or one it also covers. Settings and this page aren't features. Ratings
// left the roadmap once it was built (11 Dec 2026).
const features = F.FEATURE_GROUPS.flatMap(group => group.features);
const described = new Set(features.flatMap(f => [f.screen, ...(f.also ?? [])]).filter(Boolean));
for (const screen of S.ALL_SCREENS) {
  if (["settings", "features"].includes(screen.id)) continue;
  assert(described.has(screen.id), `${screen.id} (${screen.label}) isn't described on Features & roadmap`);
}
assert(!F.ROADMAP.some(item => /ratings/i.test(item.name)) && features.some(f => f.screen === "ratings"), "Subcontractor ratings are a feature now, not a roadmap item");
assert.equal(new Set(features.map(f => f.name)).size, features.length, "Feature names are unique");
assert.equal(new Set(F.ROADMAP.map(item => item.name)).size, F.ROADMAP.length, "Roadmap names are unique");
for (const { stage, items } of F.roadmapByStage()) assert(items.length, `The ${stage} stage has items`);
for (const group of F.FEATURE_GROUPS) assert(group.features.length && group.title, `${group.id}: a title and features`);

// In this demo or held back follows the site's own switches: offered pages are in the demo, switched-off ones held back,
// and on the full site everything is live.
const on = screen => features.find(f => f.screen === screen);
assert.equal(F.featureStatus(on("scopes"), true), "demo", "Scopes & bid forms is in the demo");
assert.equal(F.featureStatus(on("model-mep"), true), "demo", "A sample-only page counts as in the demo");
assert.equal(F.featureStatus(on("buyout"), true), "held", "Scope review & buyout is held back");
assert.equal(F.featureStatus(features.find(f => !f.screen), true), "demo", "A feature with no page of its own works everywhere");
assert(features.every(f => F.featureStatus(f, false) === "live"), "On the full site every feature is live");
for (const f of features.filter(f => f.screen)) {
  const def = S.ALL_SCREENS.find(s => s.id === f.screen);
  assert.equal(F.featureStatus(f, true) === "demo", S.screenOffered(def, true, true), `${f.name}: label matches whether ${def.label} is offered`);
}
const counts = F.statusCounts(true);
assert.equal(counts.demo + counts.held + counts.live, features.length, "Counts add up to every feature");
assert(counts.demo > 0 && counts.held > 0, `The clean site has features in the demo and held back (${counts.demo}, ${counts.held})`);
assert(S.screenOffered(S.ALL_SCREENS.find(s => s.id === "features"), false, true), "The page itself is on the presentation's site");

// The measured results.
for (const test of F.ACCURACY_TESTS) for (const bar of test.bars) {
  assert(Number.isInteger(bar.found) && Number.isInteger(bar.total) && bar.found > 0 && bar.found <= bar.total, `${test.id}: ${bar.label} ${bar.found} of ${bar.total}`);
}
assert.equal(F.WRITTEN_LINES.other.length, F.WRITTEN_LINES.trades.length);
assert.equal(F.WRITTEN_LINES.structor.length, F.WRITTEN_LINES.trades.length);

// Nothing about what the AI costs to run or which model reads (Danial: "make sure the whole website doesn't contain any
// information like 'this costs this much to run with AI' and dollars"). The page's words carry no dollar sign at all.
const NO_AI_DETAILS = /\b(credits?|claude|haiku|sonnet|opus|deepseek|anthropic|tokens?|cents?|dollars?|usd)\b/i;
const strings = [];
const collect = value => {
  if (typeof value === "string") strings.push(value);
  else if (Array.isArray(value)) value.forEach(collect);
  else if (value && typeof value === "object") Object.values(value).forEach(collect);
};
collect(Object.fromEntries(Object.entries(F).filter(([, v]) => typeof v !== "function")));
collect(F.roadmapByStage());
for (const text of strings) {
  assert(!text.includes("$"), `No prices on Features & roadmap: "${text.slice(0, 80)}"`);
  assert(!NO_AI_DETAILS.test(text), `No AI costs or model names on Features & roadmap: "${text.slice(0, 80)}"`);
}
const page = readFileSync(new URL("../app/ui/features-roadmap.tsx", import.meta.url), "utf8").split("\n").filter(line => !line.trim().startsWith("//"));
assert(!page.some(line => NO_AI_DETAILS.test(line)), "The page's own text names no AI cost or model");
assert.equal(AI_DETAILS, false, "AI costs and model names stay off the whole site");

// No client name on the page (Danial, 9 Dec: "dont mention MCN ... in the features page"): not in its words, its own text
// or its Help & glossary guide. The general contractor stays "the general contractor".
const CLIENT = /\bMCN\b/;
for (const text of strings) assert(!CLIENT.test(text), `No client name on Features & roadmap: "${text.slice(0, 80)}"`);
assert(!page.some(line => CLIENT.test(line)), "The page's own text names no client");
const { pageGuides } = await import("../lib/manual-pages.ts");
assert(!CLIENT.test(JSON.stringify(pageGuides.find(guide => guide.id === "features"))), "The page's guide names no client");
assert.equal(costNote(" · $0.07"), "", "An AI reading's cost is left out");
assert.equal(aiName("claude-haiku-5-5"), "Structor AI", "The reader is Structor AI, not a model name");

console.log(`Features & roadmap: ${features.length} features (${counts.demo} in this demo, ${counts.held} held back), ${F.ROADMAP.length} roadmap items, every page described; no AI costs or model names.`);
